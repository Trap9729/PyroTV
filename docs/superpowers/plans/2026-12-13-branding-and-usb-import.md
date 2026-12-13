# Branding and USB Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each shop can set its own colours and logo, and import the catalogue's films and images from a USB stick.

**Architecture:** The backend stores two colours, a name switch and one logo file; a pure JS module derives every CSS variable from the two colours. Import is a new backend module (scan, then one background copy job) that reloads the catalogue in place when it ends.

**Tech Stack:** FastAPI, Pillow, plain ES modules and CSS (no build step), pytest, `node --test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-branding-and-usb-import-design.md`

## Global Constraints

- Work on a new branch `feat/branding-usb-import` from the current one; commit per task; do not push.
- Backend tests: `cd backend; ../.venv/Scripts/python -m pytest -q`. Frontend tests: `node --test frontend/tests/`. E2E: `cd e2e; npm test`.
- No new dependencies.
- Every user-visible string is Swedish and lives in `frontend/js/i18n.js`. API text reaches the DOM via `textContent` only.
- A shop that changes nothing sees exactly today's look: no CSS variable is overridden.
- Logo: PNG, JPG or WebP, at most 10 MB, no SVG, transparency kept.
- Import keeps 1 GB free (`uploads.DISK_RESERVE`), copies to a temporary name then renames, runs one job at a time.
- Events are published on the event-loop thread only (`anyio.from_thread.run_sync(bus.publish, ev)` from sync routes).

## Review Focus

1. Mac-formatted stick (`._X.mp4` junk files, decomposed å/ä/ö): junk is skipped, names still match. (Task 4)
2. Stick pulled mid-copy: `usb_removed`, no `.part` left, finished files usable. (Task 4)
3. A broken or enormous "image" chosen as logo: refused, old logo stays. (Task 3)
4. Background and accent nearly the same colour: everything stays readable. (Task 1)
5. A hand-edited or corrupt colour value in a backup: default look, no crash. (Tasks 1, 2)

---

### Task 1: Theme derivation

**Files:** Create `frontend/js/theme.js`, `frontend/tests/theme.test.js`

**Interfaces (produces):**
- `DEFAULT_BG = "#0b0e1a"`, `DEFAULT_ACCENT = "#ffad42"`
- `PRESETS: {id, bg, accent}[]` with ids `night, red, green, blue, light`; `night` is the two defaults
- `contrast(hexA, hexB): number` (WCAG ratio)
- `deriveTheme(bg, accent): {vars: Record<string,string>, adjusted: boolean, light: boolean}`; missing or invalid values fall back to the defaults; both default gives `vars = {}`
- `applyTheme(rootEl, bg, accent)`: sets the vars, removes ones set earlier, sets `color-scheme` and the `theme-color` meta

Vars produced: `--bg --bg-deep --surface --surface-2 --surface-3 --line --line-strong --text --text-2 --text-3 --accent --accent-2 --accent-grad --accent-ink --accent-rgb`.

- [ ] Tests: default returns `{}`; invalid input (`"red"`, `"#fff; x"`, `undefined`) behaves as default; over backgrounds `#000000 #ffffff #808080 #ff0000 #0b0e1a` crossed with the same list as accents, assert `contrast(text, bg) >= 4.5`, `contrast(text, surface-3) >= 4.5`, `contrast(text-2, surface) >= 3`, `contrast(accent, bg) >= 3`, `contrast(accent-ink, accent) >= 4.5`; `bg == accent` gives `adjusted === true`; every preset gives `adjusted === false`.
- [ ] Run, see failure; implement. Surfaces mix `bg` toward white (dark) or black (light); if that drops text below 4.5, mix the other way. A too-weak accent is moved in lightness until it reaches 3.
- [ ] Run tests (pass), commit `feat: derive a theme from two colours`.

### Task 2: Appearance settings and event

**Files:** Modify `backend/pyrotv/app.py`; create `backend/tests/test_appearance.py`

**Interfaces (produces):**
- `PUT /api/settings` also accepts `theme_bg`, `theme_accent` (`""` or `^#[0-9a-fA-F]{6}$`, else 422) and `show_shop_name: bool`
- `GET /api/state` adds `theme_bg: str`, `theme_accent: str`, `show_shop_name: bool` (default true), `logo_version: str | None` (None until Task 3)
- SSE event `{"type": "appearance"}` published after any of these changes

