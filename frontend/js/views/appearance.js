// Settings > Utseende: theme colours and the shop's logo.
import { deleteLogo, getUsbImages, logoUrl, putSettings, setLogo } from "../api.js";
import { el } from "../dom.js";
import { t } from "../i18n.js";
import { isKioskHost } from "../keyboard-logic.js";
import { showToast } from "../toast.js";
import { DEFAULT_ACCENT, DEFAULT_BG, PRESETS, deriveTheme } from "../theme.js";
import { uploadFile } from "../uploader.js";
import { createColorDraft, customProfile } from "./appearance-logic.js";
import { createColorPicker } from "./color-picker.js";
import { confirmDialog } from "./confirm.js";

function button(cls, text, onClick) {
  const b = el("button", cls, text);
  b.type = "button";
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

export function createAppearancePanel(ctx) {
  let alive = true;
  const node = el("div", "set-stack");
  const draft = createColorDraft(() => ({ bg: ctx.state?.theme_bg, accent: ctx.state?.theme_accent }));

  // Saves run one after another so the last tap wins.
  let queue = Promise.resolve();
  const run = (fn, failText) => {
    queue = queue.then(async () => {
      try {
        await fn();
        await ctx.refreshState();
      } catch (err) {
        if (alive) showToast(failText?.(err) ?? t("wizard.saveError"));
      }
      if (alive) paint();
    });
    return queue;
  };
  // The default pair is stored as "" so the built-in look stays untouched.
  const saveColors = (patch) => {
    const { bg, accent } = draft.change(patch);
    const isDefault = bg === DEFAULT_BG && accent === DEFAULT_ACCENT;
    run(() =>
      putSettings({ theme_bg: isDefault ? "" : bg, theme_accent: isDefault ? "" : accent }),
    ).then(() => {
      draft.saved();
      if (alive) paint();
    });
  };

  // ----- colours -----
  const themeCard = el("div", "set-card");
  const names = {
    night: t("appearance.preset.night"),
    red: t("appearance.preset.red"),
    green: t("appearance.preset.green"),
    blue: t("appearance.preset.blue"),
    light: t("appearance.preset.light"),
  };
  const presets = el("div", "preset-row");
  const presetButtons = PRESETS.map((p) => {
    const b = button("btn btn-ghost preset", "", () => saveColors({ bg: p.bg, accent: p.accent }));
    const dot = el("span", "preset-dot");
    dot.style.backgroundImage = `linear-gradient(135deg, ${p.bg} 50%, ${p.accent} 50%)`;
    b.append(dot, document.createTextNode(names[p.id]));
    presets.append(b);
    return { b, p };
  });
  // "Egen": one saved pair of colours, shown once something is saved.
  const customDot = el("span", "preset-dot");
  const customButton = button("btn btn-ghost preset", "", () => {
    const saved = customProfile(ctx.state);
    if (saved) saveColors(saved);
  });
  customButton.append(customDot, document.createTextNode(t("appearance.preset.custom")));
  presets.append(customButton);
  const saveCustom = button("set-link", t("appearance.saveCustom"), async () => {
    const { bg, accent } = draft.current();
    if (customProfile(ctx.state)) {
      const ok = await confirmDialog({
        title: t("appearance.saveCustomTitle"),
        message: t("appearance.saveCustomMsg"),
        okLabel: t("appearance.saveCustomOk"),
      });
      if (!ok || !alive) return;
    }
    run(() => putSettings({ custom_bg: bg, custom_accent: accent }));
  });
  const bgPicker = createColorPicker({
    label: t("appearance.background"),
    value: draft.current().bg,
    onChange: (c) => saveColors({ bg: c }),
  });
  const accentPicker = createColorPicker({
    label: t("appearance.accent"),
    value: draft.current().accent,
    onChange: (c) => saveColors({ accent: c }),
  });
  const adjusted = el("p", "set-status set-left warn", "");
  adjusted.setAttribute("role", "status");
  const reset = button("set-link", t("appearance.reset"), () => saveColors({ bg: DEFAULT_BG, accent: DEFAULT_ACCENT }));
  themeCard.append(
    el("span", "set-label", t("appearance.theme")),
    presets, bgPicker.node, accentPicker.node, adjusted, saveCustom, reset,
  );

  // ----- logo -----
  const logoCard = el("div", "set-card");
  const preview = el("img", "logo-preview");
  preview.alt = t("appearance.logo");
  const none = el("p", "set-note", t("appearance.logoNone"));
  const logoFail = (err) => {
    if (err?.body?.detail === "no_usb") return t("settings.backup.noUsb");
    if (err?.status === 422 || err?.status === 415 || err?.status === 413) return t("appearance.logoInvalid");
    return t("wizard.saveError");
  };
  const files = el("div", "logo-files");
  const fromUsb = button("btn btn-ghost", t("appearance.fromUsb"), async () => {
    files.replaceChildren(el("p", "set-note", t("wizard.loading")));
    try {
      const { files: found } = await getUsbImages();
      if (!alive) return;
      files.replaceChildren();
      if (!found.length) files.append(el("p", "set-note", t("appearance.usbEmpty")));
      for (const path of found) {
        files.append(
          button("btn btn-ghost logo-file", path, () => {
            files.replaceChildren();
            run(() => setLogo({ usb_path: path }), logoFail);
          }),
        );
      }
    } catch (err) {
      if (alive) files.replaceChildren(el("p", "set-status set-left error", logoFail(err)));
    }
  });
  const input = el("input", "set-file-input");
  input.type = "file";
  input.accept = "image/png,image/jpeg,image/webp";
  input.tabIndex = -1;
  input.setAttribute("aria-label", t("appearance.upload"));
  const pick = button("btn btn-ghost", t("appearance.upload"), () => input.click());
  // The touchscreen has no files of its own; uploading is for phones.
  pick.hidden = isKioskHost(location.hostname, location.search);
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    pick.disabled = true;
    run(async () => {
      await setLogo({ upload_id: await uploadFile(file, "image") });
    }, logoFail).finally(() => (pick.disabled = false));
  });
  const remove = button("btn btn-ghost btn-danger-ghost", t("appearance.remove"), () => run(() => deleteLogo()));
  const actions = el("div", "set-file");
  actions.append(input, fromUsb, pick, remove);

  const nameRow = el("div", "logo-name-row");
  const nameSwitch = button("set-switch", "", () =>
    run(() => putSettings({ show_shop_name: ctx.state?.show_shop_name === false })),
  );
  nameSwitch.setAttribute("role", "switch");
  nameSwitch.setAttribute("aria-label", t("appearance.showName"));
  nameSwitch.append(el("span", "set-knob"));
  nameRow.append(el("span", "set-label", t("appearance.showName")), nameSwitch);

  logoCard.append(el("span", "set-label", t("appearance.logo")), preview, none, actions, files, nameRow);
  node.append(themeCard, logoCard);

  function paint() {
    const { bg, accent } = draft.current();
    for (const { b, p } of presetButtons) b.setAttribute("aria-pressed", String(p.bg === bg && p.accent === accent));
    const saved = customProfile(ctx.state);
    const isSaved = saved?.bg === bg && saved?.accent === accent;
    customButton.hidden = !saved;
    customButton.setAttribute("aria-pressed", String(isSaved));
    if (saved) customDot.style.backgroundImage = `linear-gradient(135deg, ${saved.bg} 50%, ${saved.accent} 50%)`;
    saveCustom.disabled = isSaved;
    bgPicker.set(bg);
    accentPicker.set(accent);
    adjusted.textContent = deriveTheme(bg, accent).adjusted ? t("appearance.adjusted") : "";
    const version = ctx.state?.logo_version;
    preview.hidden = remove.hidden = nameRow.hidden = !version;
    none.hidden = !!version;
    if (version && preview.getAttribute("src") !== logoUrl(version)) preview.src = logoUrl(version);
    nameSwitch.setAttribute("aria-checked", String(ctx.state?.show_shop_name !== false));
  }

  const unsubscribe = ctx.subscribe("state", () => alive && paint());
  paint();

  return {
    node,
    show() {
      files.replaceChildren();
      paint();
    },
    cleanup() {
      alive = false;
      unsubscribe();
    },
  };
}
