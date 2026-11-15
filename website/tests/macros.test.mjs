import test from 'node:test';
import assert from 'node:assert/strict';
import { chordLabel, keyFromEvent, modifiersFromEvent, sequenceToActions } from '../src/device/macros/keys.js';
import { ACTIONS, GROUPS, GROUP_META, actionAvailable, appRef, describeAction, describeBinding, detectDial, makeDial, tidyTriggers } from '../src/device/macros/catalog.js';
import { templateBindings, templateForApp } from '../src/device/macros/templates.js';

const keydown = (code, key, mods = {}) => ({ code, key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test('the recorder reads the physical key, not the shifted character', () => {
  assert.equal(keyFromEvent(keydown('Digit1', '!', { shiftKey: true })), '1');
  assert.equal(keyFromEvent(keydown('KeyZ', 'Z', { shiftKey: true })), 'z');
  assert.equal(keyFromEvent(keydown('Slash', '?')), '/');
  assert.equal(keyFromEvent(keydown('F13', 'F13')), 'F13');
  assert.equal(keyFromEvent(keydown('ArrowLeft', 'ArrowLeft')), 'ArrowLeft');
  assert.equal(keyFromEvent(keydown('NumpadEnter', 'Enter')), 'Enter');
  assert.equal(keyFromEvent(keydown('ShiftLeft', 'Shift', { shiftKey: true })), null);
});

test('Cmd on a Mac and Ctrl on Windows both record as primary', () => {
  assert.deepEqual(modifiersFromEvent(keydown('KeyS', 's', { metaKey: true }), 'macos'), ['primary']);
  assert.deepEqual(modifiersFromEvent(keydown('KeyS', 's', { ctrlKey: true }), 'windows'), ['primary']);
  assert.deepEqual(modifiersFromEvent(keydown('KeyS', 's', { ctrlKey: true, shiftKey: true }), 'macos'), ['ctrl', 'shift']);
  assert.deepEqual(modifiersFromEvent(keydown('KeyS', 's', { metaKey: true }), 'windows'), ['meta']);
});

test('shortcut labels follow each system', () => {
  assert.equal(chordLabel(['shift', 'primary'], 'z', 'macos'), '⇧⌘Z');
  assert.equal(chordLabel(['shift', 'primary'], 'z', 'windows'), 'Shift+Ctrl+Z');
  assert.equal(chordLabel([], 'Enter', 'macos'), '↩');
  assert.equal(chordLabel([], '', 'macos'), '');
});

test('a recorded sequence becomes text, shortcuts and waits', () => {
  const actions = sequenceToActions([
    { time: 0, key: 'h', mods: [], char: 'h' },
    { time: 20, key: 'i', mods: ['shift'], char: 'I' },
    { time: 500, key: 'Enter', mods: [], char: null },
    { time: 520, key: 's', mods: ['primary'], char: 's' },
  ]);
  assert.deepEqual(actions, [
    { type: 'text', text: 'hI', paste: false },
    { type: 'delay', ms: 480 },
    { type: 'keys', modifiers: [], key: 'Enter' },
    { type: 'keys', modifiers: ['primary'], key: 's' },
  ]);
});

test('every action has a summary, category badge metadata, and a fresh copy each time', () => {
  GROUPS.forEach((group) => {
    assert(GROUP_META[group]?.icon, `Group ${group} has an icon`);
  });
  Object.entries(ACTIONS).forEach(([type, def]) => {
    const action = def.make();
    assert.equal(action.type, type);
    assert.notEqual(def.make(), action);
    assert.equal(typeof describeAction(action, 'macos'), 'string');
  });
  assert.equal(actionAvailable('appleScript', 'windows'), false);
  assert.equal(actionAvailable('appVolume', 'windows'), true);
  assert.equal(describeAction({ type: 'volume', mode: 'change', value: -5 }), 'Volume -5%');
});

test('detectDial identifies encoder dial presets', () => {
  const binding = { kind: 'encoder', triggers: [] };
  assert.equal(detectDial(binding), null);
  makeDial(binding, 'volume');
  assert.equal(detectDial(binding)?.kind, 'volume');
  makeDial(binding, 'zoom');
  assert.equal(detectDial(binding)?.kind, 'zoom');
});

test('a dial without a push drops the last preset push, but not one made by hand', () => {
  const binding = { kind: 'encoder', triggers: [] };
  makeDial(binding, 'volume');
  makeDial(binding, 'scroll');
  assert.deepEqual(binding.triggers.map((t) => t.on), ['turnCw', 'turnCcw']);
  makeDial(binding, 'volume');
  binding.triggers[2].actions = [{ type: 'media', key: 'next' }];
  makeDial(binding, 'scroll');
  assert.deepEqual(binding.triggers.map((t) => t.on), ['turnCw', 'turnCcw', 'press']);
});

test('an edit drops empty triggers, merges twins, and the press waits only while a hold, double tap or push turn can follow', () => {
  const t = (on, actions = [{ type: 'stopAll' }], extra = {}) => ({ on, actions, overlap: 'queue', repeat: null, with: null, ...extra });
  const binding = { kind: 'key', triggers: [t('press'), t('hold')] };
  tidyTriggers(binding);
  assert.deepEqual(binding.triggers.map((x) => x.on), ['tap', 'hold']);
  binding.triggers[1].actions = [];
  tidyTriggers(binding);
  assert.deepEqual(binding.triggers.map((x) => x.on), ['press']);
  binding.triggers.push(t('press', [], { repeat: { delayMs: 400, intervalMs: 80 } }), t('press', [], { with: { addr: 1, control: 2 } }));
  tidyTriggers(binding);
  assert.equal(binding.triggers.length, 1, 'two presses become one, an empty combo goes');
  assert.ok(binding.triggers[0].repeat, 'the press keeps its repeat');
  binding.triggers.push(t('hold'));
  tidyTriggers(binding);
  assert.deepEqual(binding.triggers.map((x) => [x.on, x.repeat]), [['tap', null], ['hold', null]], 'a press that waits for a hold cannot repeat while held');
  const encoder = { kind: 'encoder', triggers: [t('press'), t('pushTurnCw'), t('tap', [{ type: 'media', key: 'mute' }])] };
  tidyTriggers(encoder);
  assert.deepEqual(encoder.triggers.map((x) => x.on), ['tap', 'pushTurnCw'], 'a push that can turn waits, and a press and a tap are one');
  assert.equal(encoder.triggers[0].actions.length, 2);
});

test('binding summaries prefer the name, then the first action', () => {
  const binding = { kind: 'key', name: '', triggers: [{ on: 'press', actions: [{ type: 'media', key: 'playPause' }] }, { on: 'hold', actions: [{ type: 'stopAll' }] }] };
  assert.equal(describeBinding(binding), 'Play/Pause +1');
  assert.equal(describeBinding({ ...binding, name: 'Music' }), 'Music');
  assert.equal(describeBinding({ kind: 'fader', value: { type: 'volume' } }), 'System volume');
});

test('a picked app fills the field for the system it was picked on', () => {
  assert.deepEqual(appRef({ id: 'com.figma.Desktop', name: 'Figma', path: '/Applications/Figma.app' }, 'macos'),
    { name: 'Figma', mac: 'com.figma.Desktop', win: '', path: '/Applications/Figma.app' });
  assert.deepEqual(appRef({ id: 'Figma.exe', name: 'Figma', path: 'C:\\Figma.exe' }, 'windows').win, 'Figma.exe');
});

test('templates fill free keys in order and name the app on both systems', () => {
  const template = templateForApp({ mac: 'com.microsoft.VSCode', win: '' }, 'macos');
  assert.equal(template.app.win, 'Code.exe');
  const keys = [0, 1, 2].map((control) => ({ addr: 1, control }));
  const bindings = templateBindings(template, keys, [{ addr: 1, control: 1, layer: '' }]);
  assert.deepEqual(bindings.map((b) => b.control), [0, 2]);
  assert.equal(bindings[0].name, 'Command palette');
});
