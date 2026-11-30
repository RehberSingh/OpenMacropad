import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildDownloads, REPO } from '../scripts/downloads/build.mjs';
import { controls, counts, PRINT, printFiles } from '../scripts/downloads/parts.mjs';
import { unzip, zip } from '../scripts/downloads/zip.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(join(here, '../public/studio/catalog.json'), 'utf8'));
const layout = (n) => catalog.modules.find((m) => m.number === n).rows;
const files = buildDownloads();

const csvRow = (csv, item) => csv.split('\r\n').find((line) => line.split(',')[1] === item)?.split(',');

test('zip round trip, stored and deflated', () => {
  const entries = [
    { name: 'a.txt', data: 'hello '.repeat(100) },
    { name: 'dir/ü.bin', data: Buffer.from([1, 2, 3]) },
  ];
  const out = unzip(zip(entries));
  assert.deepEqual(out.map((e) => e.name), ['a.txt', 'dir/ü.bin']);
  assert.equal(out[0].data.toString(), 'hello '.repeat(100));
  assert.deepEqual([...out[1].data], [1, 2, 3]);
  assert.ok(zip(entries).equals(zip(entries)), 'same files, same bytes');
});

test('controls map to the module PCB footprints', () => {
  // Row by row from the top; the PCB numbers keys by column
  assert.deepEqual(controls(layout(1)).slice(0, 5).map((c) => c.ref), ['SW1', 'SW5', 'SW9', 'SW13', 'SW2']);
  const m14 = controls(layout(14));
  assert.deepEqual(m14.filter((c) => c.kind === 'encoder').map((c) => c.ref), ['SW20', 'SW18']);
  assert.deepEqual(m14.filter((c) => c.kind === 'fader').map((c) => c.ref), ['R2', 'R3']);
  assert.deepEqual(controls(layout(3)).filter((c) => c.kind === 'pot').map((c) => c.ref), ['RV4', 'RV3', 'RV2', 'RV1']);
  assert.deepEqual(counts(layout(16)), { key: 4, encoder: 2, pot: 2, fader: 2 });
});

test('every print file a module needs is in the repository', () => {
  const all = [...PRINT.hub, ...catalog.modules.flatMap((m) => printFiles(m.number, m.rows))];
  for (const path of new Set(all)) assert.ok(existsSync(join(REPO, path)), path);
});

test('every module has its downloads, and each card points at a built file', () => {
  const index = JSON.parse(files['index.json']);
  assert.equal(Object.keys(index.modules).length, 16);
  for (const [number, cards] of Object.entries(index.modules)) {
    assert.deepEqual(cards.map((c) => c.id), ['print', 'parts', 'pcb', 'hub', 'all'], `Macropad ${number}`);
    for (const card of cards) {
      assert.ok(files[card.url.replace(/^downloads\//, '')], card.url);
      assert.match(card.size, /^\d+(\.\d)? (KB|MB)$/);
    }
  }
});

test('a print zip holds that faceplate and only the knobs it needs', () => {
  const names = unzip(files['macropad-3/OpenMacropad-macropad-3-print-files.zip']).map((e) => e.name);
  assert.ok(names.includes('models/faceplates/Module 3 Faceplate.stl'));
  assert.ok(names.includes('models/case/Base Case.stl'));
  assert.ok(names.includes('models/knobs/pot_knob.3mf'));
  assert.ok(!names.some((n) => n.includes('encoder_knob') || n.includes('Fader handle')));
  assert.ok(!names.some((n) => /Module (?!3 )\d+ Faceplate/.test(n)));
});

test('parts lists count the controls', () => {
  const csv = files['macropad-16/OpenMacropad-macropad-16-parts.csv'].toString();
  assert.equal(csvRow(csv, 'Key switch')[2], '4');
  assert.equal(csvRow(csv, 'Rotary encoder with push switch')[2], '2');
  assert.equal(csvRow(csv, 'Potentiometer')[2], '2');
  assert.equal(csvRow(csv, 'Slide fader')[2], '2');
  assert.equal(csvRow(csv, 'STM32G030C8Tx')[2], '1');
  const keysOnly = files['macropad-1/OpenMacropad-macropad-1-parts.csv'].toString();
  assert.equal(csvRow(keysOnly, 'Key switch')[2], '16');
  assert.equal(csvRow(keysOnly, 'Slide fader'), undefined);
});

test('the everything zip has all sixteen faceplates, both boards and every parts list', () => {
  const names = unzip(files['OpenMacropad-all-hardware.zip']).map((e) => e.name);
  for (let n = 1; n <= 16; n++) {
    assert.ok(names.includes(`models/faceplates/Module ${n} Faceplate.stl`), `faceplate ${n}`);
    assert.ok(names.includes(`parts/Macropad ${n} parts list.csv`), `parts ${n}`);
  }
  assert.ok(names.includes('pcb/module/Macropad_PCB_1.kicad_pcb'));
  assert.ok(names.includes('pcb/hub/Main_Hub.kicad_pcb'));
  assert.ok(names.includes('parts/Hub parts list.csv'));
  assert.ok(!names.some((n) => /\.kicad_prl$|\.DS_Store|-backups\//.test(n)));
});
