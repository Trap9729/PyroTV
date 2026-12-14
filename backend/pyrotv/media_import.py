"""Copy the catalogue's films and images from a USB stick.

`scan` decides what to copy; `ImportJob` copies it on one background thread.
A file only gets its final name once it is complete.
"""
from __future__ import annotations

import errno
import logging
import os
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Callable

from .catalogue import _IMAGE_EXTS, _VIDEO_EXTS, Wanted, _fold, _index, _resolve_file
from .config import Config
from .uploads import DISK_RESERVE, DiskFull, _default_free
from .usb import walk_files

log = logging.getLogger(__name__)

_CHUNK = 1024**2
_GONE_ERRNOS = (errno.EIO, errno.ENODEV, errno.ENXIO, errno.ENOENT)
_DATE_SLACK = 2.0  # FAT stores modified times in 2-second steps


@dataclass(frozen=True)
class Item:
    src: Path
    dest: Path
    size: int
    mtime: float = 0.0
    reason: str | None = None  # why it replaces a file: "newer", "older", "changed"; None = new


@dataclass(frozen=True)
class ImportPlan:
    items: list[Item]  # new and updated
    present: int
    updated: int
    missing: list[str]  # neither on the stick nor on the device


class Busy(Exception):
    pass


class NotEnoughSpace(DiskFull):
    def __init__(self, missing_bytes: int) -> None:
        super().__init__(f"{missing_bytes} bytes short")
        self.missing_bytes = missing_bytes


def _safe_parts(rel: str) -> list[str]:
    parts = [x for x in rel.replace("\\", "/").split("/") if x]
    if any(x in (".", "..") or ":" in x for x in parts):
        return parts[-1:]
    return parts


def scan(usb_root: Path, wanted: list[Wanted], videos_dir: Path, images_dir: Path) -> ImportPlan:
    kinds = {"video": (videos_dir, _VIDEO_EXTS), "image": (images_dir, _IMAGE_EXTS)}
    by_name: dict[str, Path] = {}
    by_stem: dict[tuple[str, str], Path] = {}
    files = walk_files(usb_root, _VIDEO_EXTS + _IMAGE_EXTS)
    for path in files:
        by_name.setdefault(_fold(path.name), path)
    for kind, (_, exts) in kinds.items():
        # preferred extension first, then path order
        ranked = sorted(
            (p for p in files if p.suffix.lower() in exts), key=lambda p: exts.index(p.suffix.lower())
        )
        for path in ranked:
            by_stem.setdefault((kind, _fold(path.stem)), path)

    on_device = {kind: _index(d, exts) for kind, (d, exts) in kinds.items()}
    items: dict[Path, Item] = {}
    present = updated = 0
    missing: list[str] = []
    for w in wanted:
        directory, exts = kinds[w.kind]
        parts = _safe_parts(w.filename) if w.filename else []
        src = by_name.get(_fold(parts[-1])) if parts else None
        rel = "/".join(parts)
        if src is None:
            src = by_stem.get((w.kind, _fold(w.name)))
            rel = src.name if src else rel
        if src is None:
            if (rel and _resolve_file(directory, rel, exts)) or _fold(w.name) in on_device[w.kind]:
                present += 1
            else:
                missing.append(parts[-1] if parts else w.name + exts[0])
            continue
        try:
            found = src.stat()
        except OSError:
            continue
        size = found.st_size
        existing = _resolve_file(directory, rel, exts)
        reason = None
        if existing is not None:
            have = existing.stat()
            age = found.st_mtime - have.st_mtime
            reason = "newer" if age > _DATE_SLACK else "older" if age < -_DATE_SLACK else "changed"
            if have.st_size == size and reason != "newer":
                present += 1
                continue
        dest = existing or directory.joinpath(*_safe_parts(rel))
        if dest in items:
            continue
        updated += existing is not None
        items[dest] = Item(src, dest, size, found.st_mtime, reason)
    return ImportPlan(list(items.values()), present, updated, missing)


