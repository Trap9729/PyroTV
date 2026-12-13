"""The shop's logo: one normalised PNG on the data partition."""
from __future__ import annotations

import os
import uuid
from pathlib import Path

from PIL import Image

LOGO_MAX_BYTES = 10 * 1024**2
LOGO_MAX_PIXELS = 40_000_000  # decoded RGBA has to fit on a 1 GB Pi
LOGO_BOX = (600, 200)
_FORMATS = ("PNG", "JPEG", "WEBP")


def save_logo(src: Path, dest: Path) -> None:
    """Validate `src` and write it to `dest` atomically. ValueError leaves `dest` alone."""
    src, dest = Path(src), Path(dest)
    try:
        if src.stat().st_size > LOGO_MAX_BYTES:
            raise ValueError("image file is too large")
        with Image.open(src, formats=_FORMATS) as img:
            if img.width * img.height > LOGO_MAX_PIXELS:
                raise ValueError("image has too many pixels")
            rgba = img.convert("RGBA")
    except (OSError, SyntaxError, Image.DecompressionBombError) as e:
        raise ValueError(f"not a usable image: {e}") from None
    rgba.thumbnail(LOGO_BOX)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f"{dest.name}.{uuid.uuid4().hex}.part")
    try:
        with open(tmp, "wb") as f:
            rgba.save(f, format="PNG")
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, dest)
    finally:
        tmp.unlink(missing_ok=True)


def logo_version(path: Path) -> str | None:
    """Changes whenever the logo does; None when there is no logo."""
    try:
        st = Path(path).stat()
    except OSError:
        return None
    return str(st.st_mtime_ns) if st.st_size else None
