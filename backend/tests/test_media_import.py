from __future__ import annotations

import json
import os
import threading
import time
import unicodedata

import pytest

from pyrotv import media_import
from pyrotv.catalogue import wanted_files
from pyrotv.media_import import Busy, ImportJob, ImportPlan, Item, NotEnoughSpace, scan


@pytest.fixture
def stick(tmp_path):
    root = tmp_path / "usb" / "STICK"
    root.mkdir(parents=True)
    return root


@pytest.fixture
def cat(tmp_path):
    def make(*pieces):
        path = tmp_path / "cat.json"
        man = {"id": "m", "name": "M", "pieces": list(pieces)}
        path.write_text(json.dumps({"version": 1, "manufacturers": [man]}), encoding="utf-8")
        return wanted_files(path)

    return make


def put(path, data=b"x" * 10):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def run(cfg, stick, wanted):
    return scan(stick, wanted, cfg.media_videos, cfg.media_images)


def dests(cfg, plan):
    return sorted(i.dest.relative_to(cfg.data_dir / "media").as_posix() for i in plan.items)


def test_finds_nested_files_ignoring_case(cfg, stick, cat):
    put(stick / "a" / "b" / "s_atlas.MP4")
    put(stick / "other.mp4")
    plan = run(cfg, stick, cat({"name": "Atlas", "video": "S_ATLAS.mp4", "image": "S_ATLAS.png"}))
    assert dests(cfg, plan) == ["videos/S_ATLAS.mp4"]
    assert plan.missing == ["S_ATLAS.png"] and plan.present == 0 and plan.updated == 0


def test_mac_stick_names_and_junk(cfg, stick, cat):
    put(stick / (unicodedata.normalize("NFD", "Åska") + ".mp4"))
    put(stick / "._Dunder.mp4")
    plan = run(cfg, stick, cat({"name": "Åska"}, {"name": "Dunder"}))
    assert [i.dest.stem for i in plan.items] == [unicodedata.normalize("NFD", "Åska")]
    assert "Dunder.mp4" in plan.missing


def test_same_size_is_present_and_different_size_is_updated(cfg, stick, cat):
    wanted = cat({"name": "A", "video": "A.mp4"}, {"name": "B", "video": "B.mp4"})
    put(cfg.media_videos / "a.mp4", b"1" * 10)
    put(cfg.media_videos / "B.mp4", b"1" * 10)
    put(stick / "A.mp4", b"2" * 10)
    put(stick / "B.mp4", b"2" * 11)
    plan = run(cfg, stick, wanted)
    assert plan.present == 1 and plan.updated == 1
    assert dests(cfg, plan) == ["videos/B.mp4"]


def test_first_duplicate_by_path_wins(cfg, stick, cat):
    put(stick / "z" / "A.mp4", b"z")
    put(stick / "a" / "A.mp4", b"a")
    plan = run(cfg, stick, cat({"name": "A"}))
    assert plan.items[0].src == stick / "a" / "A.mp4"


def test_catalogue_subfolder_is_kept_and_cannot_escape(cfg, stick, cat):
    put(stick / "x.png")
    put(stick / "y.mp4")
    plan = run(cfg, stick, cat({"name": "P", "image": "ÖVRIGA/x.png", "video": "../../y.mp4"}))
    assert dests(cfg, plan) == ["images/ÖVRIGA/x.png", "videos/y.mp4"]


def job_for(cfg, **kwargs):
    done = threading.Event()
    return ImportJob(cfg, done.set, **kwargs), done


def plan_of(cfg, stick, *names, size=3 * 1024**2):
    items = [Item(put(stick / n, b"v" * size), cfg.media_videos / n, size) for n in names]
    return ImportPlan(items, 0, 0, [])


def finish(job):
    deadline = time.monotonic() + 5
    while job.status()["state"] == "running":
        assert time.monotonic() < deadline
        time.sleep(0.01)
    return job.status()


def parts(cfg):
    return list(cfg.data_dir.rglob("*.part"))


def test_copies_and_reports(cfg, stick):
    job, done = job_for(cfg)
    job.start(plan_of(cfg, stick, "A.mp4", "B.mp4"))
    s = finish(job)
    assert s["state"] == "done" and s["error"] is None
    assert s["done_files"] == s["total_files"] == 2 and s["done_bytes"] == s["total_bytes"]
    assert (cfg.media_videos / "B.mp4").stat().st_size == 3 * 1024**2
    assert done.is_set() and not parts(cfg)


def test_not_enough_space_copies_nothing(cfg, stick):
    job, _ = job_for(cfg, free_bytes=lambda p: 1024**3)
    with pytest.raises(NotEnoughSpace) as e:
        job.start(plan_of(cfg, stick, "A.mp4", size=100))
    assert e.value.missing_bytes == 100
    assert not (cfg.media_videos / "A.mp4").exists() and job.status()["state"] == "idle"


def gate(monkeypatch, on_first_chunk_of):
    """Pause the copy after its first chunk of the named file."""
    reached, go = threading.Event(), threading.Event()
    real = media_import._read_chunk

    def read(f):
        if f.name.endswith(on_first_chunk_of) and f.tell() and not reached.is_set():
            reached.set()
            go.wait(5)
        return real(f)

    monkeypatch.setattr(media_import, "_read_chunk", read)
    return reached, go


def test_second_start_is_busy_and_cancel_leaves_no_part(cfg, stick, monkeypatch):
    reached, go = gate(monkeypatch, "A.mp4")
    job, _ = job_for(cfg)
    plan = plan_of(cfg, stick, "A.mp4")
    job.start(plan)
    assert reached.wait(5)
    with pytest.raises(Busy):
        job.start(plan)
    job.cancel()
    go.set()
    assert finish(job)["state"] == "cancelled"
    assert not (cfg.media_videos / "A.mp4").exists() and not parts(cfg)