def cleanup_parts(cfg: Config) -> None:
    """Remove half-copied files left by a power cut."""
    for root in (cfg.media_videos, cfg.media_images):
        for part in root.rglob("*.part"):
            part.unlink(missing_ok=True)


def _read_chunk(f: BinaryIO) -> bytes:
    return f.read(_CHUNK)


class _SourceError(Exception):
    pass


class ImportJob:
    def __init__(
        self,
        cfg: Config,
        on_done: Callable[[], None],
        free_bytes: Callable[[Path], int] = _default_free,
    ) -> None:
        self._cfg = cfg
        self._on_done = on_done
        self._free = free_bytes
        self._lock = threading.Lock()
        self._cancel = threading.Event()
        self._thread: threading.Thread | None = None
        self._status = {
            "state": "idle", "done_files": 0, "total_files": 0,
            "done_bytes": 0, "total_bytes": 0, "error": None,
        }

    def status(self) -> dict:
        with self._lock:
            return dict(self._status)

    def _set(self, **changes) -> None:
        with self._lock:
            self._status.update(changes)

    def start(self, plan: ImportPlan) -> None:
        total = sum(i.size for i in plan.items)
        with self._lock:
            if self._status["state"] == "running":
                raise Busy()
            short = total + DISK_RESERVE - self._free(self._cfg.data_dir)
            if plan.items and short > 0:
                raise NotEnoughSpace(short)
            self._cancel.clear()
            self._status = {
                "state": "running", "done_files": 0, "total_files": len(plan.items),
                "done_bytes": 0, "total_bytes": total, "error": None,
            }
            self._thread = threading.Thread(
                target=self._run, args=(list(plan.items),), name="media-import", daemon=True
            )
            self._thread.start()

    def cancel(self) -> None:
        self._cancel.set()

    def close(self) -> None:
        self.cancel()
        if self._thread is not None:
            self._thread.join(timeout=30)

    def _run(self, items: list[Item]) -> None:
        state, error = "done", None
        try:
            for n, item in enumerate(items, 1):
                if not self._copy(item):
                    state = "cancelled"
                    break
                self._set(done_files=n)
        except _SourceError as e:
            log.error("import: cannot read from USB: %s", e)
            cause = e.__cause__
            gone = getattr(cause, "errno", None) in _GONE_ERRNOS or cause is None
            state, error = "error", "usb_removed" if gone else "copy_failed"
        except OSError as e:
            log.exception("import: copy failed")
            state, error = "error", "disk_full" if e.errno == errno.ENOSPC else "copy_failed"
        except Exception:
            log.exception("import: copy failed")
            state, error = "error", "copy_failed"
        try:
            self._on_done()  # before "done", so the new pieces are already listed
        except Exception:
            log.exception("import: reload failed")
        self._set(state=state, error=error)

    def _copy(self, item: Item) -> bool:
        """False when cancelled."""
        item.dest.parent.mkdir(parents=True, exist_ok=True)
        part = item.dest.with_name(item.dest.name + ".part")
        try:
            try:
                src = open(item.src, "rb")
            except OSError as e:
                raise _SourceError(item.src) from e
            copied = 0
            with src, open(part, "wb") as out:
                while True:
                    if self._cancel.is_set():
                        return False
                    try:
                        chunk = _read_chunk(src)
                    except OSError as e:
                        raise _SourceError(item.src) from e
                    if not chunk:
                        break
                    out.write(chunk)
                    copied += len(chunk)
                    with self._lock:
                        self._status["done_bytes"] += len(chunk)
                if copied != item.size:
                    raise _SourceError(f"{item.src} ended early")
                out.flush()
                os.fsync(out.fileno())
            if item.mtime:  # keep the stick's date, so the next check sees no change
                os.utime(part, (item.mtime, item.mtime))
            os.replace(part, item.dest)
            return True
        finally:
            part.unlink(missing_ok=True)
