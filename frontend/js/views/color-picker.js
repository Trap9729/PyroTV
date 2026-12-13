// A touch colour picker: swatches plus hue, saturation and lightness sliders.
// onChange fires on release, not on every slider step.
import { el } from "../dom.js";
import { t } from "../i18n.js";
import { hexToHsl, hslToHex } from "../theme.js";

const SWATCHES = [
  "#000000", "#0b0e1a", "#1f2937", "#f6f4ef", "#ffffff", "#e11d48",
  "#ff6a3d", "#ffad42", "#facc15", "#22c55e", "#0ea5e9", "#7c3aed",
];

export function createColorPicker({ label, value, onChange }) {
  const node = el("div", "set-field picker");
  const head = el("div", "picker-head");
  const chip = el("span", "picker-chip");
  const code = el("span", "picker-code");
  head.append(el("span", "set-label", label), chip, code);

  const swatches = el("div", "picker-swatches");
  for (const color of SWATCHES) {
    const b = el("button", "picker-swatch");
    b.type = "button";
    b.style.background = color;
    b.setAttribute("aria-label", `${label} ${color}`);
    b.addEventListener("click", () => {
      set(color);
      onChange(color);
    });
    swatches.append(b);
  }

  const slider = (text, max) => {
    const row = el("label", "picker-row");
    const input = el("input", "picker-range");
    input.type = "range";
    input.min = "0";
    input.max = String(max);
    row.append(el("span", "picker-name", text), input);
    return { row, input };
  };
  const hue = slider(t("appearance.hue"), 359);
  const sat = slider(t("appearance.saturation"), 100);
  const light = slider(t("appearance.lightness"), 100);
  // A refresh from the server must not move a slider under the finger.
  let dragging = false;
  const release = () => (dragging = false);
  const current = () => hslToHex({ h: +hue.input.value, s: +sat.input.value, l: +light.input.value });
  for (const { input } of [hue, sat, light]) {
    input.addEventListener("input", () => {
      dragging = true;
      paint(current());
    });
    input.addEventListener("change", () => {
      release();
      onChange(current());
    });
    // "change" does not fire when the thumb ends where it started.
    for (const type of ["pointerup", "pointercancel", "blur"]) input.addEventListener(type, release);
  }

  function paint(color) {
    chip.style.background = color;
    code.textContent = color;
  }
  function set(color) {
    if (dragging) return;
    const { h, s, l } = hexToHsl(color);
    hue.input.value = String(h);
    sat.input.value = String(s);
    light.input.value = String(l);
    paint(color);
  }

  set(value);
  node.append(head, swatches, hue.row, sat.row, light.row);
  return { node, set };
}
