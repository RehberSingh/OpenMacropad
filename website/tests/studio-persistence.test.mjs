import test from "node:test";
import assert from "node:assert/strict";
import { createLayout } from "../src/studio/layout.js";
import { restoreLayout, saveLayout, STORAGE_KEY } from "../src/studio/persistence.js";

class Memory {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
}

test("saves round-trip and keep the previous save as a backup", () => {
  const s = new Memory();
  const a = createLayout([["key", null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]]);
  const b = { ...a, title: "Second" };
  saveLayout(s, a);
  saveLayout(s, b);
  assert.equal(restoreLayout(s).document.title, "Second");
  assert.equal(JSON.parse(s.getItem(`${STORAGE_KEY}-backup`)).title, "Untitled layout");
});

test("unreadable saves are preserved and the backup restored", () => {
  const s = new Memory();
  saveLayout(s, createLayout());
  saveLayout(s, { ...createLayout(), title: "Good" });
  s.setItem(STORAGE_KEY, "{not json");
  const result = restoreLayout(s);
  assert.equal(result.document.title, "Untitled layout");
  assert.match(result.warning, /previous save/);
  assert.equal(s.getItem(`${STORAGE_KEY}-recovery`), "{not json");
});

test("no save at all is not an error", () => {
  assert.deepEqual(restoreLayout(new Memory()), { document: null, warning: null });
});
