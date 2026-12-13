from __future__ import annotations

import json
import os
import sqlite3

import pytest
from PIL import Image

from pyrotv.backup import export_backup, find_usb_mount, import_backup
from pyrotv.store import Store


@pytest.fixture
def store(tmp_path):
    s = Store(tmp_path / "a.db")
    yield s
    s.close()


def seed(s: Store) -> None:
    s.set_setting("shop_name", "Brandkåren")
    s.set_enabled_manufacturers(["lesli"])
    s.set_piece_enabled("lesli:Blixt", False)
    s.add_view("lesli:Åska 49")
    s.flush_views()


def test_roundtrip(store, tmp_path):
    seed(store)
    dest = tmp_path / "usb"
    dest.mkdir()
    p = export_backup(store, dest, tmp_path / "logo.png")
    assert p == dest / "pyrotv-backup.json"
    assert json.loads(p.read_text("utf-8"))["version"] == 1
    assert not (dest / "pyrotv-backup.json.part").exists()
    other = Store(tmp_path / "b.db")
    try:
        import_backup(other, p, tmp_path / "logo.png")
        assert other.export_state() == store.export_state()
    finally:
        other.close()


def test_partial_backup_never_visible(store, tmp_path, monkeypatch):
    seed(store)
    dest = tmp_path / "usb"
    dest.mkdir()

    def boom(src, dst):
        raise OSError("power cut")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(OSError):
        export_backup(store, dest, tmp_path / "logo.png")
    assert not (dest / "pyrotv-backup.json").exists()


def test_import_rejects_bad_files(store, tmp_path):
    for content in (
        "not json",
        "[]",
        '{"version": 2, "state": {}}',
        '{"version": 1, "state": 5}',
        '{"version": 1, "state": {"settings": []}}',
    ):
        f = tmp_path / "x.json"
        f.write_text(content)
        with pytest.raises(ValueError):
            import_backup(store, f, tmp_path / "logo.png")


def test_import_rejects_deep_nesting_and_db_errors(store, tmp_path, monkeypatch):
    f = tmp_path / "deep.json"
    f.write_text('{"version": 1, "state": ' + "[" * 100000 + "]" * 100000 + "}")
    with pytest.raises(ValueError):
        import_backup(store, f, tmp_path / "logo.png")

    def broken(state):
        raise sqlite3.IntegrityError("constraint failed")

    monkeypatch.setattr(store, "import_state", broken)
    ok = tmp_path / "ok.json"
    ok.write_text('{"version": 1, "state": {}}')
    with pytest.raises(ValueError):
        import_backup(store, ok, tmp_path / "logo.png")


def test_find_usb_mount(tmp_path):
    assert find_usb_mount(tmp_path / "missing") is None
    root = tmp_path / "media"
    (root / "pi" / "STICK").mkdir(parents=True)
    (root / "pi" / "EMPTY").mkdir()
    (root / "direct").mkdir()
    assert find_usb_mount(root, is_mount=lambda p: False) is None
    assert find_usb_mount(root, is_mount=lambda p: p.name == "STICK") == root / "pi" / "STICK"
    assert find_usb_mount(root, is_mount=lambda p: p.name == "direct") == root / "direct"
    assert find_usb_mount(root, is_mount=lambda p: True) == root / "pi" / "EMPTY"


def logo_at(path, color=(200, 0, 0, 255)):
    Image.new("RGBA", (40, 20), color).save(path, format="PNG")
    return path


def test_logo_and_colours_travel_with_the_backup(store, tmp_path):
    store.set_setting("theme_bg", "#081226")
    store.set_setting("show_shop_name", "0")
    logo = logo_at(tmp_path / "shop.png")
    p = export_backup(store, tmp_path, logo)
    other = Store(tmp_path / "b.db")
    target = tmp_path / "device" / "logo.png"
    try:
        import_backup(other, p, target)
        assert other.get_setting("theme_bg") == "#081226"
        assert other.get_setting("show_shop_name") == "0"
        with Image.open(target) as img:
            assert img.getpixel((0, 0)) == (200, 0, 0, 255)
    finally:
        other.close()


def test_backup_without_logo_removes_it(store, tmp_path):
    p = export_backup(store, tmp_path, tmp_path / "none.png")
    assert "logo" not in json.loads(p.read_text("utf-8"))
    target = logo_at(tmp_path / "old.png")
    import_backup(store, p, target)
    assert not target.exists()


@pytest.mark.parametrize("bad", [5, "not base64!", "aGVq"])
def test_bad_logo_changes_nothing(store, tmp_path, bad):
    store.set_setting("shop_name", "Kvar")
    target = logo_at(tmp_path / "keep.png")
    before = target.read_bytes()
    f = tmp_path / "bad.json"
    f.write_text(json.dumps({"version": 1, "state": {"settings": {"shop_name": "Ny"}}, "logo": bad}))
    with pytest.raises(ValueError):
        import_backup(store, f, target)
    assert store.get_setting("shop_name") == "Kvar"
    assert target.read_bytes() == before
    assert sorted(x.name for x in tmp_path.glob("*.part")) == []


def test_usb_search_skips_the_overlay_copy_of_the_sd_card(tmp_path):
    # With the overlay on, the SD card's own root is mounted at /media/root-ro.
    for name in ("root-ro", "usb-sda1"):
        (tmp_path / name / "opt").mkdir(parents=True)
    mounts = {tmp_path / "root-ro", tmp_path / "usb-sda1"}
    assert find_usb_mount(tmp_path, lambda p: p in mounts) == tmp_path / "usb-sda1"
    assert find_usb_mount(tmp_path, lambda p: p == tmp_path / "root-ro") is None
