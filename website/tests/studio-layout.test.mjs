import test from "node:test";
import assert from "node:assert/strict";
import {
  allowed,
  canSwap,
  clear,
  createLayout,
  drop,
  History,
  parts,
  placementReport,
  remove,
  summary,
  validateDocument,
  verdict,
} from "../src/studio/layout.js";

const rows = (...r) => createLayout(r.map((x) => (x === "fader" ? ["fader"] : x)));
const empty = [null, null, null, null];

test("every mix of keys and encoders on top, and keys and pots on the bottom, is valid", () => {
  const combos = (other) =>
    Array.from({ length: 16 }, (_, n) => [0, 1, 2, 3].map((b) => ((n >> b) & 1 ? other : "key")));
  let checked = 0;
  for (const top of combos("encoder"))
    for (const bottom of combos("pot")) {
      const doc = rows(top, ["key", "key", "key", "key"], ["key", "key", "key", "key"], bottom);
      assert.deepEqual(validateDocument(doc).rows, doc.rows);
      checked++;
    }
  assert.equal(checked, 256);
});

test("parts only go where the board allows", () => {
  assert.ok(allowed(0, "encoder") && !allowed(1, "encoder"));
  assert.ok(allowed(3, "pot") && !allowed(0, "pot"));
  assert.ok(!allowed(0, "fader") && allowed(1, "fader") && allowed(3, "fader"));
  for (let r = 0; r < 4; r++) assert.ok(allowed(r, "key"));
  assert.throws(() => validateDocument(rows(["pot", null, null, null], empty, empty, empty)));
  assert.throws(() => validateDocument(rows("fader", empty, empty, empty)));
  assert.throws(() => validateDocument({ ...createLayout(), rows: [empty, ["fader", "key"], empty, empty] }));
});

test("verdicts describe what a drop would do", () => {
  const doc = rows(["encoder", "key", null, null], ["key", null, null, null], "fader", ["pot", null, null, null]);
  assert.equal(verdict(doc, "key", 0, 2), "place");
  assert.equal(verdict(doc, "encoder", 1, 1), "invalid");
  assert.equal(verdict(doc, "pot", 0, 1), "invalid");
  assert.equal(verdict(doc, "encoder", 0, 1), "replace");
  assert.equal(verdict(doc, "key", 0, 1), "taken", "an identical part changes nothing");
  assert.equal(verdict(doc, "fader", 1, 0), "replace");
  assert.equal(verdict(doc, "fader", 2, 0), "taken");
  assert.equal(verdict(doc, "key", 2, 3), "replace", "a key over a fader replaces the row");
  assert.equal(verdict(doc, "key", 0, 1, { row: 0, col: 1 }), "same");
  assert.equal(verdict(doc, "key", 0, 0, { row: 0, col: 1 }), "swap");
  assert.equal(verdict(doc, "key", 0, 0, { row: 1, col: 0 }), "taken", "an encoder can't move to row 2");
  assert.equal(verdict(doc, "fader", 1, 0, { row: 2, col: 0 }), "swap");
});

test("moves, swaps and replacements change only what they should", () => {
  const doc = rows(["encoder", "key", "key", "encoder"], ["key", null, null, null], "fader", ["pot", "key", "key", "pot"]);
  const moved = drop(doc, "key", 1, 3, { row: 1, col: 0 });
  assert.deepEqual(moved.rows[1], [null, null, null, "key"]);
  assert.deepEqual(moved.rows[0], doc.rows[0]);

  const swapped = drop(doc, "encoder", 0, 1, { row: 0, col: 0 });
  assert.deepEqual(swapped.rows[0], ["key", "encoder", "key", "encoder"]);

  const fader = drop(doc, "fader", 1, 0, { row: 2, col: 0 });
  assert.deepEqual(fader.rows[1], ["fader"]);
  assert.deepEqual(fader.rows[2], ["key", null, null, null], "the keys trade rows with the fader");

  const replaced = drop(doc, "fader", 3, 0);
  assert.deepEqual(replaced.rows[3], ["fader"]);
  const keyOverFader = drop(doc, "key", 2, 2);
  assert.deepEqual(keyOverFader.rows[2], [null, null, "key", null]);

  assert.throws(() => drop(doc, "pot", 0, 0), /bottom row/);
  assert.throws(() => drop(doc, "key", 0, 0, { row: 1, col: 0 }), /taken/, "the encoder can't trade into row 2");
  assert.ok(!canSwap(doc, "pot", { row: 3, col: 0 }, 1, 0));
});

test("removing and clearing", () => {
  const doc = rows(["encoder", null, null, null], empty, "fader", empty);
  assert.deepEqual(remove(doc, 2, 3).rows[2], empty);
  assert.deepEqual(remove(doc, 0, 0).rows[0], empty);
  assert.equal(parts(clear(doc)).length, 0);
  assert.equal(doc.rows[2][0], "fader", "inputs are not mutated");
});

test("summary recognises module designs by exact layout, not counts", () => {
  const modules = [{ number: 4, rows: [["encoder", "encoder", "encoder", "encoder"], ["key", "key", "key", "key"], ["key", "key", "key", "key"], ["fader"]], firmwarePreset: "keys8_fader1_enc4" }];
  const doc = createLayout(modules[0].rows);
  const info = summary(doc, modules);
  assert.equal(info.module.number, 4);
  assert.ok(info.complete);
  assert.deepEqual(info.counts, { key: 8, encoder: 4, pot: 0, fader: 1 });
  const shuffled = drop(doc, "key", 0, 0); // same counts would differ; a key replaces an encoder
  assert.equal(summary(shuffled, modules).module, null);
  const report = placementReport(doc, modules);
  assert.equal(report.firmwarePreset, "keys8_fader1_enc4");
  assert.equal(report.placements.find((p) => p.type === "fader").connection, "PA6");
  assert.equal(report.placements.find((p) => p.type === "encoder").encoderChannels, "Enc1");
});

test("history is transactional and ignores no-op commits", () => {
  const h = new History(createLayout());
  assert.equal(h.commit(createLayout()), false);
  assert.ok(h.commit(drop(h.doc, "key", 0, 0)));
  assert.ok(h.commit(drop(h.doc, "key", 0, 1)));
  assert.ok(h.undo());
  assert.deepEqual(h.doc.rows[0], ["key", null, null, null]);
  assert.ok(h.redo());
  assert.deepEqual(h.doc.rows[0], ["key", "key", null, null]);
  assert.throws(() => h.commit({ ...h.doc, board: "other" }));
  assert.deepEqual(h.doc.rows[0], ["key", "key", null, null], "a rejected commit leaves the document alone");
});

test("imports are validated before they replace anything", () => {
  assert.throws(() => validateDocument(null));
  assert.throws(() => validateDocument({ ...createLayout(), version: 2 }));
  assert.throws(() => validateDocument({ ...createLayout(), title: "x".repeat(101) }));
  assert.throws(() => validateDocument({ ...createLayout(), appearance: { dark: "yes" } }));
  // Files from the first release, which stored a key colour, still open.
  const legacy = { ...createLayout(), appearance: { keyColor: "#2b2b2e", dark: true } };
  assert.deepEqual(validateDocument(legacy).appearance, { dark: true });
});
