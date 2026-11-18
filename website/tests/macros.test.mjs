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

test('an edit drops empty triggers, merges twins, and the press waits only while a hold or double tap can follow', () => {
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
  assert.deepEqual(encoder.triggers.map((x) => x.on), ['press', 'pushTurnCw'], 'a press and a tap are one; a push turn leaves it a press');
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

test('a pack goes into its app profile, keeps or replaces the user\'s macros, updates and comes out again', async () => {
  const { installPack, uninstallPack, packConflicts, packBindingCount, layoutIssues, newerVersion, targetProfile } = await import('../src/device/macros/packs.js');
  const key = (control, key, extra = {}) => ({ addr: 3, control, kind: 'key', layer: '', triggers: [{ on: 'press', actions: [{ type: 'keys', modifiers: [], key }] }], ...extra });
  const pack = {
    id: 'figma', name: 'Figma', version: '1.0.0', macropad: 3,
    apps: [{ name: 'Figma', mac: 'com.figma.Desktop', win: 'Figma.exe' }], layers: [],
    bindings: [key(0, 'f'), key(1, 'r'), { addr: 3, control: 12, kind: 'pot', layer: '', triggers: [], value: { type: 'volume' } }],
  };
  const config = { profiles: [{ id: 'default', name: 'Default', apps: [], bindings: [{ ...key(1, 'x') }] }], layers: [] };
  let ids = 0;
  const newId = () => `p${++ids}`;

  // No Figma profile yet: one is made, and nothing there to clash with
  assert.equal(targetProfile(config, pack), null);
  assert.deepEqual(installPack(config, pack, { newId }), { profile: 'p1', added: 3, kept: 0 });
  const figma = config.profiles.find((p) => p.id === 'p1');
  assert.deepEqual(figma.apps.map((a) => a.mac), ['com.figma.Desktop']);
  assert.ok(figma.bindings.every((b) => b.pack === 'figma' && b.addr === 3));
  assert.deepEqual(config.packs, [{ id: 'figma', version: '1.0.0', profile: 'p1', createdProfile: true }]);

  // A general pack goes in All apps, where the user already has key 1
  const general = { ...pack, id: 'basics', apps: [], bindings: [key(0, 'c'), key(1, 'v')] };
  assert.deepEqual(packConflicts(config, general).map((b) => b.control), [1]);
  assert.deepEqual(installPack(config, general, { newId }), { profile: 'default', added: 1, kept: 1 });
  assert.equal(config.profiles[0].bindings.find((b) => b.control === 1).triggers[0].actions[0].key, 'x', "kept the user's");
  installPack(config, general, { newId, replace: true });
  assert.equal(config.profiles[0].bindings.find((b) => b.control === 1).triggers[0].actions[0].key, 'v', 'replaced it');

  // An update replaces its own macros, never the user's changes elsewhere
  figma.bindings[0].triggers[0].actions[0].key = 'g';
  delete figma.bindings[0].pack;
  const update = { ...pack, version: '1.1.0', bindings: [key(1, 'r'), key(2, 't')] };
  assert.deepEqual(packConflicts(config, update).map((b) => b.control), []);
  installPack(config, update, { newId });
  assert.deepEqual(figma.bindings.map((b) => [b.control, b.pack || 'mine']), [[0, 'mine'], [1, 'figma'], [2, 'figma']]);
  assert.equal(config.packs.find((p) => p.id === 'figma').version, '1.1.0');

  // Removing it keeps the edited one, so the profile it made stays
  uninstallPack(config, 'figma');
  assert.equal(packBindingCount(config, 'figma'), 0);
  assert.deepEqual(figma.bindings.map((b) => b.control), [0]);
  assert.ok(config.profiles.includes(figma));
  // Into a profile it found, it leaves the profile; one it made goes once empty
  installPack(config, pack, { newId });
  assert.equal(config.packs.find((p) => p.id === 'figma').createdProfile, false);
  const fresh = { profiles: [{ id: 'default', name: 'Default', apps: [], bindings: [] }] };
  installPack(fresh, pack, { newId });
  uninstallPack(fresh, 'figma');
  assert.deepEqual(fresh.profiles.map((p) => p.id), ['default']);

  assert.deepEqual(layoutIssues(pack, [{ id: 0, type: 'key' }, { id: 1, type: 'key' }, { id: 12, type: 'encoder' }]), ['Control 12 on Macropad 3 is an encoder, not a pot']);
  assert.ok(newerVersion('1.10.0', '1.9.2') && !newerVersion('1.0.0', '1.0.0') && !newerVersion('1.0', '1.0.1'));
});

// Rust checks the JSON (cargo test bundled_packs_are_valid); this checks each
// binding is on a control that Macropad has, of the same kind
test('every bundled marketplace pack fits its Macropad', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { layoutIssues } = await import('../src/device/macros/packs.js');
  const { PRESETS, presetControls } = await import('../src/device/preset-layouts.js');
  const dir = new URL('../src-tauri/resources/packs/', import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const pack = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    // Macropads 1–6 are presets 1–6 (manifest.json firmwarePreset)
    const preset = PRESETS.find((p) => p.number === pack.macropad);
    assert.ok(preset, `${file}: Macropad ${pack.macropad} has no known layout yet`);
    assert.deepEqual(layoutIssues(pack, presetControls(preset)), [], file);
  }
});

test('the bundled packs are what scripts/packs builds (npm run packs)', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { PACKS_DIR, buildPacks } = await import('../scripts/packs/build.mjs');
  const built = buildPacks();
  const files = readdirSync(PACKS_DIR).filter((name) => name.endsWith('.json')).sort();
  assert.deepEqual(files, built.map((f) => f.file).sort());
  for (const { file, text } of built) assert.equal(readFileSync(new URL(file, PACKS_DIR), 'utf8'), text, `${file} is out of date`);
});

