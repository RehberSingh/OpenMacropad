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
      config: { version: 1, enabled: true, profiles: [{ id: 'default', name: 'Default', apps: [], titleContains: '', enabled: true, bindings: [] }], layers: [], settings: { closeToTray: true, midiPassthrough: false, midiOutPort: '' } },
      saves: [],
      tests: [],
      notices: null,
    };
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
          case 'device_watch': return null;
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
  assert.match(await page.locator('.macro-front').textContent(), /Visual Studio Code/);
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

  // Add a shortcut and record ⇧⌘Z into it
  await page.locator('.macro-list-tools .macro-btn', { hasText: 'Add action' }).first().click();
  await page.locator('.macro-add-item', { hasText: 'Keyboard shortcut' }).click();
  await page.locator('.macro-record-key').click();
  await page.keyboard.press('Meta+Shift+KeyZ');
  await page.waitForFunction(() => document.querySelector('.macro-chord-preview')?.textContent === '⇧⌘Z');
  await page.waitForFunction(() => window.__fakeMacros.saves.length > 0);
  let config = await saved();
  const binding = config.profiles[0].bindings[0];
  assert.deepEqual(binding.triggers[0].actions[0], { type: 'keys', modifiers: ['shift', 'primary'], key: 'z' });
  assert.equal(binding.addr, point.addr);
  await shot(page, 'macros-shortcut');
  console.log('PASS a recorded shortcut saves as primary + shift + z');

  // Test runs those actions
  await page.locator('.macro-test .macro-btn', { hasText: /^Test$/ }).click();
  const tests = await page.evaluate(() => window.__fakeMacros.tests);
  assert.equal(tests.at(-1).actions[0].key, 'z');
  console.log('PASS Test sends the trigger’s actions');

  // A hold next to a press suggests Tap
  await page.locator('.macro-add-trigger').selectOption('hold');
  await page.locator('.macro-hint').waitFor();
  await page.locator('.macro-hint .macro-btn').click();
  await page.waitForFunction(() => !document.querySelector('.macro-hint'));
  await page.waitForTimeout(400);
  config = await saved();
  assert.deepEqual(config.profiles[0].bindings[0].triggers.map((t) => t.on), ['tap', 'hold']);
  console.log('PASS adding a hold offers to switch Press to Tap');

  // Undo brings the press back
  await page.locator('.macro-panel').click({ position: { x: 300, y: 30 } });
  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(400);
  config = await saved();
  assert.deepEqual(config.profiles[0].bindings[0].triggers.map((t) => t.on), ['press', 'hold']);
  console.log('PASS undo');

  // An app profile inherits the default macro until it overrides it
  await page.locator('.macro-profile-bar .macro-btn', { hasText: 'App profile' }).click();
  await page.locator('.macro-picker-item', { hasText: 'Figma' }).click();
  await page.locator('.macro-inherited').waitFor();
  await shot(page, 'macros-inherited');
  await page.locator('.macro-inherited .macro-btn.primary').click();
  await page.locator('.macro-trigger').first().waitFor();
  await page.waitForTimeout(400);
  config = await saved();
  const figma = config.profiles.find((p) => p.name === 'Figma');
  assert.equal(figma.apps[0].mac, 'com.figma.Desktop');
  assert.equal(figma.apps[0].win, 'Figma.exe', 'the starter template names the Windows app too');
  assert.equal(figma.bindings.length, 1);
  console.log('PASS an app profile inherits, then overrides one control');

  // Starter shortcuts for the app fill the module's other keys
  await page.locator('.macro-profile-bar [aria-label="Profile settings"]').click();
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
  await page.locator('[data-focus-key="valueTarget"]').waitFor();
  assert.equal(await page.locator('[data-focus-key="valueTarget"]').inputValue(), 'volume');
  await page.locator('[data-focus-key="valueTarget"]').selectOption('zones');
  assert.equal(await page.locator('.macro-zone-title').count(), 3);
  await shot(page, 'macros-fader');
  console.log('PASS a fader offers volume and zones');

  // A fired notice rings the control
  await page.locator('.macro-binding [aria-label="Done"]').click();
  await page.evaluate(() => window.__fakeMacros.notices({ kind: 'fired', addr: 1, control: 0, on: 'press', name: '', profile: 'Default' }));
  await page.locator('.macro-marker.pulse').waitFor({ state: 'attached' });
  await page.locator('.macro-section summary', { hasText: 'Activity' }).click();
  assert.match(await page.locator('.macro-log').textContent(), /Macropad 1 · Key 1/);
  console.log('PASS a macro that fires rings its control and shows in Activity');

  // Off from the header switch
  await page.locator('.macro-switch input').uncheck({ force: true });
  await page.locator('.macro-banner', { hasText: 'Macros are off' }).waitFor();
  console.log('PASS the header switch turns macros off');

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.macro-panel.open'));
  console.log('PASS Escape closes the panel');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