- [ ] Tests: `test_defaults` (`""`, `""`, `True`, `None`); `test_set_and_read_back`; `test_rejects_bad_colour` (`"red"` gives 422, nothing stored); `test_publishes_appearance_event` (subscribe to `c.app_state.bus`).
- [ ] Run, see failure; implement; run; commit `feat: store theme colours`.

### Task 3: Logo backend

**Files:** Create `backend/pyrotv/branding.py`, `backend/pyrotv/usb.py`, `backend/tests/test_branding.py`; modify `config.py` (add `branding_dir = data_dir / "branding"`, `logo_file = branding_dir / "logo.png"`, include in `ensure_dirs`), `app.py`

**Interfaces:**
- Consumes: `UploadManager.finish/discard`, `backup.find_usb_mount`, `catalogue._resolve_file`
- Produces: `branding.save_logo(src: Path, dest: Path) -> None` (raises `ValueError`; fits within 600×200, RGBA PNG, atomic); `branding.logo_version(path) -> str | None`
- `usb.walk_files(root: Path, exts: tuple[str, ...]) -> list[Path]` (recursive, sorted by path, skips names starting with `.`, never follows symlinks)
- `GET /api/usb/images -> {"files": [relative paths]}` (409 `no_usb`)
- `POST /api/logo` with exactly one of `{upload_id}` or `{usb_path}` (422 invalid image, 404 unknown file or upload); `GET /api/logo` (404 none); `DELETE /api/logo`. Both changes publish `appearance`.

- [ ] Tests: transparent PNG keeps alpha and is at most 600×200; a text file named `.png` gives 422 and the old logo remains; a source over 10 MB and an image over `Image.MAX_IMAGE_PIXELS` raise `ValueError`; `.svg` is not listed; `usb_path: "../x.png"` gives 404; delete clears `logo_version`; upload is discarded after use. Set `app.state.usb_root` and `usb_is_mount` to a temp dir as existing backup tests do.
- [ ] Run, see failure; implement; run; commit `feat: shop logo`.

### Task 4: Import backend

**Files:** Create `backend/pyrotv/media_import.py`, `backend/tests/test_media_import.py`; modify `catalogue.py`, `library.py`, `app.py`

**Interfaces:**
- Consumes: `usb.walk_files`, `uploads.DISK_RESERVE`, `load_catalogue`
- `catalogue.wanted_files(path: Path) -> list[Wanted]`, `Wanted(kind: "video"|"image", name: str, filename: str | None)`; `filename` is the catalogue field, else match by `name` as the loader does
- `Library.set_catalogue(catalogue: Catalogue) -> None` (thread-safe)
- `media_import.scan(usb_root, wanted, videos_dir, images_dir) -> ImportPlan(items: list[Item], present: int, updated: int, missing: list[str])`, `Item(src: Path, dest: Path, size: int)`; `items` holds new and updated, `missing` lists expected filenames neither on stick nor device
- `ImportJob(cfg, on_done: Callable[[], None], free_bytes=...)`: `start(plan) -> None` (raises `Busy`, `DiskFull(missing_bytes)`), `status() -> {state: "idle"|"running"|"done"|"cancelled"|"error", done_files, total_files, done_bytes, total_bytes, error: null|"usb_removed"|"disk_full"|"copy_failed"}`, `cancel()`, `close()`
- Routes: `POST /api/import/scan -> {new, updated, present, missing: [...], bytes}`; `POST /api/import/start` (rescans; 409 `no_usb` / `busy`, 507 `{detail: "disk_full", missing_bytes}`); `GET /api/import`; `POST /api/import/cancel`

