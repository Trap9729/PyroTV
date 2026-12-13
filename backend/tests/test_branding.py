from __future__ import annotations

import io

import pytest
from PIL import Image

from pyrotv import branding
from pyrotv.usb import walk_files


def png_bytes(size=(1200, 300), color=(10, 20, 30, 0), fmt="PNG") -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", size, color).save(buf, format=fmt)
    return buf.getvalue()


def upload(c, data: bytes, name="logo.png", kind="image") -> str:
    uid = c.post("/api/uploads", json={"kind": kind, "filename": name, "size": len(data)}).json()["id"]
    c.put(f"/api/uploads/{uid}?offset=0", content=data)
    return uid


@pytest.fixture
def stick(tmp_path):
    root = tmp_path / "usb"
    mount = root / "STICK"
    (mount / "bilder").mkdir(parents=True)
    (mount / "bilder" / "deeper.png").write_bytes(png_bytes())
    (mount / "logo.png").write_bytes(png_bytes())
    (mount / "logo.svg").write_text("<svg/>")
    (mount / "._logo.png").write_bytes(b"junk")
    return root, mount


def plug(c, root):
    c.app_state.usb_root = root
    c.app_state.usb_is_mount = lambda p: p.name == "STICK"


def test_save_logo_shrinks_and_keeps_transparency(tmp_path):
    src = tmp_path / "in.png"
    src.write_bytes(png_bytes())
    dest = tmp_path / "out" / "logo.png"
    branding.save_logo(src, dest)
    with Image.open(dest) as img:
        assert img.width <= 600 and img.height <= 200
        assert img.mode == "RGBA" and img.getpixel((0, 0))[3] == 0


@pytest.mark.parametrize("limit,value", [("LOGO_MAX_BYTES", 10), ("LOGO_MAX_PIXELS", 100)])
def test_save_logo_refuses_oversize(tmp_path, monkeypatch, limit, value):
    src = tmp_path / "in.png"
    src.write_bytes(png_bytes())
    monkeypatch.setattr(branding, limit, value)
    with pytest.raises(ValueError):
        branding.save_logo(src, tmp_path / "logo.png")
    assert not (tmp_path / "logo.png").exists()


def test_save_logo_refuses_other_formats(tmp_path):
    src = tmp_path / "in.png"
    buf = io.BytesIO()
    Image.new("RGB", (10, 10)).save(buf, format="GIF")
    src.write_bytes(buf.getvalue())
    with pytest.raises(ValueError):
        branding.save_logo(src, tmp_path / "logo.png")


def test_walk_files_skips_hidden_and_other_types(stick):
    _, mount = stick
    assert [p.name for p in walk_files(mount, (".png",))] == ["deeper.png", "logo.png"]


def test_upload_logo_then_delete(make_client, cfg):
    with make_client() as c:
        assert c.get("/api/logo").status_code == 404
        q = c.app_state.bus.subscribe()
        uid = upload(c, png_bytes())
        assert c.post("/api/logo", json={"upload_id": uid}).status_code == 200
        assert c.get("/api/state").json()["logo_version"]
        r = c.get("/api/logo")
        assert r.status_code == 200 and r.headers["content-type"] == "image/png"
        assert not list(cfg.upload_tmp_dir.iterdir())
        assert c.delete("/api/logo").status_code == 204
        assert c.get("/api/state").json()["logo_version"] is None
        assert q.qsize() == 2


def test_broken_image_keeps_old_logo(make_client, cfg):
    with make_client() as c:
        c.post("/api/logo", json={"upload_id": upload(c, png_bytes())})
        before = cfg.logo_file.read_bytes()
        r = c.post("/api/logo", json={"upload_id": upload(c, b"not an image")})
        assert r.status_code == 422
        assert cfg.logo_file.read_bytes() == before
        assert not list(cfg.upload_tmp_dir.iterdir())


def test_logo_from_usb(make_client, stick):
    root, _ = stick
    with make_client() as c:
        plug(c, root)
        assert c.get("/api/usb/images").json() == {"files": ["logo.png"]}  # top folder only
        assert c.post("/api/logo", json={"usb_path": "../x.png"}).status_code == 404
        assert c.post("/api/logo", json={"usb_path": "bilder/deeper.png"}).status_code == 404
        assert c.post("/api/logo", json={"usb_path": "logo.png"}).status_code == 200
        assert c.get("/api/state").json()["logo_version"]


def test_logo_needs_exactly_one_source_and_a_stick(make_client, tmp_path):
    with make_client() as c:
        plug(c, tmp_path / "none")
        assert c.post("/api/logo", json={}).status_code == 422
        assert c.post("/api/logo", json={"upload_id": "a", "usb_path": "b"}).status_code == 422
        assert c.post("/api/logo", json={"upload_id": "0" * 32}).status_code == 404
        r = c.get("/api/usb/images")
        assert r.status_code == 409 and r.json() == {"detail": "no_usb"}
