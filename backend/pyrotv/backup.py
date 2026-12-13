from __future__ import annotations

import base64
import json
import os
import sqlite3
from pathlib import Path
from typing import Callable

from .branding import logo_version, save_logo
from .store import Store

BACKUP_NAME = "pyrotv-backup.json"
BACKUP_VERSION = 1


def export_backup(store: Store, dest_dir: Path, logo: Path) -> Path:
    """Write the settings backup atomically: a partial file never has the final name."""
    final = Path(dest_dir) / BACKUP_NAME
    part = Path(dest_dir) / (BACKUP_NAME + ".part")
    doc = {"version": BACKUP_VERSION, "state": store.export_state()}
    if logo_version(logo) is not None:
        doc["logo"] = base64.b64encode(Path(logo).read_bytes()).decode("ascii")
    data = json.dumps(doc, ensure_ascii=False, indent=1)
    try:
        with open(part, "w", encoding="utf-8") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(part, final)
    except BaseException:
        try:
            part.unlink()
        except OSError:
            pass
        raise
    return final


def _stage_logo(encoded: object, logo: Path) -> Path:
    """Decode and validate a backup's logo next to the real one, without touching it."""
    if not isinstance(encoded, str):
        raise ValueError("backup logo has the wrong shape")
    logo.parent.mkdir(parents=True, exist_ok=True)
    raw = logo.with_name(logo.name + ".raw.part")
    staged = logo.with_name(logo.name + ".new.part")
    try:
        raw.write_bytes(base64.b64decode(encoded, validate=True))
        save_logo(raw, staged)
    finally:
        raw.unlink(missing_ok=True)
    return staged


def import_backup(store: Store, path: Path, logo: Path) -> None:
    """Replace settings and logo with the backup's; a backup without a logo removes it."""
    try:
        doc = json.loads(Path(path).read_text(encoding="utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as e:
        raise ValueError(f"not a valid backup file: {e}") from None
    if not isinstance(doc, dict) or doc.get("version") != BACKUP_VERSION:
        raise ValueError("unsupported backup version")
    state = doc.get("state")
    if not isinstance(state, dict):
        raise ValueError("backup has no state")
    for key, kind in (
        ("settings", dict),
        ("views", dict),
        ("enabled_manufacturers", list),
        ("disabled_pieces", list),
    ):
        if key in state and not isinstance(state[key], kind):
            raise ValueError(f"backup field {key!r} has the wrong shape")
    logo = Path(logo)
    staged = _stage_logo(doc["logo"], logo) if "logo" in doc else None
    try:
        try:
            store.import_state(state)
        except (TypeError, AttributeError, ValueError, RecursionError, sqlite3.Error) as e:
            raise ValueError(f"backup content invalid: {e}") from None
        if staged is None:
            logo.unlink(missing_ok=True)
        else:
            os.replace(staged, logo)
    finally:
        if staged is not None:
            staged.unlink(missing_ok=True)


# overlayroot mounts the SD card's own filesystems here; they are not sticks.
_OVERLAY_DIRS = {"root-ro", "root-rw"}


def find_usb_mount(
    root: Path = Path("/media"), is_mount: Callable[[Path], bool] = os.path.ismount
) -> Path | None:
    """First real mount point at root/*/* (udisks layout) or root/*; None if none."""
    root = Path(root)
    try:
        children = sorted(p for p in root.iterdir() if p.is_dir() and p.name not in _OVERLAY_DIRS)
    except OSError:
        return None
    for user_dir in children:
        try:
            subs = sorted(p for p in user_dir.iterdir() if p.is_dir())
        except OSError:
            continue
        for sub in subs:
            if is_mount(sub):
                return sub
    for child in children:
        if is_mount(child):
            return child
    return None