- [ ] Tests for `scan`: finds files in nested folders ignoring case; NFD filename matches NFC catalogue name; `._Blixt.mp4` ignored; same size counts as present, different size as updated; duplicate name takes first by path; unrelated files ignored; a catalogue `image` with a sub-folder keeps it in `dest`.
- [ ] Tests for `ImportJob`: copies and calls `on_done`; not enough space copies nothing and reports the shortfall; second `start` raises `Busy`; cancel leaves no `.part`; source vanishing mid-copy gives `usb_removed`, no `.part`, earlier files kept.
- [ ] API test: with media removed, `/api/pieces` is empty; scan, start, wait for `done`; pieces appear without restart, a previously disabled piece stays disabled.
- [ ] Run, see failure; implement. Copy in 1 MiB chunks to `<dest>.part`, fsync, `os.replace`; an existing file differing only in letter case is replaced, not duplicated. `on_done` reloads the catalogue into `Library` and `app.state` (also after cancel or error). Stale `.part` files are removed at boot; lifespan calls `close()`.
- [ ] Run, commit `feat: import catalogue media from USB`.

### Task 5: Apply branding in the UI and add the Appearance section

**Files:** Create `frontend/js/views/appearance.js`, `frontend/js/views/color-picker.js`; modify `css/*.css`, `js/main.js`, `js/api.js`, `js/views/grid.js`, `js/views/settings.js`, `js/i18n.js`

**Interfaces:**
- Consumes: Task 1 exports; Tasks 2 and 3 routes; `uploader.js`
- Produces: `api.getUsbImages(), setLogo({upload_id}|{usb_path}), deleteLogo(), logoUrl(version)`; `createAppearancePanel(ctx) -> {node, show, cleanup}`; `createColorPicker({label, value, onChange}) -> {node, set(hex)}`

- [ ] Replace hard-coded accent, surface and text colours in the CSS with the variables (`rgba(var(--accent-rgb), a)` for tints), keeping today's values as the `:root` defaults. Player overlay blacks and whites stay.
- [ ] `main.js`: apply the theme from state before the first render and on each `appearance` event (refresh state).
- [ ] Top bar: logo image replaces `i-burst` when `logo_version` is set (max height 48px); shop name hidden only if a logo is set and `show_shop_name` is false.
- [ ] Settings section "Utseende": preset buttons, two pickers (swatches plus hue and lightness sliders), "adjusted" notice, reset, logo preview with "Från USB" list, phone upload (hidden on the kiosk, as `isKioskHost` tells) and remove, name switch. Save on release, not on every slider step.
- [ ] Run `node --test frontend/tests/` (i18n test passes), check in the browser at 1280×800 and phone width with `night` and `light`, commit `feat: appearance settings`.

### Task 6: Import UI

**Files:** Create `frontend/js/views/import-panel.js`; modify `js/api.js`, `js/views/settings.js`, `js/views/wizard.js`, `js/i18n.js`, `css/settings.css`

**Interfaces:**
- Consumes: Task 4 routes
- Produces: `api.importScan(), importStart(), getImport(), importCancel()`; `createImportPanel({onImported}) -> {node, show, cleanup}`

- [ ] Panel: check button, counts and missing list, import button, progress bar polled every second, cancel, messages for `no_usb`, shortfall, `usb_removed`, `copy_failed`. Reopening it shows a running job.
- [ ] Settings section "Importera från USB"; on done mark the "mfrs" section stale. Wizard manufacturer step shows the same panel and refreshes its list on done.
- [ ] Run frontend tests, check in the browser with a temp folder as the stick, commit `feat: import screen`.

### Task 7: Backup, docs and end-to-end

**Files:** Modify `backup.py`, `app.py`, `tests/test_backup.py`, `e2e/smoke.spec.ts`, `deploy/99-pyrotv-usb.rules`, `deploy/README.md`, `docs/design.md`

**Interfaces:**
- Produces: `export_backup(store, dest_dir, logo: Path)`, `import_backup(store, path, logo: Path)`; the JSON gains optional `"logo"` (base64 PNG), `BACKUP_VERSION` stays 1

- [ ] Tests: logo and colours survive export then import; an old backup removes the logo and gives default colours; a bad `logo` value raises `ValueError` and changes nothing.
- [ ] Run, see failure; implement (decoded logo goes through `save_logo`); publish `appearance` after import.
- [ ] E2E: choose preset `light` and check `--bg` changed on the grid; reset and check it is gone.
- [ ] Update the udev comment (stick now also supplies media and logo), add import to `deploy/README.md`, record the features in `docs/design.md`.
- [ ] Run all three test suites, commit `feat: branding in backups, docs`.
