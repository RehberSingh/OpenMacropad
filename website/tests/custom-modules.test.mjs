import test from 'node:test';
import assert from 'node:assert/strict';

// The store reads and writes localStorage; Node gets an in-memory one.
const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
};

const {
  customModelEntry,
  customModelInfo,
  describeRows,
  forgetCustomModule,
  layerLabels,
  readCustomModules,
  restoreCustomModule,
  storeCustomModule,
} = await import('../src/models/custom-modules.js');

const ROWS = [
  ['encoder', 'encoder', null, null],
  ['key', 'key', 'key', 'key'],
  ['fader'],
  ['pot', null, null, 'pot'],
];

test('modules are stored, renamed in place and deleted', () => {
  memory.clear();
  const a = storeCustomModule({ name: '  My pad  ', rows: ROWS });
  assert.equal(a.name, 'My pad');
  assert.deepEqual(readCustomModules().map((m) => m.id), [a.id]);
  const renamed = storeCustomModule({ id: a.id, name: 'Renamed', rows: ROWS });
  assert.equal(renamed.id, a.id);
  assert.equal(renamed.created, a.created);
  assert.deepEqual(readCustomModules().map((m) => m.name), ['Renamed']);
  forgetCustomModule(a.id);
  assert.deepEqual(readCustomModules(), []);
  restoreCustomModule(renamed);
  assert.deepEqual(readCustomModules().map((m) => m.id), [a.id]);
});

test('a blank name falls back and broken entries are skipped', () => {
  memory.clear();
  assert.equal(storeCustomModule({ name: '   ', rows: ROWS }).name, 'My module');
  memory.set('macropad-custom-modules', JSON.stringify([{ id: 'x', name: 'Bad', rows: [['fader'], [], [], []] }, ...JSON.parse(memory.get('macropad-custom-modules'))]));
  assert.deepEqual(readCustomModules().map((m) => m.name), ['My module']);
  memory.set('macropad-custom-modules', 'not json');
  assert.deepEqual(readCustomModules(), []);
});

test('a custom module is a carousel entry the hub leaves out', () => {
  const entry = customModelEntry({ id: 'abc', name: 'Pad', rows: ROWS });
  assert.equal(entry.id, 'custom-abc');
  assert.equal(entry.custom, true);
  assert.equal(entry.firmwarePreset, null);
  assert.equal(describeRows(ROWS), '4 keys · 2 encoders · 2 pots · 1 fader');
  assert.equal(describeRows([[null, null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]]), 'Empty');
});

test('the info pane names the keycaps the setting picks', () => {
  const entry = customModelEntry({ id: 'abc', name: 'Pad', rows: ROWS });
  const keycaps = (owl) => customModelInfo(entry, owl).stats.find((s) => s.label === 'Keycaps').value;
  assert.equal(keycaps(false), 'Stock');
  assert.equal(keycaps(true), 'Ook (owl)');
  assert.equal(customModelInfo(entry, false).sections.length, 4);
});

test('exploded layers are named like the sixteen modules', () => {
  const keys = [['key', 'key', 'key', 'key'], [null, null, null, null], [null, null, null, null], [null, null, null, null]];
  assert.equal(layerLabels(keys).controls, 'Keycaps');
  assert.equal(layerLabels(keys).switches, 'Outemu Switches');
  const mixed = [['encoder', 'key', 'key', 'encoder'], ['key', 'key', 'key', 'key'], ['fader'], [null, null, null, null]];
  assert.equal(layerLabels(mixed).controls, 'Keycaps, Knobs & Fader Cap');
  assert.equal(layerLabels(mixed).switches, 'Switches, Encoders & Fader');
  const knobs = [['pot', null, null, 'encoder'], ['fader'], ['fader'], [null, null, null, null]];
  assert.equal(layerLabels(knobs).controls, 'Knobs & Fader Caps');
  assert.equal(layerLabels(knobs).switches, 'Encoders, Pots & Faders');
  assert.equal(layerLabels([[null, null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]]).controls, 'Controls');
});
