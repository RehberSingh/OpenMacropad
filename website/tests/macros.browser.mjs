// The desktop Macros editor, with the Rust commands faked in the page: picking
// a control on the model, recording a shortcut, triggers, app profiles,
// fader targets, saving, undo, and the ring a control shows when it fires.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

process.env.TAURI_ENV_PLATFORM ||= 'test';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false, open: false, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const errors = [];
const capture = process.env.UI_CAPTURE_DIR;
if (capture) await (await import('node:fs/promises')).mkdir(capture, { recursive: true });
const shot = async (page, name) => capture && page.screenshot({ path: `${capture}/${name}.png` });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    const callbacks = new Map();
    let nextId = 1;
    const fake = {
      config: { version: 1, enabled: true, profiles: [{ id: 'default', name: 'Default', apps: [], titleContains: '', enabled: true, bindings: [] }], layers: [], settings: { closeToTray: true, midiPassthrough: false, midiOutPort: '', demoMacros: false } },
      saves: [],
      tests: [],
      notices: null,
      deviceEvents: null,
    };
    // Marketplace packs as Rust lists them: bindings carry the Macropad as addr
    const keyBinding = (addr, control, name, key) => ({
      addr, control, layer: '', kind: 'key', name, holdMs: 400, doubleTapMs: 250, acceleration: false, value: null, invert: false, takeover: 'pickup',
      triggers: [{ on: 'press', actions: [{ type: 'keys', modifiers: ['primary'], key }], overlap: 'queue', repeat: null, with: null }],
    });
    const pack = (fields, bindings) => ({
      format: 1, author: 'OpenMacropad', summary: '', description: '', category: '', tags: [], apps: [], layers: [], platforms: [], theme: '', status: '', setup: [], links: [], ...fields, bindings,
    });
    const abletonApp = [{ name: 'Ableton Live', mac: 'com.ableton.live', win: 'Ableton Live 12 Suite.exe', path: '' }];
    fake.packs = [
      { origin: 'bundled', file: 'ableton-m2.json', error: null, pack: pack({
        id: 'ableton-live-arrangement-m2', name: 'Ableton Live arrangement', theme: 'Arrangement', version: '1.0.0', category: 'audio', macropad: 2,
        status: 'draft', summary: 'Transport, clips and the mixer on twelve keys.',
        description: 'Play, stop and record on the top row.\n\nThe encoders scrub, zoom and set the tempo.',
        setup: ['Turn off Computer MIDI Keyboard (M)'], links: ['https://www.ableton.com/en/manual/live-keyboard-shortcuts/'], apps: abletonApp,
      }, [keyBinding(2, 0, 'Play', 'p'), keyBinding(2, 1, 'Stop', 's'), {
        ...keyBinding(2, 12, 'Tempo', 't'), kind: 'encoder',
        triggers: [{ on: 'turnCw', actions: [{ type: 'keys', modifiers: [], key: '=' }], overlap: 'queue', repeat: null, with: null }],
      }]) },
      { origin: 'bundled', file: 'ableton-m4.json', error: null, pack: pack({
        id: 'ableton-live-arrangement-m4', name: 'Ableton Live arrangement', theme: 'Arrangement', version: '1.0.0', category: 'audio', macropad: 4,
        summary: 'Transport, clips and the mixer on twelve keys.', apps: abletonApp,
      }, [keyBinding(4, 0, 'Play', 'p')]) },
      { origin: 'bundled', file: 'basics.json', error: null, pack: pack({
        id: 'everyday-basics', name: 'Everyday basics', theme: 'Everyday', version: '1.0.0', category: 'general', macropad: 1,
        summary: 'Copy, paste, undo and the rest on any app.',
      }, [keyBinding(1, 0, 'Copy', 'c'), keyBinding(1, 1, 'Paste', 'v')]) },
      { origin: 'bundled', file: 'broken.json', pack: null, error: 'Not a pack: missing field `macropad`' },
    ];
    window.__fakeMacros = fake;
    window.__TAURI_INTERNALS__ = {
      transformCallback(callback) {
        const id = nextId++;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback(id) { callbacks.delete(id); },
      async invoke(cmd, args) {
        switch (cmd) {
          case 'firmware_images': return null;
          case 'device_watch': {
            let index = 0;
            fake.deviceEvents = (message) => callbacks.get(args.channel.id)?.({ index: index++, message });
            return null;
          }
          case 'macros_load': return JSON.parse(JSON.stringify(fake.config));
          case 'macros_save': fake.config = JSON.parse(JSON.stringify(args.config)); fake.saves.push(fake.config); return null;
          case 'macros_watch': {
            let index = 0;
            fake.notices = (message) => callbacks.get(args.channel.id)?.({ index: index++, message });
            return null;
          }
          case 'macros_status': return {
            platform: 'macos', trusted: false, enabled: fake.config.enabled, layers: [], locked: null, midiPorts: [], autostart: false,
            frontmost: { id: 'com.microsoft.VSCode', name: 'Visual Studio Code', path: '/Applications/Visual Studio Code.app', title: 'main.js', blocksInput: false },
          };
          case 'macros_apps': return [
            { id: 'com.microsoft.VSCode', name: 'Visual Studio Code', path: '/Applications/Visual Studio Code.app', title: '', blocksInput: false, icon: null, running: true },
            { id: 'com.figma.Desktop', name: 'Figma', path: '/Applications/Figma.app', title: '', blocksInput: false, icon: null, running: false },
          ];
          case 'macros_icon': return null;
          case 'macros_test': fake.tests.push(args); return null;
          case 'macros_mixer': return {
            output: { volume: 0.5, muted: false }, input: { volume: 0.8, muted: false }, brightness: 0.7,
            apps: [{ id: 'com.spotify.client', name: 'Spotify', path: '/Applications/Spotify.app', pids: [42], playing: true, volume: 1, muted: false, peak: 0.3, error: null }],
            devices: [{ name: 'MacBook Air Speakers', input: false, default: true }, { name: 'MacBook Air Microphone', input: true, default: true }],
          };
          case 'macros_mixer_set': (fake.mixer ||= []).push(args); return null;
          case 'macros_shortcuts': return ['Focus on', 'Lights off'];
          // Listed without their bindings (just how many); read in full when opened
          case 'macros_packs': return fake.packs.map((l) => ({ ...l, pack: l.pack && { ...l.pack, bindings: l.pack.bindings.length } }));
          case 'macros_pack': {
            const found = fake.packs.find((l) => l.origin === args.origin && l.file === args.file);
            if (!found?.pack) throw new Error(`${args.file}: not found`);
            return JSON.parse(JSON.stringify(found.pack));
          }
          case 'macros_pack_import': {
            const imported = JSON.parse(args.text);
            imported.bindings = imported.bindings.map((b) => ({ ...b, addr: imported.macropad, layer: '' }));
            fake.packs.unshift({ origin: 'imported', file: `${imported.id}.json`, error: null, pack: imported });
            return imported;
          }
          case 'macros_pack_forget': fake.packs = fake.packs.filter((l) => l.pack?.id !== args.id); return null;
          case 'macros_set_enabled': fake.config.enabled = args.enabled; fake.notices?.({ kind: 'state', enabled: args.enabled, layers: [], locked: null }); return null;
          default: return null;
        }
      },
    };
  });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#loading.hidden'), null, { timeout: 90000 });
  await page.waitForFunction(async () => {
    const { MODELS } = await import('/src/models/manifest.js');
    const { loadedModels } = await import('/src/models/carousel.js');
    return MODELS.every((model) => loadedModels.has(model.id));
  }, null, { timeout: 90000 });
  const saved = () => page.evaluate(() => window.__fakeMacros.config);

  assert(await page.locator('#macro-toggle').isVisible(), 'Macros button in the top-left controls');
  await page.locator('#macro-toggle').click();
  await page.locator('.macro-panel.open').waitFor();
  assert.match(await page.locator('.macro-banners').textContent(), /Let OpenMacropad press keys/);
  assert.match(await page.locator('.macro-app-tab.suggest').textContent(), /Visual Studio Code/);
  await shot(page, 'macros-open');
  console.log('PASS the panel opens with the permission banner and the last app');

  // Click the first key on the model on screen
  const point = await page.evaluate(async () => {
    const { camera, renderer } = await import('/src/core/scene.js');
    const { visibleRecords, controlsForRecord } = await import('/src/device/macros/controls.js');
    const record = visibleRecords()[0];
    const key = controlsForRecord(record).find((c) => c.kind === 'key' && c.control === 0);
    const v = key.node.getWorldPosition(key.node.position.clone()).project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height, addr: key.addr };
  });
  await page.mouse.click(point.x, point.y);
  await page.locator('.macro-binding').waitFor();
  assert.match(await page.locator('.macro-binding-title h3').textContent(), /Key 1/);
  console.log('PASS clicking a key on the model opens its editor');

  // The Shortcut tile adds a shortcut that is already listening for keys
  await page.locator('.macro-tile', { hasText: 'Shortcut' }).click();
  await page.locator('.macro-chord-field.recording').waitFor();
  await page.keyboard.press('Meta+Shift+KeyZ');
  await page.waitForFunction(() => document.querySelector('.macro-action .macro-action-name')?.textContent === '⇧⌘Z');
  await page.waitForFunction(() => window.__fakeMacros.saves.length > 0);
  let config = await saved();
  const binding = config.profiles[0].bindings[0];
  assert.deepEqual(binding.triggers[0].actions[0], { type: 'keys', modifiers: ['shift', 'primary'], key: 'z' });
  assert.equal(binding.addr, point.addr);
  await shot(page, 'macros-shortcut');
  console.log('PASS Shortcut tile, then the keys: saved as primary + shift + z');

  // Test waits so the keys land in the app the user switches to
  await page.locator('.macro-test-btn').first().click();
  const tests = await page.evaluate(() => window.__fakeMacros.tests);
  assert.equal(tests.at(-1).actions[0].key, 'z');
  assert.equal(tests.at(-1).delayMs, 3000);
  console.log('PASS Test sends the actions after a moment to switch apps');

  // Every trigger is a tab; an empty one saves nothing until it gets a step
  assert.deepEqual(await page.locator('.macro-trigger-tab').evaluateAll((tabs) => tabs.map((t) => t.dataset.trigger)),
    ['press', 'hold', 'doubleTap', 'release', 'combo']);
  await page.locator('.macro-trigger-tab[data-trigger="hold"]').click();
  assert.equal(await page.locator('.macro-trigger-tab.selected').getAttribute('data-trigger'), 'hold');
  await page.locator('[data-focus-key="holdMs"]').waitFor();
  await shot(page, 'macros-hold');
  config = await saved();
  assert.deepEqual(config.profiles[0].bindings[0].triggers.map((t) => t.on), ['press']);
  console.log('PASS every trigger shows as a tab, an empty one with its tiles and settings');

  // A step on the hold turns the press into a tap; the library asks how and how much
  await page.locator('.macro-tile', { hasText: 'Volume' }).click();
  await page.locator('.macro-library-item', { hasText: 'Change by' }).click();
  await page.locator('.macro-library-page-head', { hasText: 'Change it by' }).waitFor();
  await shot(page, 'macros-library-form');
  await page.locator('.macro-library-next', { hasText: 'Add step' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  assert.deepEqual(config.profiles[0].bindings[0].triggers.map((t) => t.on), ['tap', 'hold']);
  assert.deepEqual(await page.locator('.macro-trigger-tab:not(.empty)').evaluateAll((tabs) => tabs.map((t) => t.dataset.trigger)), ['press', 'hold']);
  console.log('PASS a step on Hold makes the short press a tap');

  // The press tab says why it waits, and that it can't repeat while held
  await page.locator('.macro-trigger-tab[data-trigger="press"]').click();
  assert.match(await page.locator('.macro-card-body > .macro-card-hint').textContent(), /runs when let go, as it could still be a hold/);
  assert.match(await page.locator('.macro-clash-note').textContent(), /No repeat while held/);
  assert.equal(await page.locator('.macro-card-body .macro-check', { hasText: 'Repeat while held' }).count(), 0);
  await shot(page, 'macros-clash-press');
  await page.locator('.macro-trigger-tab[data-trigger="release"]').click();
  assert.match(await page.locator('.macro-card-body > .macro-card-hint').textContent(), /once, after the tap or hold/);
  await shot(page, 'macros-clash-release');
  await page.locator('.macro-trigger-tab[data-trigger="hold"]').click();
  console.log('PASS the press and release tabs say how the hold changes them');

  // An action is one line; clicking it changes it in the library, its answers marked
  assert.equal(await page.locator('.macro-action .macro-fields').count(), 0, 'no fields in the list');
  await page.locator('.macro-action[data-action-type="volume"] .macro-action-summary').click();
  await page.locator('.macro-library-item.selected', { hasText: 'Change by' }).waitFor();
  await page.waitForTimeout(250);
  await shot(page, 'macros-library-edit');
  await page.locator('.macro-library-item', { hasText: 'Change by' }).click();
  await page.locator('.macro-library-form input:not([type="checkbox"])').first().click();
  await page.keyboard.press('Meta+a');
  await page.keyboard.type('-12');
  await page.locator('.macro-library-next', { hasText: 'Save' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  assert.equal(config.profiles[0].bindings[0].triggers[1].actions[0].value, -12);
  assert.equal(await page.locator('.macro-action[data-action-type="volume"] .macro-action-name').textContent(), 'Volume -12%');
  console.log('PASS clicking an action changes it in the library, "-12" typed as is');

  // The button that started recording typing stops it
  await page.locator('.macro-list-tools .macro-add').click();
  await page.locator('.macro-add-item', { hasText: 'Record typing' }).click();
  await page.keyboard.type('hi');
  await page.locator('.macro-list-tools .macro-add').click();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.recording, .macro-library').count(), 0);
  config = await saved();
  assert.deepEqual(config.profiles[0].bindings[0].triggers[1].actions.at(-1), { type: 'text', text: 'hi', paste: false });
  console.log('PASS recording typing stops from its button');

  // The library lists one category at a time; search looks across all of them
  await page.locator('.macro-list-tools .macro-add').click();
  await page.locator('.macro-library-cat', { hasText: 'Media & audio' }).click();
  assert.equal(await page.locator('.macro-library-cat.selected').textContent(), 'Media & audio');
  assert.equal(await page.locator('.macro-library-list .macro-add-group').count(), 1);
  await page.waitForTimeout(300);
  await shot(page, 'macros-library');
  await page.locator('.macro-library input[type="search"]').fill('volume');
  assert(await page.locator('.macro-library-list .macro-add-group').count() >= 1);
  assert.equal(await page.locator('.macro-library-cat.selected').count(), 0);
  await page.locator('.macro-library .macro-picker-head .macro-icon-btn').click();
  assert.equal(await page.locator('.macro-library').count(), 0);
  await page.locator('.macro-list-tools .macro-add').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.macro-library').count(), 0);
  assert.equal(await page.locator('.macro-panel.open .macro-binding').count(), 1);
  console.log('PASS the action library browses by category, searches everything, and Escape closes only it');
  await page.locator('.macro-panel').click({ position: { x: 300, y: 30 } });
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(400);

  // Undo takes the hold away, and the tap is a press again
  await page.locator('.macro-panel').click({ position: { x: 300, y: 30 } });
  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(400);
  config = await saved();
  assert.deepEqual(config.profiles[0].bindings[0].triggers.map((t) => t.on), ['press']);
  console.log('PASS undo');

  // An app profile inherits the default macro until it overrides it
  await page.locator('.macro-app-tab.add').click();
  await page.locator('.macro-picker-item', { hasText: 'Figma' }).click();
  await page.locator('.macro-inherited').waitFor();
  await shot(page, 'macros-inherited');
  await page.locator('.macro-inherited .macro-btn.primary').click();
  await page.locator('.macro-card').first().waitFor();
  await page.waitForTimeout(400);
  config = await saved();
  const figma = config.profiles.find((p) => p.name === 'Figma');
  assert.equal(figma.apps[0].mac, 'com.figma.Desktop');
  assert.equal(figma.apps[0].win, 'Figma.exe', 'the starter template names the Windows app too');
  assert.equal(figma.bindings.length, 1);
  console.log('PASS an app profile inherits, then overrides one control');

  // Starter shortcuts for the app fill the module's other keys
  await page.locator('.macro-app-tab.selected').click();
  await page.locator('.macro-template .macro-btn.primary').click();
  await page.waitForTimeout(400);
  config = await saved();
  assert(config.profiles.find((p) => p.name === 'Figma').bindings.length > 5);
  await shot(page, 'macros-template');
  console.log('PASS starter shortcuts fill the free keys');

  // A fader on Macropad 4 drives the system volume, then zones
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 8, kind: 'fader' });
  });
  await page.locator('[data-focus-key="valueTarget:volume"]').waitFor();
  assert.equal(await page.locator('.macro-preset[aria-pressed="true"]').count(), 0, 'an unset fader drives nothing');
  assert.equal(await page.locator('[data-focus-key^="valueTarget:"]').count(), 6, 'six targets, two rows of three');
  // Each target asks its questions in the library's sheet
  await page.locator('[data-focus-key="valueTarget:volume"]').click();
  await page.locator('.macro-library h3', { hasText: 'Fader: Volume' }).waitFor();
  await page.locator('.macro-library-page-head', { hasText: 'Which way turns it up?' }).waitFor();
  await page.waitForTimeout(300);
  await shot(page, 'macros-fader-setup');
  await page.locator('.macro-library-item', { hasText: 'Sliding up turns it up' }).click();
  // Then what it does when the volume was changed elsewhere: picks up by default
  await page.locator('.macro-library-page-head', { hasText: 'When the level was changed elsewhere' }).waitFor();
  assert.equal(await page.locator('.macro-library-item.selected').textContent().then((t) => /reaches the level/.test(t)), true);
  await page.waitForTimeout(250);
  await shot(page, 'macros-fader-takeover');
  await page.locator('.macro-library-item', { hasText: 'Catch up as it moves' }).click();
  await page.locator('.macro-travel').waitFor();
  await page.waitForTimeout(400);
  config = await saved();
  const faderSet = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 8);
  assert.deepEqual([faderSet.value, faderSet.takeover], [{ type: 'volume' }, 'scale']);
  assert.match(await page.locator('.macro-value-summary .macro-card-hint').textContent(), /Catches up/);
  await page.locator('[data-focus-key="valueTarget:zones"]').click();
  await page.locator('.macro-library-item', { hasText: '3 zones' }).click();
  assert.equal(await page.locator('.macro-zone-seg').count(), 3);
  await page.locator('.macro-zone-seg', { hasText: '2' }).click();
  await page.locator('.macro-tile', { hasText: 'Media key' }).click();
  await page.locator('.macro-library-item', { hasText: 'Next track' }).click();
  await page.locator('[data-focus-key="valueTarget:zones"]').click();
  await page.locator('.macro-card-tools .macro-btn', { hasText: 'Space evenly' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  const zones = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 8).value.zones;
  assert.equal(zones[1].actions[0].type, 'media', 'picking Zones again or spacing them keeps their steps');
  await shot(page, 'macros-fader');
  console.log('PASS a fader offers volume and zones');

  // The same fader on the app in front's volume, then on brightness
  await page.locator('[data-focus-key="valueTarget:appVolume"]').click();
  await page.locator('.macro-library-item', { hasText: 'The app in front' }).click();
  await page.locator('.macro-library-item', { hasText: 'Sliding up turns it up' }).click();
  await page.locator('.macro-library-item', { hasText: 'Catch up as it moves' }).click();
  await page.locator('.macro-card-title strong', { hasText: 'Volume of the app in front' }).waitFor();
  await page.locator('[data-focus-key="valueTarget:brightness"]').click();
  await page.locator('.macro-library-item', { hasText: 'Sliding down makes it brighter' }).click();
  await page.locator('.macro-library-item', { hasText: 'Wait until it reaches the level' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  const faderNow = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 8);
  assert.deepEqual(faderNow.value, { type: 'brightness' });
  assert.equal(faderNow.invert, true, 'sliding down to brighten reverses the fader');
  assert.equal(faderNow.takeover, 'pickup');
  console.log('PASS a fader can drive the app in front or brightness');

  // A key moves the window in front: the layout tiles
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 0, kind: 'key' });
  });
  await page.locator('.macro-tile', { hasText: 'Move window' }).click();
  await page.locator('.macro-library-page-head', { hasText: 'Move it where?' }).waitFor();
  await page.waitForTimeout(250);
  await shot(page, 'macros-library-window');
  await page.locator('.macro-library-item', { hasText: 'Right half' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  const windowKey = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 0);
  assert.deepEqual(windowKey.triggers[0].actions[0], { type: 'window', op: 'rightHalf', frame: null });
  await shot(page, 'macros-window');
  console.log('PASS a key snaps the window with the layout tiles');

  // Open an app, then put its window somewhere; the position is optional
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 3, kind: 'key' });
  });
  await page.locator('.macro-tile.more').click();
  await page.locator('.macro-library input[type="search"]').fill('open app');
  await page.locator('.macro-library-item').filter({ has: page.locator('.macro-add-item-label', { hasText: /^Open app$/ }) }).click();
  await page.locator('.macro-library-item', { hasText: 'Figma' }).click();
  await page.locator('.macro-library-page-head', { hasText: 'Where should Figma window go?' }).waitFor();
  await page.locator('.macro-library-item', { hasText: 'Right two thirds' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  const placed = () => config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 3).triggers[0].actions[0];
  assert.equal(placed().type, 'launchApp');
  assert.equal(placed().app.mac, 'com.figma.Desktop');
  assert.equal(placed().window, 'rightTwoThirds');
  await shot(page, 'macros-open-placed');
  await page.locator('.macro-action[data-action-type="launchApp"] .macro-action-summary').click();
  await page.locator('.macro-library-item.selected', { hasText: 'Figma' }).click();
  await page.locator('.macro-library-item.selected', { hasText: 'Right two thirds' }).waitFor();
  await page.locator('.macro-library-item', { hasText: 'Where it was' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  assert.equal(placed().window, null);
  assert.equal(await page.locator('.macro-window-grid').count(), 0);
  console.log('PASS Open app can put the window in a position, or leave it where it was');

  // Actions that need a choice ask it in the library, then arrive set
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 5, kind: 'key' });
  });
  await page.locator('.macro-tile.more').click();
  await page.locator('.macro-library-cat', { hasText: 'Apps & web' }).click();
  await page.locator('.macro-library-item', { hasText: 'Quit, hide or show an app' }).click();
  await page.locator('.macro-library-item', { hasText: /^Quit$/ }).click();
  await page.locator('.macro-library input[type="search"]').fill('fig');
  await shot(page, 'macros-library-app');
  await page.keyboard.press('Enter');
  await page.locator('.macro-tile.more').waitFor({ state: 'detached' });
  await page.locator('.macro-list-tools .macro-add').click();
  await page.locator('.macro-library input[type="search"]').fill('system');
  await page.locator('.macro-library-item').filter({ has: page.locator('.macro-add-item-label', { hasText: /^System$/ }) }).click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.macro-library-page-head').count(), 0, 'Escape steps back out of a question');
  await page.locator('.macro-library-cat', { hasText: 'System' }).click();
  await page.locator('.macro-library-item').filter({ has: page.locator('.macro-add-item-label', { hasText: /^System$/ }) }).click();
  await page.locator('.macro-library-item', { hasText: 'Lock screen' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  const asked = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 5).triggers[0].actions;
  assert.equal(asked[0].type, 'app');
  assert.equal(asked[0].op, 'quit');
  assert.equal(asked[0].app.mac, 'com.figma.Desktop');
  assert.deepEqual(asked[1], { type: 'system', op: 'lockScreen' });
  console.log('PASS the library asks which app or which system action, then adds it set');

  // An encoder becomes a volume dial in one click
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 12, kind: 'encoder' });
  });
  await page.locator('[data-focus-key="dial:volume"]').click();
  // Which way names both directions in each answer
  await page.locator('.macro-library-page-head', { hasText: 'Which way turns it up?' }).waitFor();
  await page.waitForTimeout(300);
  await shot(page, 'macros-dial-way');
  assert.deepEqual(await page.locator('.macro-library-item .macro-add-hint').allTextContents(), ['Anticlockwise turns it down', 'Clockwise turns it down']);
  await page.locator('.macro-library-item', { hasText: 'Clockwise turns it up' }).first().click();
  await page.locator('.macro-library-page-head', { hasText: 'How much each click?' }).waitFor();
  await page.locator('.macro-library-next', { hasText: 'Next' }).click();
  await page.locator('.macro-library-item', { hasText: 'Mute / unmute' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  const dial = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 12);
  assert.deepEqual(dial.triggers.map((t) => [t.on, t.actions[0].type, t.actions[0].value]), [['turnCw', 'volume', 3], ['turnCcw', 'volume', -3], ['press', 'volume', 0]]);
  console.log('PASS an encoder becomes a volume dial, set up in the library');

  // The Mixer: an app's level moves now, and goes on a fader
  await page.locator('.macro-view-tab', { hasText: 'Mixer' }).click();
  const spotify = page.locator('.macro-mixer-row', { hasText: 'Spotify' });
  await spotify.waitFor();
  await spotify.locator('.macro-mixer-range').fill('40');
  await page.waitForFunction(() => window.__fakeMacros.mixer?.some((m) => m.volume === 0.4 && m.target.app?.mac === 'com.spotify.client'));
  await spotify.locator('.macro-mixer-assign').click();
  await page.locator('.macro-banner.learn').waitFor();
  await shot(page, 'macros-mixer');
  await page.evaluate(async () => {
    const { selectControl } = await import('/src/device/macros/panel.js');
    selectControl({ addr: 4, control: 9, kind: 'fader' });
  });
  await page.locator('.macro-banner', { hasText: 'now sets Spotify' }).waitFor();
  await page.waitForTimeout(400);
  config = await saved();
  const mixed = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 9);
  assert.equal(mixed.value.type, 'appVolume');
  assert.equal(mixed.value.app.mac, 'com.spotify.client');
  await page.locator('.macro-view-tab', { hasText: 'Controls' }).click();
  console.log('PASS the Mixer moves an app now and puts it on a fader');

  // A fired notice rings the control
  await page.locator('.macro-binding-head [aria-label="Done"]').click();
  await page.evaluate(() => window.__fakeMacros.notices({ kind: 'fired', addr: 1, control: 0, on: 'press', name: '', profile: 'Default' }));
  await page.locator('.macro-marker.pulse').waitFor({ state: 'attached' });
  await page.locator('.macro-section summary', { hasText: 'Activity' }).click();
  assert.match(await page.locator('.macro-log').textContent(), /Macropad 1 · Key 1/);
  console.log('PASS a macro that fires rings its control and shows in Activity');

  // Off from the header switch, then back on
  await page.locator('.macro-switch input').uncheck({ force: true });
  await page.locator('.macro-banner', { hasText: 'Macros are off' }).waitFor();
  await page.locator('.macro-switch input').check({ force: true });
  console.log('PASS the header switch turns macros off and on');

  // Encoder dial card shows a unified summary card and can expand custom steps
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 12, kind: 'encoder' });
  });
  await page.locator('[data-focus-key="dial:volume"][aria-pressed="true"]').waitFor();
  // Turn, Push & turn, then the push's own triggers, as one row of tabs
  assert.deepEqual(await page.locator('.macro-trigger-tab').evaluateAll((tabs) => tabs.map((t) => t.dataset.trigger)),
    ['turn', 'pushTurn', 'press', 'hold', 'doubleTap', 'release']);
  assert.equal(await page.locator('.macro-trigger-tab.selected').getAttribute('data-trigger'), 'turn');
  assert.deepEqual(await page.locator('.macro-dial-way').allTextContents(), ['Volume +3%', 'Volume -3%']);
  await shot(page, 'macros-dial-card');
  const dialOf = async () => (await saved()).profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 12);
  const turnsOf = (binding, prefix = 'turn') => binding.triggers.filter((t) => t.on.startsWith(prefix));
  // Change opens the sheet again with how it is set now
  await page.locator('.macro-dial-edit').click();
  await page.locator('.macro-library-item.selected', { hasText: 'Clockwise turns it up' }).waitFor();
  await page.locator('.macro-library-item', { hasText: 'Anticlockwise turns it up' }).click();
  await page.locator('.macro-library-form input:not([type="checkbox"])').first().fill('5');
  await page.locator('.macro-library-next', { hasText: 'Next' }).click();
  await page.locator('.macro-library-item.selected', { hasText: 'Mute / unmute' }).click();
  await page.waitForTimeout(400);
  let dialNow = await dialOf();
  assert.deepEqual(turnsOf(dialNow).map((t) => [t.on, t.actions[0].value]), [['turnCw', -5], ['turnCcw', 5]]);
  console.log('PASS a volume dial is a step size and a reverse');

  // The preset's mute is a step on the Press tab, cleared like any other
  await page.locator('.macro-trigger-tab[data-trigger="press"]').click();
  assert.equal(await page.locator('.macro-action[data-action-type="volume"]').count(), 1);
  // Deleting folds the step away and says so, with Undo
  await page.locator('.macro-action[data-action-type="volume"] .macro-delete').click();
  await page.locator('.macro-undo-toast', { hasText: 'Removed “Volume: toggle mute”' }).waitFor();
  await page.waitForTimeout(150);
  await shot(page, 'macros-undo-toast');
  await page.locator('.macro-undo-toast .macro-undo-btn').click();
  await page.locator('.macro-action[data-action-type="volume"]').waitFor();
  assert.equal(await page.locator('.macro-undo-toast').count() <= 1, true);
  await page.locator('.macro-action[data-action-type="volume"] .macro-delete').click();
  await page.waitForTimeout(700);
  dialNow = await dialOf();
  assert.deepEqual(dialNow.triggers.map((t) => t.on), ['turnCw', 'turnCcw']);
  console.log('PASS the push is its own tab; a deleted step folds away, says so, and Undo brings it back');

  // Custom shows each direction's steps; the preset tile goes back without losing them
  await page.locator('.macro-trigger-tab[data-trigger="turn"]').click();
  // Custom opens the library for each way; closing it keeps what is there
  await page.locator('[data-focus-key="dial:custom"]').click();
  await page.locator('.macro-library h3', { hasText: 'Turning clockwise' }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.macro-library').count(), 0);
  assert.equal(await page.locator('.macro-dir-steps[data-direction="turnCcw"] .macro-action[data-action-type="volume"]').count(), 1);
  await shot(page, 'macros-encoder-custom');
  await page.locator('[data-focus-key="dial:volume"]').click();
  assert.equal(await page.locator('.macro-dial-way').first().textContent(), 'Volume -5%');
  console.log('PASS Custom edits each direction, and the preset comes back as it was');

  // Push & turn takes a dial of its own; Custom picks each way in the library
  await page.locator('.macro-trigger-tab[data-trigger="pushTurn"]').click();
  await page.locator('[data-focus-key="pushDial:custom"]').click();
  await page.locator('.macro-library h3', { hasText: 'Pushed and turning clockwise' }).waitFor();
  await page.locator('.macro-library input[type="search"]').fill('media key');
  await page.locator('.macro-library-item', { hasText: 'Media key' }).click();
  await page.locator('.macro-library-item', { hasText: 'Next track' }).click();
  await page.locator('.macro-library h3', { hasText: 'Pushed and turning anticlockwise' }).waitFor();
  await page.locator('.macro-library input[type="search"]').fill('media key');
  await page.locator('.macro-library-item', { hasText: 'Media key' }).click();
  await page.locator('.macro-library-item', { hasText: 'Previous track' }).click();
  await page.waitForTimeout(400);
  dialNow = await dialOf();
  assert.deepEqual(turnsOf(dialNow, 'pushTurn').map((t) => [t.on, t.actions.map((a) => a.key)]), [['pushTurnCw', ['next']], ['pushTurnCcw', ['previous']]]);
  assert.equal(await page.locator('.macro-dir-steps .macro-action').count(), 2);
  await page.waitForTimeout(300);
  await shot(page, 'macros-encoder-custom-picked');
  await page.locator('[data-focus-key="pushDial:brightness"]').click();
  await page.locator('.macro-library-item', { hasText: 'Clockwise makes it brighter' }).first().click();
  await page.locator('.macro-library-next', { hasText: 'Done' }).click();
  await page.waitForTimeout(400);
  dialNow = await dialOf();
  assert.deepEqual(turnsOf(dialNow, 'pushTurn').map((t) => [t.on, t.actions[0].type, t.actions[0].value]),
    [['pushTurnCw', 'brightness', 6], ['pushTurnCcw', 'brightness', -6]]);
  assert.equal(turnsOf(dialNow)[0].actions[0].type, 'volume', 'the plain turns stay as they were');
  await page.locator('.macro-trigger-tab[data-trigger="turn"]').click();
  console.log('PASS Push & turn has its own dial');

  // Press and Release as a pair (push to talk) still run on the way down and up with Push & turn set
  await page.locator('.macro-trigger-tab[data-trigger="release"]').click();
  await page.locator('.macro-tile', { hasText: 'More' }).click();
  await page.locator('.macro-library input[type="search"]').fill('media key');
  await page.locator('.macro-library-item', { hasText: 'Media key' }).click();
  await page.locator('.macro-library-item', { hasText: 'Stop' }).click();
  await page.waitForTimeout(400);
  assert.match(await page.locator('.macro-card-body > .macro-card-hint').textContent(), /even after it was turned/);
  await page.locator('.macro-trigger-tab[data-trigger="press"]').click();
  assert.match(await page.locator('.macro-card-body > .macro-card-hint').textContent(), /The moment it goes down, even if it is then turned/);
  assert.equal(await page.locator('.macro-clash-note').count(), 0);
  await shot(page, 'macros-push-to-talk');
  dialNow = await dialOf();
  assert.ok(dialNow.triggers.some((t) => t.on === 'release') && !dialNow.triggers.some((t) => t.on === 'tap'), 'nothing turned into a tap');
  await page.locator('.macro-trigger-tab[data-trigger="release"]').click();
  await page.locator('.macro-action .macro-delete').click();
  await page.waitForTimeout(700);
  await page.locator('.macro-trigger-tab[data-trigger="turn"]').click();
  console.log('PASS a press with a release runs at once even with Push & turn');

  // A scroll dial goes up and down, or sideways
  await page.locator('[data-focus-key="dial:scroll"]').click();
  await page.locator('.macro-library-item', { hasText: 'Sideways' }).click();
  await page.locator('.macro-library-item', { hasText: 'Anticlockwise scrolls right' }).click();
  await page.locator('.macro-library-next', { hasText: 'Done' }).click();
  await page.waitForTimeout(400);
  dialNow = await dialOf();
  assert.deepEqual(turnsOf(dialNow).map((t) => [t.actions[0].x, t.actions[0].y]), [[-2, 0], [2, 0]]);
  await shot(page, 'macros-scroll-dial');
  console.log('PASS a scroll dial scrolls vertically or horizontally');

  // Tracks reverses by swapping next and previous, and brings its play/pause push
  await page.locator('[data-focus-key="dial:tracks"]').click();
  await page.locator('.macro-library-item', { hasText: 'Anticlockwise goes to the next track' }).click();
  await page.locator('.macro-library-item', { hasText: 'Play / pause' }).click();
  await page.locator('.macro-dial-way').first().waitFor();
  await page.waitForTimeout(400);
  dialNow = await dialOf();
  assert.deepEqual(turnsOf(dialNow).map((t) => [t.on, t.actions[0].key]), [['turnCw', 'previous'], ['turnCcw', 'next']]);
  assert.deepEqual(dialNow.triggers.filter((t) => t.on === 'press' || t.on === 'tap').map((t) => [t.on, t.actions.map((a) => a.key)]),
    [['press', ['playPause']]]);
  assert.equal(await page.locator('[data-focus-key="dial:tracks"]').getAttribute('aria-pressed'), 'true', 'reversed tracks are still Tracks');
  await page.locator('[data-focus-key="dial:none"]').click();
  await page.waitForTimeout(400);
  dialNow = await dialOf();
  assert.equal(turnsOf(dialNow).length, 0, 'Nothing clears the turns');
  console.log('PASS every dial preset has its settings, reversed or not, and Nothing clears it');

  // Every kind of control removes its macro from the same header button
  await page.locator('.macro-remove-macro').click();
  await page.locator('.macro-undo-toast', { hasText: 'Removed the macro on' }).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await dialOf(), undefined);
  assert.equal(await page.locator('.macro-remove-macro').count(), 0);
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 8, kind: 'fader' });
  });
  await page.locator('.macro-remove-macro').click();
  await page.waitForTimeout(700);
  config = await saved();
  assert.equal(config.profiles.find((p) => p.name === 'Figma').bindings.some((b) => b.addr === 4 && b.control === 8), false);
  console.log('PASS Remove in the header clears an encoder or a fader');

  // Multi-step Apple Shortcuts flow: Toggle from More…, Wait, then search for Apple Shortcuts
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 2, kind: 'key' });
  });
  await page.locator('.macro-tile.more').click();
  await page.locator('.macro-library input[type="search"]').fill('toggle');
  await page.locator('.macro-add-item', { hasText: 'Toggle' }).first().click();
  await page.locator('.macro-flow-card[data-flow="toggle"]').waitFor();
  // One Add step under every list, the library behind it
  const addStep = page.locator('.macro-actions:not(.compact) > .macro-list-tools .macro-add', { hasText: 'Add step…' });
  await addStep.click();
  await page.locator('.macro-library input[type="search"]').fill('wait');
  await page.locator('.macro-add-item', { hasText: /^Wait/ }).first().click();
  await page.locator('.macro-library-page-head', { hasText: 'Wait how long?' }).waitFor();
  await page.locator('.macro-library-item').first().click();
  await page.waitForTimeout(300);
  await addStep.click();
  await page.locator('.macro-library input[type="search"]').fill('Focus on');
  await page.locator('.macro-add-item', { hasText: 'Run “Focus on”' }).click();
  await page.locator('.macro-library-page-head', { hasText: 'Anything to pass “Focus on”?' }).waitFor();
  await page.locator('.macro-library-next').click();
  await page.waitForTimeout(400);
  config = await saved();
  const flowBinding = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 2);
  assert.deepEqual(flowBinding.triggers[0].actions.map((a) => a.type), ['toggle', 'delay', 'appleShortcut']);
  assert.equal(flowBinding.triggers[0].actions[2].name, 'Focus on');
  await shot(page, 'macros-flow');
  console.log('PASS multi-step flow with Toggle card, Wait step, and direct Apple Shortcut search');

  // Every action can be set up start to finish in the library
  await page.evaluate(async () => {
    const { openMacros } = await import('/src/device/macros/panel.js');
    openMacros({ addr: 4, control: 6, kind: 'key' });
  });
  const types = await page.evaluate(async () => {
    const { ACTIONS, actionAvailable } = await import('/src/device/macros/catalog.js');
    return Object.keys(ACTIONS).filter((type) => actionAvailable(type, 'macos')).map((type) => [type, ACTIONS[type].label]);
  });
  for (const [type, label] of types) {
    const opener = page.locator('.macro-tile.more');
    if (await opener.count()) await opener.click();
    else await page.locator('.macro-binding > .macro-card .macro-actions:not(.compact) > .macro-list-tools .macro-add').click();
    await page.locator('.macro-library input[type="search"]').fill(label);
    await page.locator('.macro-library-item').filter({ has: page.locator('.macro-add-item-label', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`) }) }).first().click();
    for (let guard = 0; guard < 8 && await page.locator('.macro-library').count(); guard++) {
      const next = page.locator('.macro-library-next');
      if (await page.locator('.macro-library-chord').count()) {
        await page.locator('.macro-library-chord.recording').waitFor({ timeout: 3000 }).catch((e) => { console.log('STUCK', type, guard); throw e; });
        await page.keyboard.press('KeyA');
      } else if (await next.count()) {
        await next.click();
      } else {
        await page.locator('.macro-library-list .macro-library-item').first().click();
      }
      await page.waitForTimeout(60);
    }
    assert.equal(await page.locator('.macro-library').count(), 0, `${type} finishes in the library`);
  }
  await page.waitForTimeout(400);
  config = await saved();
  const walked = config.profiles.find((p) => p.name === 'Figma').bindings.find((b) => b.addr === 4 && b.control === 6).triggers[0].actions;
  assert.deepEqual(walked.map((a) => a.type), types.map(([type]) => type));
  assert(walked.every((a) => !Object.keys(a).some((key) => key.startsWith('_'))), 'no library-only keys are saved');
  assert.deepEqual(walked.find((a) => a.type === 'keys'), { type: 'keys', modifiers: [], key: 'a' });
  console.log(`PASS all ${types.length} actions can be set up start to finish in the library`);

  // Debug mode adds Delete every macro, which asks for a second click
  assert.equal(await page.locator('.macro-wipe').count(), 0, 'hidden outside debug mode');
  await page.evaluate(async () => { (await import('/src/ui/debug.js')).setDebugMode(true); });
  await page.locator('.macro-section summary', { hasText: 'Macro settings' }).click();
  await page.locator('.macro-wipe').click();
  await page.waitForTimeout(400);
  config = await saved();
  assert(config.profiles.some((p) => p.bindings.length), 'one click only arms it');
  await page.locator('.macro-wipe', { hasText: 'Click again' }).click();
  await page.waitForTimeout(400);
  config = await saved();
  assert.equal(config.profiles.reduce((n, p) => n + p.bindings.length, 0), 0);
  assert(config.profiles.some((p) => p.name === 'Figma'), 'the apps stay');
  assert.equal(await page.locator('.macro-wipe').isDisabled(), true);
  await page.evaluate(async () => { (await import('/src/ui/debug.js')).setDebugMode(false); });
  await page.locator('.macro-panel').click({ position: { x: 300, y: 30 } });
  console.log('PASS debug mode can delete every macro, after a second click');

  // The module arrows stay under the model, left of the panel, to switch Macropad
  const shownModel = () => page.evaluate(async () => (await import('/src/models/carousel.js')).currentModelId);
  const before = await shownModel();
  assert.equal(await page.locator('#explode-toggle').isVisible(), false);
  const navBox = await page.locator('#bottom-nav').boundingBox();
  const panelBox = await page.locator('.macro-panel').boundingBox();
  assert(navBox.x + navBox.width < panelBox.x, 'the module arrows sit left of the panel');
  await page.locator('#next-model').click();
  await page.waitForFunction(async (id) => (await import('/src/models/carousel.js')).currentModelId !== id, before);
  assert.equal(await page.locator('.macro-panel.open').count(), 1, 'the panel stays open');
  await page.waitForTimeout(300);
  await shot(page, 'macros-switch-module');
  await page.locator('#prev-model').click();
  await page.waitForFunction(async (id) => (await import('/src/models/carousel.js')).currentModelId === id, before);
  console.log('PASS the module arrows switch Macropad with the panel open');

  // The Marketplace: General and each app as tiles, and the files it could not read
  await page.locator('.macro-view-tab', { hasText: 'Marketplace' }).click();
  await page.locator('.macro-pack-group').first().waitFor();
  assert.deepEqual(await page.locator('.macro-pack-group .macro-pack-title strong').allTextContents(), ['General', 'Ableton Live']);
  assert.match(await page.locator('.macro-pack-broken summary').textContent(), /1 pack file could not be read/);
  await page.waitForTimeout(250);
  await shot(page, 'macros-marketplace');
  // Search lists each matching workflow with its Macropads
  await page.locator('.macro-pack-search input').fill('ableton arrangement');
  await page.waitForFunction(() => document.querySelectorAll('.macro-pack-theme').length === 1);
  assert.deepEqual(await page.locator('.macro-pack-theme .macro-pack-pad').allTextContents(), ['M2', 'M4']);
  await page.locator('.macro-pack-search input').fill('');
  await page.locator('.macro-pack-filter .macro-chip', { hasText: 'Any app' }).click();
  assert.deepEqual(await page.locator('.macro-pack-group .macro-pack-title strong').allTextContents(), ['General']);
  await page.locator('.macro-pack-filter .macro-chip', { hasText: /^All$/ }).click();
  console.log('PASS the Marketplace groups packs by app, searches workflows and filters, and names a broken file');

  // An app's workflows: one opens in a pane over the list, read in full, with its setup
  await page.locator('.macro-pack-group[data-group="app:com.ableton.live"]').click();
  await page.locator('.macro-pack-group-page .macro-pack-theme[data-theme="Arrangement"]').waitFor();
  await page.locator('.macro-pack-theme[data-theme="Arrangement"] .macro-pack-theme-open').click();
  await page.locator('.macro-pack-pane .macro-pack-layout').waitFor();
  assert.ok(await page.locator('.macro-pack-group-page').isVisible(), 'the list stays under the pane');
  assert.equal(await page.locator('.macro-pack-cell').count(), 16, 'Macropad 2: a row of encoders and three of keys');
  assert.equal(await page.locator('.macro-pack-cell[data-control="12"] > span:last-child').textContent(), 'Tempo');
  assert.deepEqual(await page.locator('.macro-pack-setup li').allTextContents(), ['Turn off Computer MIDI Keyboard (M)']);
  assert.equal(await page.locator('.macro-pack-pane .macro-pack-chips .macro-chip.warn').textContent(), 'Draft');
  assert.match(await page.locator('.macro-pack-where').textContent(), /Puts 3 macros on Macropad 2 in a new Ableton Live profile/);
  await page.waitForTimeout(300);
  await shot(page, 'macros-pack-page');
  // Picked, the pane closes and the row is ticked
  await page.locator('.macro-pack-pick').click();
  await page.waitForFunction(() => !document.querySelector('.macro-pack-pane'));
  await page.locator('.macro-pack-theme.picked .macro-pack-check.on').waitFor();
  assert.equal(await page.locator('.macro-pack-install-picked').textContent(), 'Install 1 pack');
  // The same workflow on Macropad 4 (one fader row), picked too
  await page.locator('.macro-pack-theme .macro-pack-pad[data-macropad="4"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.macro-pack-pane .macro-pack-cell').length === 13);
  await page.locator('.macro-pack-pick').click();
  await page.waitForFunction(() => !document.querySelector('.macro-pack-pane'));
  assert.deepEqual(await page.locator('.macro-pack-cart-item').allTextContents(), ['Ableton Live · Arrangement · M2', 'Ableton Live · Arrangement · M4']);
  await page.waitForTimeout(250);
  await shot(page, 'macros-pack-picked');
  // Clicking outside a pane closes it
  await page.locator('.macro-pack-theme-open').click();
  await page.locator('.macro-pack-pane').waitFor();
  await page.mouse.click(860, 450);
  await page.waitForFunction(() => !document.querySelector('.macro-pack-pane'));
  await page.locator('.macro-pack-install-picked').click();
  await page.waitForFunction(() => !document.querySelector('.macro-pack-cart'));
  await page.waitForTimeout(400);
  config = await saved();
  const ableton = config.profiles.find((p) => p.name === 'Ableton Live');
  assert.deepEqual(ableton.apps.map((a) => a.mac), ['com.ableton.live']);
  assert.deepEqual(ableton.bindings.map((b) => [b.addr, b.control, b.pack]), [
    [2, 0, 'ableton-live-arrangement-m2'], [2, 1, 'ableton-live-arrangement-m2'], [2, 12, 'ableton-live-arrangement-m2'], [4, 0, 'ableton-live-arrangement-m4'],
  ]);
  assert.deepEqual(config.packs.map((p) => [p.id, p.profile]), [['ableton-live-arrangement-m2', ableton.id], ['ableton-live-arrangement-m4', ableton.id]]);
  assert.match(await page.locator('.macro-undo-toast').textContent(), /Installed 2 packs/);
  await page.locator('.macro-pack-theme .macro-pack-pad.installed[data-macropad="2"]').waitFor();
  console.log('PASS a workflow opens in a pane; picked ones install together into a profile made for the app');

  // A general pack where the user has a macro: keep theirs or replace it
  await page.evaluate(async () => {
    const { mutate } = await import('/src/device/macros/store.js');
    mutate((c) => {
      const all = c.profiles.find((p) => p.id === 'default');
      all.bindings = all.bindings.filter((b) => !(b.addr === 1 && b.control === 1));
      all.bindings.push({ addr: 1, control: 1, layer: '', kind: 'key', name: 'Mine', triggers: [{ on: 'press', actions: [{ type: 'stopAll' }] }] });
    });
  });
  await page.keyboard.press('Escape');
  await page.locator('.macro-pack-group[data-group="general"]').click();
  await page.locator('.macro-pack-pad[data-macropad="1"]').click();
  await page.locator('.macro-pack-conflicts').waitFor();
  await page.locator('.macro-pack-conflicts label', { hasText: 'Keep mine' }).locator('input').check();
  await page.locator('.macro-pack-install-btn').click();
  await page.waitForTimeout(400);
  config = await saved();
  let all = config.profiles.find((p) => p.id === 'default');
  assert.equal(all.bindings.find((b) => b.addr === 1 && b.control === 1).name, 'Mine', 'kept the user\'s macro');
  assert.equal(all.bindings.find((b) => b.addr === 1 && b.control === 0).pack, 'everyday-basics');
  console.log('PASS a general pack goes in All apps and keeps the user\'s macros when asked');

  // Remove takes its macros out, with Undo
  await page.locator('.macro-pack-remove').click();
  await page.waitForTimeout(400);
  config = await saved();
  all = config.profiles.find((p) => p.id === 'default');
  assert.ok(!all.bindings.some((b) => b.pack === 'everyday-basics') && all.bindings.some((b) => b.name === 'Mine'));
  await page.locator('.macro-undo-toast .macro-undo-btn').click();
  await page.waitForTimeout(400);
  config = await saved();
  assert.ok(config.profiles.find((p) => p.id === 'default').bindings.some((b) => b.pack === 'everyday-basics'));
  console.log('PASS removing a pack takes its macros out, and Undo puts them back');

  // A pack file picked on the computer is imported and opens
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('.macro-pack-import').waitFor();
  const importFile = JSON.stringify({ format: 1, id: 'zoom-calls', name: 'Zoom calls', version: '1.0.0', macropad: 1, apps: [], tags: [], layers: [],
    bindings: [{ control: 2, kind: 'key', name: 'Mute', triggers: [{ on: 'press', actions: [{ type: 'keys', modifiers: ['primary', 'shift'], key: 'a' }] }] }] });
  await page.locator('.macro-pack-toolbar input[type="file"]').setInputFiles({ name: 'zoom.json', mimeType: 'application/json', buffer: Buffer.from(importFile) });
  await page.locator('.macro-pack-pane[data-pack="imported/zoom-calls.json"]').waitFor();
  assert.match(await page.locator('.macro-pack-notice').textContent(), /Imported Zoom calls/);
  await page.locator('.macro-pack-forget').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.macro-pack-pane'));
  await page.locator('.macro-view-tab', { hasText: 'Controls' }).click();
  console.log('PASS a pack file can be imported and opens');

  // Ignore encoder clicks: on by default, synced between Settings > Hardware and Macro settings
  const settingsSection = page.locator('.macro-section', { has: page.locator('summary', { hasText: 'Macro settings' }) });
  if (!(await settingsSection.evaluate((el) => el.open))) {
    await settingsSection.locator('summary').click();
  }
  const macroIgnore = page.locator('.macro-settings .macro-check', { hasText: 'Ignore encoder clicks' }).locator('input');
  assert.equal(await macroIgnore.isChecked(), true, 'Ignore encoder clicks is on by default in Macro settings');
  assert.equal(await page.locator('#setting-ignore-encoder-click').isChecked(), true, 'Ignore encoder clicks is on by default in Settings > Hardware');
  // While ignored, an encoder note from the hub does not select it in the editor, but turning it does
  await page.evaluate(async () => {
    const { store, emit } = await import('/src/device/macros/store.js');
    store.selection = null;
    emit('ui');
    window.__fakeMacros.deviceEvents({ kind: 'pico', pico: { mode: 'running', version: '1.0.0' } });
    window.__fakeMacros.deviceEvents({ kind: 'hubInput', input: { addr: 2, controlId: 12, kind: 'note', value: 1 } });
  });
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.macro-binding').count(), 0, 'Encoder click does not select encoder while ignored');
  await page.evaluate(() => {
    window.__fakeMacros.deviceEvents({ kind: 'hubInput', input: { addr: 2, controlId: 12, kind: 'cc', value: 65 } });
  });
  await page.locator('.macro-binding').waitFor();
  assert.match(await page.locator('.macro-binding-title h3').textContent(), /Encoder 1/);
  // Turning it off in Macro settings syncs to Settings > Hardware and saves; turning it back on via Settings syncs back
  await macroIgnore.uncheck();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#setting-ignore-encoder-click').isChecked(), false);
  assert.equal((await saved()).settings.ignoreEncoderClick, false);
  await page.evaluate(async () => {
    const { setSetting } = await import('/src/ui/settings.js');
    setSetting('ignoreEncoderClick', true);
  });
  await page.waitForTimeout(400);
  assert.equal(await macroIgnore.isChecked(), true);
  assert.equal((await saved()).settings.ignoreEncoderClick, true);
  console.log('PASS Ignore encoder clicks defaults on, syncs with Settings > Hardware, and skips encoder click auto-select');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.macro-panel.open'));
  console.log('PASS Escape closes the panel');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
