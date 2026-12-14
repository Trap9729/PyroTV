// Pure settings helpers (no DOM, testable in Node).
import { t } from "../i18n.js";

export const NEW_VALUE = "__new__";
// Same limits as the backend (customs.py MAX_NAME / MAX_CATEGORY / MAX_MANUFACTURER).
export const NAME_MAX = 80;
export const CATEGORY_MAX = 40;
export const MANUFACTURER_MAX = 40;
export const AUTOOFF_OPTIONS = [0, 15, 30, 60, 120];

// 12.4 GiB -> "12,4 GB" (binary steps, Swedish decimal comma).
export function formatBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "0 B";
  if (v < 1024) return `${Math.round(v)} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let x = v / 1024;
  let u = 0;
  while (x >= 1024 && u < units.length - 1) {
    x /= 1024;
    u++;
  }
  return `${x.toFixed(1).replace(".", ",")} ${units[u]}`;
}

// One row in the import's "will be replaced" list. The date is the stick file's.
export function changeLabel({ name, date, reason }) {
  const day = new Date(date * 1000).toLocaleDateString("sv-SE");
  if (reason === "newer") return t("import.newer", { name, date: day });
  if (reason === "older") return t("import.older", { name, date: day });
  return t("import.changed", { name, date: day });
}

export function storagePercent(used, budget) {
  if (!(budget > 0)) return 0;
  return Math.max(0, Math.min(100, (used / budget) * 100));
}

// form: { mfrChoice, newMfr, name, catChoice, newCat, video }
export function validateCustomForm(form) {
  const errors = [];
  const name = String(form.name ?? "").trim();
  if (!name || name.length > NAME_MAX) errors.push("name");
  if (form.mfrChoice === NEW_VALUE) {
    const m = String(form.newMfr ?? "").trim();
    if (!m || m.length > MANUFACTURER_MAX) errors.push("manufacturer");
  } else if (!form.mfrChoice) {
    errors.push("manufacturer");
  }
  if (form.catChoice === NEW_VALUE || !form.catChoice) {
    const c = String(form.newCat ?? "").trim();
    if (!c || c.length > CATEGORY_MAX) errors.push("category");
  }
  if (!form.video) errors.push("video");
  return { ok: errors.length === 0, errors };
}

// After POST /api/custom failed: are the uploaded files gone on the server, so the
// next attempt must upload again? Only for these two answers; a 422 (invalid field)
// or an unknown-manufacturer 404 keeps the uploads for the corrected retry.
const UPLOAD_GONE_DETAILS = new Set(["unknown upload", "upload is incomplete"]);
export function uploadsLost(err) {
  return UPLOAD_GONE_DETAILS.has(err?.body?.detail);
}

// Any error thrown while uploading / creating a custom piece -> Swedish sentence.
export function customErrorMessage(err) {
  const status = typeof err?.status === "number" ? err.status : 0;
  switch (status) {
    case 507:
      return t("custom.err.disk");
    case 413:
      return t("custom.err.size");
    case 415:
      return t("custom.err.format");
    case 409:
      return t("custom.err.exists");
    case 404:
      return t("custom.err.unknownMfr");
    case 422:
      return t("custom.err.invalid");
    case 0:
      return t("custom.err.network");
    default:
      return t("custom.err.generic");
  }
}

export function jobFailureText(serverMessage) {
  const lead = t("custom.jobFailed");
  const msg = String(serverMessage ?? "").trim();
  return msg ? `${lead} ${msg}` : lead;
}
