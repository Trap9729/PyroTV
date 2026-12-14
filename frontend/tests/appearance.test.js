import { test } from "node:test";
import assert from "node:assert/strict";

import { createColorDraft, customProfile } from "../js/views/appearance-logic.js";
import { createColorPicker } from "../js/views/color-picker.js";

test("a second change before the first is saved keeps both", () => {
  const stored = { bg: "#000000", accent: "#ffffff" };
  const draft = createColorDraft(() => stored);
  draft.change({ bg: "#111111" });
  assert.deepEqual(draft.change({ accent: "#222222" }), { bg: "#111111", accent: "#222222" });
  draft.saved();
  assert.deepEqual(draft.current(), { bg: "#111111", accent: "#222222" }); // one still in flight
  draft.saved();
  assert.deepEqual(draft.current(), stored);
});

test("a corrupt stored colour reads as the default", () => {
  const draft = createColorDraft(() => ({ bg: "red; x", accent: "#ABCDEF" }));
  assert.deepEqual(draft.current(), { bg: "#0b0e1a", accent: "#abcdef" });
});

// Just enough DOM to build a picker.
function fakeElement(tag) {
  const handlers = {};
  return {
    tag,
    children: [],
    style: {},
    value: "",
    append(...nodes) { this.children.push(...nodes); },
    setAttribute() {},
    addEventListener: (type, fn) => (handlers[type] ??= []).push(fn),
    fire(type) { for (const fn of handlers[type] ?? []) fn(); },
  };
}
const find = (node, tag) =>
  node.tag === tag ? [node] : (node.children ?? []).flatMap((c) => find(c, tag));

test("a refresh does not move a slider that is being dragged", () => {
  globalThis.document = { createElement: fakeElement };
  try {
    const picker = createColorPicker({ label: "x", value: "#ff0000", onChange: () => {} });
    const [hue] = find(picker.node, "input");
    hue.value = "120";
    hue.fire("input");
    picker.set("#ff0000");
    assert.equal(hue.value, "120");
    hue.fire("change");
    picker.set("#ff0000");
    assert.equal(hue.value, "0");
  } finally {
    delete globalThis.document;
  }
});

test("customProfile needs both colours to be valid", () => {
  assert.deepEqual(customProfile({ custom_bg: "#081226", custom_accent: "#4FB4FF" }), {
    bg: "#081226",
    accent: "#4fb4ff",
  });
  assert.equal(customProfile({ custom_bg: "#081226", custom_accent: "" }), null);
  assert.equal(customProfile({ custom_bg: "red", custom_accent: "#4fb4ff" }), null);
  assert.equal(customProfile(undefined), null);
});
