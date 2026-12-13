from __future__ import annotations

import os
from pathlib import Path


def walk_files(root: Path, exts: tuple[str, ...], recursive: bool = True) -> list[Path]:
    """Files under `root` with one of `exts`, sorted by path.

    Hidden entries (including macOS "._" files) are skipped and symlinks are
    never followed. Unreadable folders are ignored.
    """
    found: list[Path] = []
    stack = [str(root)]
    while stack:
        try:
            with os.scandir(stack.pop()) as it:
                entries = list(it)
        except OSError:
            continue
        for entry in entries:
            if entry.name.startswith(".") or entry.is_symlink():
                continue
            try:
                if entry.is_dir():
                    if recursive:
                        stack.append(entry.path)
                elif entry.is_file() and os.path.splitext(entry.name)[1].lower() in exts:
                    found.append(Path(entry.path))
            except OSError:
                continue
    return sorted(found)
