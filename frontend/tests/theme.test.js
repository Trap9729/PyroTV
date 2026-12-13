import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ACCENT, DEFAULT_BG, PRESETS, applyTheme, contrast, deriveTheme, hexToHsl, hslToHex, cleanColor } from "../js/theme.js";

const SAMPLES = ["#000000", "#ffffff", "#808080", "#ff0000", "#0b0e1a"];

test("contrast is the WCAG ratio", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
  assert.equal(contrast("#808080", "#808080"), 1);
});

test("the default colours override nothing", () => {
  assert.deepEqual(deriveTheme(DEFAULT_BG, DEFAULT_ACCENT).vars, {});
  assert.deepEqual(deriveTheme("", "").vars, {});
});

test("invalid colours behave as the default", () => {
  for (const bad of ["red", "#fff; x", undefined, null, 5, "#12345"]) {
    assert.deepEqual(deriveTheme(bad, bad).vars, {}, String(bad));
  }
});

test("every colour pair stays readable", () => {
  for (const bg of SAMPLES) {
    for (const accent of SAMPLES) {
      const { vars } = deriveTheme(bg, accent);
      if (!Object.keys(vars).length) continue;
      const at = `bg ${bg} accent ${accent}`;
      assert.ok(contrast(vars["--text"], vars["--bg"]) >= 4.5, `text/bg ${at}`);
      assert.ok(contrast(vars["--text"], vars["--surface-3"]) >= 4.5, `text/surface-3 ${at}`);
      assert.ok(contrast(vars["--text-2"], vars["--surface"]) >= 3, `text-2 ${at}`);
      assert.ok(contrast(vars["--accent"], vars["--bg"]) >= 3, `accent ${at}`);
      assert.ok(contrast(vars["--accent-ink"], vars["--accent"]) >= 4.5, `ink ${at}`);
    }
  }
});

test("an accent equal to the background is adjusted", () => {
  assert.equal(deriveTheme("#808080", "#808080").adjusted, true);
});

test("presets need no adjustment", () => {
  assert.deepEqual(PRESETS.map((p) => p.id), ["night", "red", "green", "blue", "light"]);
  assert.equal(PRESETS[0].bg, DEFAULT_BG);
  assert.equal(PRESETS[0].accent, DEFAULT_ACCENT);
  for (const p of PRESETS) assert.equal(deriveTheme(p.bg, p.accent).adjusted, false, p.id);
});

test("applyTheme sets the variables and removes them again", () => {
  const props = new Map();
  const meta = { content: DEFAULT_BG };
  const root = {
    style: {
      setProperty: (k, v) => props.set(k, v),
      removeProperty: (k) => props.delete(k),
      colorScheme: "",
    },
    ownerDocument: { querySelector: () => meta },
  };
  applyTheme(root, "#f6f4ef", "#b4470c");
  assert.equal(props.get("--bg"), "#f6f4ef");
  assert.equal(root.style.colorScheme, "light");
  assert.equal(meta.content, "#f6f4ef");
  applyTheme(root, "", "");
  assert.equal(props.size, 0);
  assert.equal(root.style.colorScheme, "");
  assert.equal(meta.content, DEFAULT_BG);
});

test("hex and HSL convert both ways", () => {
  assert.deepEqual(hexToHsl("#ff0000"), { h: 0, s: 100, l: 50 });
  assert.equal(hslToHex({ h: 120, s: 100, l: 25 }), "#008000");
  for (const c of ["#000000", "#ffffff", "#ffad42", "#0b0e1a"]) {
    const back = hslToHex(hexToHsl(c));
    assert.ok(contrast(back, c) < 1.02, `${c} -> ${back}`);
  }
});

test("a themed page also sets the sky, thumbnail and status colours", () => {
  const dark = deriveTheme("#081226", "#4fb4ff").vars;
  const light = deriveTheme("#f6f4ef", "#b4470c").vars;
  for (const name of ["--sky", "--thumb-hi", "--thumb-mid", "--thumb-lo", "--kbd-bg", "--glow-rgb"]) {
    assert.ok(dark[name], name);
  }
  for (const vars of [dark, light]) {
    for (const name of ["--danger", "--danger-soft", "--ok", "--ok-soft"]) {
      assert.ok(contrast(vars[name], vars["--surface"]) >= 4.5, name);
    }
  }
});

test("small text stays readable on every card shade", () => {
  const samples = [...SAMPLES, "#3d2c2d", "#101425", "#f6f4ef", "#fff7e6"];
  for (const bg of samples) {
    for (const accent of samples) {
      const { vars } = deriveTheme(bg, accent);
      if (!Object.keys(vars).length) continue;
      const at = `bg ${bg} accent ${accent}`;
      for (const card of ["--surface", "--surface-2"]) {
        assert.ok(contrast(vars["--accent-text"], vars[card]) >= 4.5, `accent text on ${card} ${at}`);
      }
      assert.ok(contrast(vars["--text-2"], vars["--surface-3"]) >= 3, `text-2 ${at}`);
      assert.ok(contrast(vars["--text-3"], vars["--surface"]) >= 3, `text-3 ${at}`);
    }
  }
});

test("cleanColor falls back for anything but #rrggbb", () => {
  assert.equal(cleanColor("#ABCDEF", "#000000"), "#abcdef");
  for (const bad of ["red; x", "", undefined, 3]) assert.equal(cleanColor(bad, "#000000"), "#000000");
});
