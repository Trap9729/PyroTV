// Derives every themed CSS variable from two colours. No DOM except applyTheme.

export const DEFAULT_BG = "#0b0e1a";
export const DEFAULT_ACCENT = "#ffad42";

export const PRESETS = [
  { id: "night", bg: DEFAULT_BG, accent: DEFAULT_ACCENT },
  { id: "red", bg: "#1a0b0e", accent: "#ff5a4f" },
  { id: "green", bg: "#08160f", accent: "#5fd38a" },
  { id: "blue", bg: "#081226", accent: "#4fb4ff" },
  { id: "light", bg: "#f6f4ef", accent: "#b4470c" },
];

const VAR_NAMES = [
  "--bg", "--bg-deep", "--surface", "--surface-2", "--surface-3", "--line", "--line-strong",
  "--text", "--text-2", "--text-3", "--accent", "--accent-2", "--accent-grad", "--accent-ink", "--accent-rgb", "--accent-text",
  "--glow-rgb", "--sky", "--thumb-hi", "--thumb-mid", "--thumb-lo", "--kbd-bg",
  "--danger", "--danger-soft", "--ok", "--ok-soft", "--toast-bg", "--toast-ink",
];

const HEX = /^#[0-9a-f]{6}$/i;
export const cleanColor = (v, fallback) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : fallback);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (parts) => "#" + parts.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, f) => {
  const other = rgb(b);
  return hex(rgb(a).map((v, i) => v + (other[i] - v) * f));
};

function luminance(color) {
  const [r, g, b] = rgb(color).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The preferred colour if it is readable on `on`, else black or white.
function inkFor(on, preferred) {
  if (contrast(preferred, on) >= 4.5) return preferred;
  return contrast("#000000", on) >= contrast("#ffffff", on) ? "#000000" : "#ffffff";
}

// `from` faded towards `to` as far as `start`, backing off until it keeps `min` contrast.
function faded(from, to, start, min) {
  for (let f = start; f > 0; f -= 0.05) {
    const c = mix(from, to, f);
    if (contrast(c, to) >= min) return c;
  }
  return from;
}

function visibleAccent(accent, bg, dark) {
  if (contrast(accent, bg) >= 3) return accent;
  for (const target of dark ? ["#ffffff", "#000000"] : ["#000000", "#ffffff"]) {
    for (let f = 0.05; f <= 1.001; f += 0.05) {
      const c = mix(accent, target, f);
      if (contrast(c, bg) >= 3) return c;
    }
  }
  return accent;
}

export function deriveTheme(bgInput, accentInput) {
  const bg = cleanColor(bgInput, DEFAULT_BG);
  const wanted = cleanColor(accentInput, DEFAULT_ACCENT);
  const dark = contrast("#ffffff", bg) >= contrast("#000000", bg);
  if (bg === DEFAULT_BG && wanted === DEFAULT_ACCENT) return { vars: {}, adjusted: false, light: false };

  const text = inkFor(bg, dark ? "#f5f1e8" : "#14182b");
  let toward = dark ? "#ffffff" : "#000000";
  // Mid-tone backgrounds: raising surfaces would swallow the text, so sink them.
  if (contrast(text, mix(bg, toward, 0.16)) < 4.5) toward = dark ? "#000000" : "#ffffff";
  const surface = mix(bg, toward, 0.05);
  let deep = mix(bg, "#000000", dark ? 0.35 : 0.05);
  if (contrast(text, deep) < 4.5) deep = bg;

  const accent = visibleAccent(wanted, bg, dark);
  const ink = inkFor(accent, "#1d0f02");
  const shade = (target, f) => {
    const c = mix(accent, target, f);
    return contrast(ink, c) >= 4.5 ? c : accent;
  };
  const accent2 = shade("#000000", 0.12);
  const lineRgb = rgb(text).join(", ");
  const surface2 = mix(bg, toward, 0.1);
  const surface3 = mix(bg, toward, 0.16);
  // Accent used as small text on a card needs more contrast than a button fill.
  const accentText = () => {
    for (let f = 0; f <= 1.001; f += 0.05) {
      const c = mix(accent, text, f);
      if (contrast(c, surface) >= 4.5 && contrast(c, surface2) >= 4.5) return c;
    }
    return text;
  };
  // Faded text is measured against whichever card shade it reads worst on.
  const worstCard = contrast(text, surface) < contrast(text, surface3) ? surface : surface3;
  // Status colours keep their hue and move in lightness until readable on a card.
  const onCard = (color) => {
    for (let f = 0; f <= 1.001; f += 0.05) {
      const c = mix(color, text, f);
      if (contrast(c, surface) >= 4.5) return c;
    }
    return text;
  };

  return {
    adjusted: accent !== wanted,
    light: !dark,
    vars: {
      "--bg": bg,
      "--bg-deep": deep,
      "--surface": surface,
      "--surface-2": surface2,
      "--surface-3": surface3,
      "--line": `rgba(${lineRgb}, 0.12)`,
      "--line-strong": `rgba(${lineRgb}, 0.22)`,
      "--text": text,
      "--text-2": faded(text, worstCard, 0.35, 3.5),
      "--text-3": faded(text, worstCard, 0.55, 3),
      "--accent": accent,
      "--accent-text": accentText(),
      "--accent-2": accent2,
      "--accent-grad": `linear-gradient(135deg, ${shade("#ffffff", 0.2)} 0%, ${accent} 55%, ${accent2} 100%)`,
      "--accent-ink": ink,
      "--accent-rgb": rgb(accent).join(", "),
      "--glow-rgb": rgb(accent).join(", "),
      "--sky": surface,
      "--thumb-hi": mix(bg, toward, 0.16),
      "--thumb-mid": mix(bg, toward, 0.1),
      "--thumb-lo": surface,
      "--kbd-bg": surface,
      "--toast-bg": mix(bg, toward, 0.1),
      "--toast-ink": text,
      "--danger": onCard(dark ? "#ff9b86" : "#b23015"),
      "--danger-soft": onCard(dark ? "#ffb4a3" : "#a8321c"),
      "--ok": onCard(dark ? "#8fe3a4" : "#1f7a3d"),
      "--ok-soft": onCard(dark ? "#9ff0c4" : "#17683a"),
    },
  };
}

export function applyTheme(rootEl, bg, accent) {
  const { vars, light } = deriveTheme(bg, accent);
  for (const name of VAR_NAMES) {
    if (name in vars) rootEl.style.setProperty(name, vars[name]);
    else rootEl.style.removeProperty(name);
  }
  rootEl.style.colorScheme = light ? "light" : "";
  const meta = rootEl.ownerDocument?.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = vars["--bg"] ?? DEFAULT_BG;
}

export function hexToHsl(color) {
  const [r, g, b] = rgb(color).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const l = max - d / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: Math.round(h * 60), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToHex({ h, s, l }) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n) => {
    const k = (n + h / 30) % 12;
    return 255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return hex([channel(0), channel(8), channel(4)]);
}