// A pack is there to show what a Macropad can do that a row of shortcuts
// can't: holds, double taps, combos, sequences, levels, zones, MIDI
test('every bundled pack is shaped as the editor keeps it and does more than send shortcuts', async () => {
  const { buildPacks } = await import('../scripts/packs/build.mjs');
  const plain = (b) => !b.value && b.triggers.length === 1 && b.triggers[0].on === 'press'
    && b.triggers[0].actions.length === 1 && b.triggers[0].actions[0].type === 'keys';
  for (const { file, text } of buildPacks()) {
    const pack = JSON.parse(text);
    for (const binding of pack.bindings) {
      const tidy = JSON.parse(JSON.stringify(binding));
      tidyTriggers(tidy);
      assert.deepEqual(tidy, binding, `${file} ${binding.control} is already tidy`);
      for (const t of binding.triggers.filter((t) => t.with)) {
        assert.equal(t.with.addr, pack.macropad, `${file} ${binding.control}: a combo on its own Macropad`);
        assert.ok(pack.bindings.some((b) => b.control === t.with.control), `${file} ${binding.control}: its combo's other control is in the pack`);
      }
    }
    const more = pack.bindings.filter((b) => !plain(b)).length;
    assert.ok(more * 3 >= pack.bindings.length, `${file}: only ${more} of ${pack.bindings.length} controls do more than one shortcut`);
  }
});

test('the demo macros fit Macropads 1–5 on both systems, as the editor would keep them', async () => {
  const { layoutIssues } = await import('../src/device/macros/packs.js');
  const { PRESETS, presetControls } = await import('../src/device/preset-layouts.js');
  const { DEMO_MACROPADS, demoPacks } = await import('../src/device/macros/demo.js');
  for (const platform of ['macos', 'windows']) {
    const packs = demoPacks(platform);
    assert.deepEqual(packs.map((p) => p.macropad), DEMO_MACROPADS);
    for (const pack of packs) {
      const controls = presetControls(PRESETS.find((p) => p.number === pack.macropad));
      assert.deepEqual(layoutIssues(pack, controls), [], pack.id);
      assert.equal(pack.bindings.length, controls.length, `${pack.id}: every control has a macro`);
      assert.equal(new Set(pack.bindings.map((b) => b.control)).size, controls.length, `${pack.id}: one macro per control`);
      for (const binding of pack.bindings) {
        assert.ok(binding.name, `${pack.id} ${binding.control} has a name`);
        // Shaped as Rust saves it, as the editor expects (pots have no triggers, but the list)
        for (const field of ['layer', 'triggers', 'holdMs', 'doubleTapMs', 'acceleration', 'value', 'invert', 'takeover']) {
          assert.ok(field in binding, `${pack.id} ${binding.control} has ${field}`);
        }
        assert.ok(Array.isArray(binding.triggers));
        assert.ok(!binding.triggers?.some((t) => t.actions.some((a) => a.type === 'launchApp' || a.app?.name)), 'no app-specific macros');
        const tidy = JSON.parse(JSON.stringify(binding));
        tidyTriggers(tidy);
        assert.deepEqual(tidy, binding, `${pack.id} ${binding.control} is already tidy`);
      }
    }
  }
});

test('the demo toggle puts the macros in and takes them out, leaving the user\'s', async () => {
  const { setDemoMacros, syncDemoMacros, demoPacks, demoPackId } = await import('../src/device/macros/demo.js');
  let ids = 0;
  const opts = { platform: 'macos', newId: () => `p${++ids}` };
  const mine = { addr: 1, control: 0, kind: 'key', layer: '', name: 'Mine', triggers: [] };
  const config = { settings: {}, profiles: [{ id: 'default', name: 'Default', apps: [], bindings: [mine] }], layers: [] };
  const total = demoPacks('macos').reduce((sum, p) => sum + p.bindings.length, 0);
  const all = () => config.profiles[0].bindings;

  // On by default: the first load puts them in, around the user's key
  assert.equal(syncDemoMacros(config, opts), true);
  assert.equal(all().length, total);
  assert.equal(all().find((b) => b.addr === 1 && b.control === 0), mine);
  assert.equal(syncDemoMacros(config, opts), false, 'only once');

  // A demo macro the user edits is theirs
  const edited = all().find((b) => b.addr === 2 && b.control === 12);
  delete edited.pack;
  setDemoMacros(config, false, opts);
  assert.equal(config.settings.demoMacros, false);
  assert.deepEqual(all(), [mine, edited]);
  assert.ok(!config.packs.some((p) => p.id.startsWith('demo-')));
  assert.equal(syncDemoMacros(config, opts), false, 'stays off');

  setDemoMacros(config, true, opts);
  assert.equal(all().length, total);
  assert.ok(config.packs.some((p) => p.id === demoPackId(5)));
});
