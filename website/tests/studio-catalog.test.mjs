import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createLayout, summary, validateDocument } from "../src/studio/layout.js";

const root = new URL("../public/studio/", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("catalog.json", root)));

test("socket measurements cover the whole board", () => {
  assert.equal(catalog.sockets.key.length, 16);
  assert.equal(catalog.sockets.encoder.length, 4);
  assert.equal(catalog.sockets.pot.length, 4);
  assert.equal(catalog.sockets.fader.length, 3);
  // Keys are on a 19 mm pitch inside the 85 × 100 mm PCB.
  const [a, b] = catalog.sockets.key;
  assert.ok(Math.abs(b[0] - a[0] - 0.019) < 0.0005);
  for (const [x, z] of Object.values(catalog.sockets).flat()) {
    assert.ok(Math.abs(x) < 0.0425 && Math.abs(z) < 0.05);
  }
});

test("all sixteen module designs are valid layouts and recognise themselves", () => {
  assert.equal(catalog.modules.length, 16);
  const signatures = new Set();
  for (const m of catalog.modules) {
    const doc = validateDocument(createLayout(m.rows));
    assert.equal(summary(doc, catalog.modules).module.number, m.number);
    signatures.add(JSON.stringify(m.rows));
  }
  assert.equal(signatures.size, 16, "no two designs share a layout");
  const presets = catalog.modules.filter((m) => m.firmwarePreset).map((m) => m.firmwarePreset);
  assert.deepEqual(presets, ["keys16", "keys12_enc4", "keys12_pot4", "keys8_fader1_enc4", "enc4_fader3", "keys8_pot4_enc4"]);
});

test("every asset is present with source provenance", () => {
  for (const name of ["board", "case", "key", "key-owl", "encoder", "pot", "fader"]) {
    assert.ok(existsSync(new URL(`${name}.glb`, root)), name);
    const info = catalog.assets[name];
    assert.match(info.sourceSha256, /^[0-9a-f]{64}$/);
    assert.ok(info.meshCount > 0);
  }
  for (const kind of ["key", "encoder", "pot", "fader"]) assert.ok(catalog.assets[kind].movingMeshCount > 0, kind);
});
