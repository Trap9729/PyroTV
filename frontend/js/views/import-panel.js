// "Import from USB": check the stick, copy what is new, show progress.
// Used by Settings and by the wizard's manufacturer step.
import { getImport, importCancel, importScan, importStart } from "../api.js";
import { el } from "../dom.js";
import { t } from "../i18n.js";
import { changeLabel, formatBytes } from "./settings-logic.js";

const POLL_MS = 1000;

function button(cls, text, onClick) {
  const b = el("button", cls, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

export function createImportPanel({ onImported, onRunning } = {}) {
  let alive = true;
  let timer = null;
  let running = false;

  const node = el("div", "set-card imp");
  const status = el("p", "set-status set-left");
  status.setAttribute("role", "status");
  const missing = el("details", "imp-missing");
  const missingHead = el("summary", "set-label");
  const missingList = el("ul", "imp-list");
  missing.append(missingHead, missingList);
  const changes = el("details", "imp-changes");
  const changesHead = el("summary", "set-label");
  const changesList = el("ul", "imp-list");
  changes.append(changesHead, changesList);
  const bar = el("div", "set-bar");
  const fill = el("div", "set-bar-fill");
  bar.append(fill);
  const check = button("btn btn-ghost set-wide", t("import.check"), () => scan());
  const go = button("btn btn-primary set-wide", t("import.start"), () => start());
  const cancel = button("btn btn-ghost set-wide", t("common.cancel"), () => importCancel().catch(() => {}));
  node.append(el("p", "set-note", t("import.hint")), check, status, changes, missing, bar, go, cancel);

  const say = (text, kind = "") => {
    status.textContent = text;
    status.className = `set-status set-left ${kind}`;
  };
  function idleLayout() {
    changes.hidden = missing.hidden = bar.hidden = go.hidden = cancel.hidden = true;
    check.hidden = false;
    check.disabled = false;
  }
  function setRunning(on) {
    if (running === on) return;
    running = on;
    onRunning?.(on);
  }

  const failText = (err) => {
    const detail = err?.body?.detail;
    if (detail === "no_usb") return t("settings.backup.noUsb");
    if (detail === "disk_full") return t("import.noSpace", { size: formatBytes(err.body.missing_bytes) });
    if (detail === "busy") return t("import.busy");
    return t("import.failed");
  };
  const errorText = {
    usb_removed: () => t("import.usbRemoved"),
    disk_full: () => t("custom.err.disk"),
    copy_failed: () => t("import.failed"),
  };

  async function scan() {
    idleLayout();
    check.disabled = true;
    say(t("import.checking"));
    try {
      const found = await importScan();
      if (!alive) return;
      check.disabled = false;
      say(t("import.summary", { new: found.new, updated: found.updated, present: found.present }));
      changes.hidden = !found.changes.length;
      changes.open = true;
      changesHead.textContent = t("import.changes", { n: found.changes.length });
      changesList.replaceChildren(...found.changes.map((c) => el("li", "", changeLabel(c))));
      missing.hidden = !found.missing.length;
      missingHead.textContent = t("import.missing", { n: found.missing.length });
      missingList.replaceChildren(...found.missing.map((name) => el("li", "", name)));
      go.hidden = found.new + found.updated === 0;
      go.textContent = `${t("import.start")} (${formatBytes(found.bytes)})`;
    } catch (err) {
      if (!alive) return;
      check.disabled = false;
      say(failText(err), "error");
    }
  }

  async function start() {
    go.disabled = true;
    say(t("import.checking"));
    try {
      const s = await importStart();
      if (alive) follow(s);
    } catch (err) {
      if (alive) say(failText(err), "error");
    } finally {
      go.disabled = false;
    }
  }

  function showProgress(s) {
    changes.hidden = missing.hidden = go.hidden = check.hidden = true;
    bar.hidden = cancel.hidden = false;
    fill.style.width = `${s.total_bytes ? Math.round((100 * s.done_bytes) / s.total_bytes) : 0}%`;
    say(t("import.progress", { done: s.done_files, total: s.total_files, size: formatBytes(s.done_bytes) }), "busy");
  }

  function follow(s) {
    clearTimeout(timer);
    if (s.state === "running") {
      setRunning(true);
      showProgress(s);
      timer = setTimeout(poll, POLL_MS);
      return;
    }
    setRunning(false);
    idleLayout();
    if (s.state === "done") say(t("import.done", { n: s.done_files }), "ok");
    else if (s.state === "cancelled") say(t("import.cancelled"), "warn");
    else if (s.state === "error") say((errorText[s.error] ?? errorText.copy_failed)(), "error");
    onImported?.();
  }

  async function poll() {
    try {
      const s = await getImport();
      if (alive) follow(s);
    } catch {
      if (alive) timer = setTimeout(poll, POLL_MS);
    }
  }

  // Pick up a job that is already running (started earlier, or from a phone).
  async function attach() {
    try {
      const s = await getImport();
      if (alive && s.state === "running") follow(s);
    } catch {
      // the buttons still work
    }
  }

  idleLayout();
  attach();
  return {
    node,
    show() {
      if (!running) {
        idleLayout();
        say("");
        attach();
      }
    },
    cleanup() {
      alive = false;
      clearTimeout(timer);
    },
  };
}
