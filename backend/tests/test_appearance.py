from __future__ import annotations


def test_defaults(make_client):
    with make_client() as c:
        s = c.get("/api/state").json()
        assert s["theme_bg"] == "" and s["theme_accent"] == ""
        assert s["show_shop_name"] is True and s["logo_version"] is None


def test_set_and_read_back(make_client):
    with make_client() as c:
        body = {"theme_bg": "#081226", "theme_accent": "#4FB4FF", "show_shop_name": False}
        assert c.put("/api/settings", json=body).status_code == 200
        s = c.get("/api/state").json()
        assert (s["theme_bg"], s["theme_accent"], s["show_shop_name"]) == ("#081226", "#4FB4FF", False)
        c.put("/api/settings", json={"theme_bg": "", "theme_accent": ""})
        assert c.get("/api/state").json()["theme_bg"] == ""


def test_rejects_bad_colour(make_client):
    with make_client() as c:
        for bad in ("red", "#fff", "#12345g", "#000000; x"):
            r = c.put("/api/settings", json={"theme_bg": "#000000", "theme_accent": bad})
            assert r.status_code == 422, bad
        assert c.get("/api/state").json()["theme_bg"] == ""


def test_publishes_appearance_event(make_client):
    with make_client() as c:
        q = c.app_state.bus.subscribe()
        c.put("/api/settings", json={"theme_bg": "#000000"})
        c.put("/api/settings", json={"shop_name": "X"})
        c.get("/api/state")  # let the loop run
        events = []
        while not q.empty():
            events.append(q.get_nowait())
        assert events == [{"type": "appearance"}]


def test_custom_profile_is_stored_beside_the_theme(make_client):
    with make_client() as c:
        s = c.get("/api/state").json()
        assert s["custom_bg"] == "" and s["custom_accent"] == ""
        q = c.app_state.bus.subscribe()
        body = {"custom_bg": "#081226", "custom_accent": "#4fb4ff"}
        assert c.put("/api/settings", json=body).status_code == 200
        s = c.get("/api/state").json()
        assert (s["custom_bg"], s["custom_accent"]) == ("#081226", "#4fb4ff")
        assert s["theme_bg"] == ""  # saving a profile does not apply it
        assert q.get_nowait() == {"type": "appearance"}
        assert c.put("/api/settings", json={"custom_bg": "red"}).status_code == 422
