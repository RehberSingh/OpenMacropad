import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  controlPartsFor,
  copyControlColorsToAll,
  moduleControlColors,
  parseControlColors,
  resetModuleControlColors,
  setModuleControlColor,
} from '../src/colors/control-colors.js';

const NAMES = ['Ivory White', 'Charcoal', 'Scarlet Red', 'Sky Blue'];

test('a module never changed wears the defaults', () => {
  assert.deepEqual(moduleControlColors({}, 'Macropad 1 Assembly'), {
    keycaps: 'Charcoal',
    knobs: 'Charcoal',
    indicators: 'Ivory White',
  });
});

test('saved choices drop unknown parts, unknown colours, defaults and junk', () => {
  const json = JSON.stringify({
    a: { keycaps: 'Scarlet Red', knobs: 'Charcoal', indicators: 'Neon', glow: 'Sky Blue' },
    b: { knobs: 'Charcoal' },
    c: 'Scarlet Red',
    d: null,
  });
  assert.deepEqual(parseControlColors(json, NAMES), { a: { keycaps: 'Scarlet Red' } });
  assert.deepEqual(parseControlColors('not json', NAMES), {});
  assert.deepEqual(parseControlColors('[1,2]', NAMES), {});
  assert.deepEqual(parseControlColors(null, NAMES), {});
});

test('each module keeps its own colours', () => {
  let saved = {};
  saved = setModuleControlColor(saved, 'a', 'keycaps', 'Scarlet Red');
  saved = setModuleControlColor(saved, 'b', 'indicators', 'Sky Blue');
  assert.equal(moduleControlColors(saved, 'a').keycaps, 'Scarlet Red');
  assert.equal(moduleControlColors(saved, 'a').indicators, 'Ivory White');
  assert.equal(moduleControlColors(saved, 'b').keycaps, 'Charcoal');
  assert.equal(moduleControlColors(saved, 'b').indicators, 'Sky Blue');
});

test('choosing the default again forgets the module', () => {
  const before = setModuleControlColor({}, 'a', 'knobs', 'Sky Blue');
  const after = setModuleControlColor(before, 'a', 'knobs', 'Charcoal');
  assert.deepEqual(after, {});
  assert.deepEqual(before, { a: { knobs: 'Sky Blue' } }, 'the old object is left alone');
  assert.equal(setModuleControlColor(before, 'a', 'glow', 'Sky Blue'), before);
});

test('reset and copy to every module', () => {
  const saved = { a: { keycaps: 'Scarlet Red' }, b: { knobs: 'Sky Blue' } };
  assert.deepEqual(resetModuleControlColors(saved, 'a'), { b: { knobs: 'Sky Blue' } });
  assert.deepEqual(copyControlColorsToAll(saved, 'a', ['a', 'b', 'c']), {
    a: { keycaps: 'Scarlet Red' },
    b: { keycaps: 'Scarlet Red' },
    c: { keycaps: 'Scarlet Red' },
  });
  assert.deepEqual(copyControlColorsToAll(saved, 'z', ['a', 'b']), {}, 'copying the defaults clears them');
});

test('only the parts a module has, with a label to suit', () => {
  const ids = (counts) => controlPartsFor(counts).map((p) => `${p.id}:${p.label}`);
  assert.deepEqual(ids({ key: 12, encoder: 0, pot: 0, fader: 0 }), ['keycaps:Keycaps']);
  assert.deepEqual(ids({ key: 8, encoder: 4, pot: 0, fader: 0 }), ['keycaps:Keycaps', 'knobs:Knobs', 'indicators:Knob indicators']);
  assert.deepEqual(ids({ key: 4, encoder: 2, pot: 2, fader: 2 }), [
    'keycaps:Keycaps',
    'knobs:Knobs and fader caps',
    'indicators:Knob indicators',
  ]);
  assert.deepEqual(ids({ key: 0, encoder: 0, pot: 0, fader: 1 }), ['knobs:Fader caps']);
});
