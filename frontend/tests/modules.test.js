import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const JS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "js");

function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? jsFiles(p) : p.endsWith(".js") ? [p] : [];
  });
}

// Importing a module links it: a misspelt or missing named import fails here
// instead of leaving the kiosk with a blank screen. main.js needs a DOM.
test("every module's imports resolve", async () => {
  const files = jsFiles(JS_DIR).filter((f) => !f.endsWith("main.js"));
  assert.ok(files.length > 10);
  for (const file of files) await import(pathToFileURL(file));
});