def test_pulled_stick_keeps_finished_files(cfg, stick, monkeypatch):
    real = media_import._read_chunk

    def read(f):
        if f.name.endswith("B.mp4") and f.tell():
            raise OSError(5, "I/O error")
        return real(f)

    monkeypatch.setattr(media_import, "_read_chunk", read)
    job, done = job_for(cfg)
    job.start(plan_of(cfg, stick, "A.mp4", "B.mp4"))
    s = finish(job)
    assert (s["state"], s["error"], s["done_files"]) == ("error", "usb_removed", 1)
    assert (cfg.media_videos / "A.mp4").exists() and not (cfg.media_videos / "B.mp4").exists()
    assert done.is_set() and not parts(cfg)


def test_import_through_the_api(make_client, cfg, stick):
    for f in cfg.media_videos.iterdir():
        f.rename(stick / f.name)
    with make_client() as c:
        c.app_state.usb_root = stick.parent
        c.app_state.usb_is_mount = lambda p: True
        c.put("/api/settings", json={"enabled_manufacturers": ["lesli", "pyro"]})
        assert c.get("/api/pieces").json() == []
        c.app_state.store.set_piece_enabled("lesli:Blixt", False)
        body = c.post("/api/import/scan").json()
        assert body["new"] == 3 and body["updated"] == 0 and body["bytes"] == 3 * 1024
        assert c.post("/api/import/start").status_code == 200
        deadline = time.monotonic() + 5
        while c.get("/api/import").json()["state"] == "running":
            assert time.monotonic() < deadline
            time.sleep(0.01)
        assert c.get("/api/import").json()["state"] == "done"
        assert [p["name"] for p in c.get("/api/pieces").json()] == ["Åska 49", "Örn"]


def test_api_without_stick_and_stale_parts(make_client, cfg, tmp_path):
    stale = put(cfg.media_videos / "old.mp4.part")
    with make_client() as c:
        assert not stale.exists()
        c.app_state.usb_root = tmp_path / "none"
        for ep in ("scan", "start"):
            r = c.post(f"/api/import/{ep}")
            assert r.status_code == 409 and r.json() == {"detail": "no_usb"}
        assert c.post("/api/import/cancel").status_code == 204
        assert c.get("/api/import").json()["state"] == "idle"


def test_finished_import_tells_open_screens(make_client, cfg, stick):
    put(stick / "Blixt.mp4", b"new")
    with make_client() as c:
        c.app_state.usb_root = stick.parent
        c.app_state.usb_is_mount = lambda p: True
        q = c.app_state.bus.subscribe()
        c.post("/api/import/start")
        deadline = time.monotonic() + 5
        while c.get("/api/import").json()["state"] == "running":
            assert time.monotonic() < deadline
            time.sleep(0.01)
        c.get("/api/state")
        assert q.get_nowait() == {"type": "library"}


def stamp(path, mtime):
    os.utime(path, (mtime, mtime))
    return path


T = 1_700_000_000


def test_same_size_newer_on_stick_is_updated(cfg, stick, cat):
    wanted = cat({"name": "New"}, {"name": "Old"}, {"name": "Close"})
    for name, offset in (("New", 60), ("Old", -60), ("Close", 2)):
        stamp(put(cfg.media_videos / f"{name}.mp4", b"1" * 10), T)
        stamp(put(stick / f"{name}.mp4", b"2" * 10), T + offset)
    plan = run(cfg, stick, wanted)
    assert dests(cfg, plan) == ["videos/New.mp4"]
    assert plan.present == 2 and plan.updated == 1
    assert plan.items[0].reason == "newer" and plan.items[0].mtime == T + 60


def test_reason_for_a_different_size(cfg, stick, cat):
    wanted = cat({"name": "Older"}, {"name": "Same"}, {"name": "Fresh"})
    for name, offset in (("Older", -60), ("Same", 0)):
        stamp(put(cfg.media_videos / f"{name}.mp4", b"1" * 10), T)
        stamp(put(stick / f"{name}.mp4", b"2" * 11), T + offset)
    put(stick / "Fresh.mp4")
    plan = run(cfg, stick, wanted)
    assert {i.dest.stem: i.reason for i in plan.items} == {
        "Older": "older", "Same": "changed", "Fresh": None,
    }


def test_copy_keeps_the_stick_date_so_a_second_check_finds_nothing(cfg, stick, cat):
    wanted = cat({"name": "A"})
    stamp(put(stick / "A.mp4"), T)
    job, _ = job_for(cfg)
    job.start(run(cfg, stick, wanted))
    assert finish(job)["state"] == "done"
    assert (cfg.media_videos / "A.mp4").stat().st_mtime == T
    again = run(cfg, stick, wanted)
    assert again.items == [] and again.present == 1


def test_scan_api_lists_what_will_be_replaced(make_client, cfg, stick):
    name = next(cfg.media_videos.iterdir()).name
    target = stamp(cfg.media_videos / name, T)
    stamp(put(stick / name, b"z" * target.stat().st_size), T + 60)
    with make_client() as c:
        c.app_state.usb_root = stick.parent
        c.app_state.usb_is_mount = lambda p: True
        body = c.post("/api/import/scan").json()
        assert body["changes"] == [{"name": name, "date": T + 60, "reason": "newer"}]
        assert body["updated"] == 1 and body["new"] == 0
