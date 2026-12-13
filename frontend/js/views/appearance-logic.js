// The colours the Appearance screen is working with (no DOM, testable in Node).
import { DEFAULT_ACCENT, DEFAULT_BG, cleanColor } from "../theme.js";

// Changes are remembered until their save has come back, so a second change
// made meanwhile does not send the old value of the first one.
export function createColorDraft(readStored) {
  let pending = {};
  let inFlight = 0;
  const current = () => {
    const stored = readStored();
    return {
      bg: pending.bg ?? cleanColor(stored.bg, DEFAULT_BG),
      accent: pending.accent ?? cleanColor(stored.accent, DEFAULT_ACCENT),
    };
  };
  return {
    current,
    change(patch) {
      pending = { ...pending, ...patch };
      inFlight++;
      return current();
    },
    saved() {
      if (--inFlight <= 0) {
        inFlight = 0;
        pending = {};
      }
    },
  };
}
