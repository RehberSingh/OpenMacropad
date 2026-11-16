import test from "node:test";
import assert from "node:assert/strict";
import { hootPitch } from "../src/audio/owl.js";

test("every socket hoots on a pentatonic note, higher toward the top right", () => {
  const ratio = (f) => Math.round(12 * Math.log2(f / hootPitch(3, 0)));
  const scale = new Set([0, 2, 4, 7, 9, 12, 14]);
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 4; col++) assert.ok(scale.has(ratio(hootPitch(row, col))), `row ${row} col ${col}`);
  assert.ok(hootPitch(0, 3) > hootPitch(3, 0));
  assert.ok(hootPitch(1, 2) > hootPitch(1, 1));
});
