# Custom theme and date-aware import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** One saved "Egen" colour profile, and a USB import that also picks up newer files and lists what it will replace.

**Architecture:** The profile is two more settings (`custom_bg`, `custom_accent`) beside the theme colours. The import compares modified dates in `scan` and keeps the stick's date on copied files.

**Tech Stack:** FastAPI, vanilla JS modules, pytest, `node --test`.

**Spec:** docs/superpowers/specs/2026-12-14-custom-theme-and-import-dates-design.md

## Global Constraints
- Swedish only; strings in `frontend/js/i18n.js`.
- "Newer" means more than 2 seconds newer.
- No commits until the owner asks.

## Review Focus
- Unchanged stick checked twice after an import: nothing to do. (Task 2)
- Only one of the two custom colours stored or a bad value: no "Egen" button. (Task 1)
- Same size, stick older: left alone. (Task 2)
- Old backup without custom colours: loads, profile removed (existing settings replacement).
- One-hour FAT clock shift: one extra copy, accepted by the spec.

### Task 1: Custom profile
**Files:** `backend/pyrotv/app.py`, `backend/tests/test_appearance.py`, `frontend/js/views/appearance-logic.js`, `frontend/js/views/appearance.js`, `frontend/js/i18n.js`, `frontend/css/settings.css`, `frontend/tests/appearance.test.js`

**Interfaces:** `/api/state` and `PUT /api/settings` gain `custom_bg`, `custom_accent` (HexColor). `customProfile(state) -> {bg, accent} | null`.

- [ ] Failing tests: the two fields default to `""`, round-trip and publish `appearance`; `customProfile` returns lower-cased colours, or `null` when either is missing or invalid.
- [ ] Run, see them fail.
- [ ] Implement. "Egen" button hidden until `customProfile` is non-null; "Spara nuvarande färger som Egen" link asks `confirmDialog` only when replacing, and is disabled when the current colours already equal the profile.
- [ ] Run, see them pass.

### Task 2: Date-aware import
**Files:** `backend/pyrotv/media_import.py`, `backend/pyrotv/app.py`, `backend/tests/test_media_import.py`, `frontend/js/views/settings-logic.js`, `frontend/js/views/import-panel.js`, `frontend/js/i18n.js`, `frontend/css/settings.css`, `frontend/tests/settings.test.js`

**Interfaces:** `Item(src, dest, size, mtime: float = 0.0, reason: str | None = None)`; reason is `None` (new), `"newer"`, `"older"` or `"changed"` (different size, same date). `POST /api/import/scan` gains `changes: [{name, date, reason}]`, date in epoch seconds. `changeLabel(change) -> str`.

- [ ] Failing tests: same size + newer → updated, reason `newer`; same size + older or within 2 s → present; different size + older → updated, reason `older`; after `job.start` the copy has the stick's mtime and a second `scan` has no items; `changeLabel` gives `"A.mp4 – 2026-03-01, nyare"`.
- [ ] Run, see them fail.
- [ ] Implement (`os.utime` on the `.part` file before the rename; a collapsible "Ersätts (n)" list in the panel).
- [ ] Run, see them pass.

### Task 3: Verify
- [ ] Full `pytest`, `node --test`, and the Playwright smoke test.
- [ ] Look at both screens in the running app.
