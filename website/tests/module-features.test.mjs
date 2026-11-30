import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { browseModules, describeCounts, featureCounts, featureList } from '../src/models/module-features.js';

const catalog = JSON.parse(readFileSync(new URL('../public/studio/catalog.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'));
// The carousel's entries once the catalog is in: name, detail and rows
const models = manifest.modules.map((m) => ({
  name: m.name,
  detail: m.detail,
  rows: catalog.modules.find((d) => d.name === m.name).rows,
}));
const names = (list) => list.map((entry) => entry.model.name.replace('Macropad ', ''));

test('counts from the layout match the manifest detail of every module', () => {
  for (const model of models) {
    assert.deepEqual(featureCounts(model), featureCounts({ detail: model.detail }), model.name);
  }
  assert.deepEqual(featureCounts(models[15]), { key: 4, encoder: 2, pot: 2, fader: 2 });
});

test('custom layouts count their parts and skip empty sockets', () => {
  const rows = [['encoder', null, 'key', null], ['fader'], [null, null, null, null], ['pot', 'key', null, null]];
  assert.deepEqual(featureCounts({ rows, detail: 'ignored 9 keys' }), { key: 2, encoder: 1, pot: 1, fader: 1 });
  assert.deepEqual(featureCounts({}), { key: 0, encoder: 0, pot: 0, fader: 0 });
});

test('sorting by number keeps the carousel order', () => {
  assert.deepEqual(names(browseModules(models)), models.map((m) => m.name.replace('Macropad ', '')));
});

test('sorting by a control puts the most first, ties in module order', () => {
  assert.deepEqual(names(browseModules(models, { sort: 'fader' })).slice(0, 4), ['5', '12', '9', '10']);
  assert.deepEqual(names(browseModules(models, { sort: 'key' })).slice(0, 2), ['1', '2']);
  // Knobs are encoders and pots: 6, 8 and 9 have eight
  assert.deepEqual(names(browseModules(models, { sort: 'knob' })).slice(0, 3), ['6', '8', '9']);
});

test('filters bring the modules with every picked control to the front', () => {
  const list = browseModules(models, { sort: 'key', filters: ['pot', 'fader'] });
  const matching = list.filter((e) => e.match);
  assert.deepEqual(names(matching), ['8', '16', '9']);
  assert.deepEqual(list.slice(0, 3), matching, 'matches come first');
  assert.equal(list.length, 16, 'the rest stay, after them');
  assert.deepEqual(names(browseModules(models, { filters: ['key', 'encoder', 'pot', 'fader'] }).filter((e) => e.match)), ['8', '16']);
});

test('text for counts and filters', () => {
  assert.equal(describeCounts({ key: 8, encoder: 4, pot: 0, fader: 1 }), '8 keys, 4 encoders, 1 fader');
  assert.equal(describeCounts({ key: 0, encoder: 0, pot: 0, fader: 0 }), 'No controls');
  assert.equal(featureList(['fader', 'pot']), 'pots and faders');
  assert.equal(featureList(['key', 'pot', 'fader']), 'keys, pots and faders');
});
