// Desktop flashing UI driven through the Debug-mode hardware simulator.
// Pretends to be the Tauri shell: the desktop build flag plus __TAURI_INTERNALS__.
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
    window.__TAURI_INTERNALS__ = {};
    localStorage.setItem('macropad-debug-mode', 'true');
  });
  // Every preset has a model now; drop Module 6's link so one still shows as a silhouette
  await page.route('**/manifest.json', async (route) => {
    const manifest = await (await route.fetch()).json();
    manifest.modules.find((module) => module.firmwarePreset === 'keys8_pot4_enc4').firmwarePreset = null;
    await route.fulfill({ json: manifest });
  });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#loading.hidden') && window.__macropad?.sim, null, { timeout: 90000 });
  // A synchronous check: the module imports are resolved once, up front
  await page.evaluate(async () => {
    window.__flasherTest = {
      manifest: await import('/src/models/manifest.js'),
      carousel: await import('/src/models/carousel.js'),
      silhouette: await import('/src/device/silhouette.js'),
      layout: await import('/src/hub/layout.js'),
      target: await import('/src/device/target.js'),
      parts: await import('/src/models/interactive-parts.js'),
    };
  });
  await page.waitForFunction(() => {
    const { manifest, carousel } = window.__flasherTest;
    return manifest.MODELS.every((model) => carousel.loadedModels.has(model.id));
  }, null, { timeout: 90000 });
  assert(await page.locator('#flash-toggle').isVisible(), 'Flash button in the top-left controls');
  assert(await page.locator('#settings-tab-hardware').count(), 'Hardware tab in Settings');
  console.log('PASS desktop features load with the Tauri shell present');
  await page.locator('#devices-toggle').click();
  assert(await page.locator('#connection-panel').isVisible());
  assert.match(await page.locator('.hub-status').textContent(), /No hub connected/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#devices-toggle').getAttribute('aria-expanded'), 'false');
  console.log('PASS persistent device details open and restore focus on Escape');


  // Firmware control IDs follow physical position: Macropad 2's encoders are the top row, IDs 12-15
  const ids = await page.evaluate(async () => {
    const { loadedModels } = await import('/src/models/carousel.js');
    const { controlMapForRecord } = await import('/src/device/target.js');
    const map = controlMapForRecord(loadedModels.get('Macropad 2 Assembly'));
    return Object.fromEntries([...map].map(([id, node]) => [id, node.name]));
  });
  assert.deepEqual([12, 13, 14, 15].map((id) => ids[id].slice(0, 4)), ['Enc_', 'Enc_', 'Enc_', 'Enc_']);
  assert(ids[0].startsWith('Key_'));
  console.log('PASS control IDs map to model parts', JSON.stringify(ids));

  // Macropad 4: keys 0-7, then its fader, then the encoder row
  const module4 = await page.evaluate(async () => {
    const { loadedModels } = await import('/src/models/carousel.js');
    const { controlMapForRecord } = await import('/src/device/target.js');
    const map = controlMapForRecord(loadedModels.get('Macropad 4 Assembly'));
    return [...map].map(([, node]) => node.name.slice(0, node.name.indexOf('_')));
  });
  assert.deepEqual(module4, [...Array(8).fill('Key'), 'Fader', ...Array(4).fill('Enc')]);
  console.log('PASS Macropad 4 control IDs follow the keys8_fader1_enc4 layout');

  // Real hardware: LiveState records become one event per changed control
  const converted = await page.evaluate(async () => {
    const { liveEvents, wrapDelta } = await import('/src/device/hardware.js');
    const base = { preset: 6, seq: 2, pressed: 0, analogValid: true, encoderValid: true, analog: [10, 20, 30, 40, 255, 255, 255, 255], encoder: [0, 0, 0, 0] };
    const first = liveEvents(base, null);
    const next = liveEvents({ ...base, seq: 4, pressed: (1 << 3) | (1 << 12), analog: [10, 25, 30, 40, 255, 255, 255, 255], encoder: [3, 0, -300, 0] }, base);
    return { first, next, wrap: [wrapDelta(2, 65534), wrapDelta(65534, 2)] };
  });
  // Module 6: keys 0-7, pots 8-11, encoders 12-15
  assert.deepEqual(converted.first.map((e) => [e.controlId, e.type, e.value]), [[8, 2, 10], [9, 2, 20], [10, 2, 30], [11, 2, 40]]);
  assert.deepEqual(converted.next.map((e) => [e.controlId, e.type, e.value]), [
    [3, 1, 1], [12, 5, 1], [9, 2, 25], [12, 4, 3], [14, 4, -127], [14, 4, -127], [14, 4, -46],
  ]);
  assert.deepEqual(converted.wrap, [4, -4]);
  console.log('PASS hardware LiveState records turn into per-control events');

  const toastVisible = () => page.evaluate(() => !document.querySelector('.device-toast').hidden);
  await page.evaluate(() => window.__macropad.sim.plugProbe({ chip: 'g071' }));
  await page.waitForTimeout(700);
  assert.equal(await toastVisible(), false, 'No popup for a wrong chip');
  await page.evaluate(() => window.__macropad.sim.plugProbe({ target: false }));
  await page.waitForTimeout(700);
  assert.equal(await toastVisible(), false, 'No popup without a target');
  console.log('PASS no popup unless an STM32G030 answers');

  await page.evaluate(() => window.__macropad.sim.flaky(900));
  await page.waitForTimeout(1600);
  const toastCount = await page.evaluate(() => document.querySelectorAll('.device-toast:not([hidden])').length);
  assert.equal(toastCount, 1);
  await page.evaluate(() => window.__macropad.sim.unplugProbe());
  await page.waitForFunction(() => document.querySelector('.device-toast').hidden, null, { timeout: 4000 });
  console.log('PASS flaky contact settles into one popup, unplugging dismisses it');

  await page.evaluate(() => {
    const { sim } = window.__macropad;
    sim.options.speed = 4;
    sim.plugProbe({ dip: 2, onChip: { preset: 'keys16', version: '0.1.0' } });
  });
  await page.waitForFunction(() => !document.querySelector('.device-toast').hidden);
  await page.waitForTimeout(1300);
  assert.equal(await page.locator('.device-toast-title').textContent(), 'Module 2');
  assert.equal(await page.locator('.device-toast button').count(), 1, 'Only the Flash action, no close button');
  const bottomBox = await page.locator('.device-toast-pill').boundingBox();
  assert(bottomBox.y > 600, `Popup sits at the bottom by default, got y=${bottomBox.y}`);
  await shot(page, '1-toast');
  await page.evaluate(async () => {
    (await import('/src/ui/settings.js')).setSetting('popupAtBottom', false);
    (await import('/src/device/toast.js')).refreshToastPlacement();
  });
  const topBox = await page.locator('.device-toast-pill').boundingBox();
  assert(topBox.y < 200, `Popup moves to the top when the setting is off, got y=${topBox.y}`);
  await page.evaluate(async () => {
    (await import('/src/ui/settings.js')).setSetting('popupAtBottom', true);
    (await import('/src/device/toast.js')).refreshToastPlacement();
  });
  console.log('PASS the popup has no close button and follows the bottom/top setting');
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.body.classList.contains('flash-mode'));
  await page.waitForFunction(() => window.__flasherTest.carousel.currentModelId === 'Macropad 2 Assembly');
  await page.waitForTimeout(900);
  assert.equal(await page.locator('#flash-module-select option').first().textContent(), 'Auto · Module 2');
  assert.equal(await page.locator('.flash-onchip').textContent(), 'Module 1 v0.1.0');
  await shot(page, '2-flash-mode');
  console.log('PASS Enter on the popup opens flash mode on the DIP-selected model');

  await page.locator('.flash-primary').click();
  await page.waitForFunction(() => document.querySelector('.flash-board-label.visible'));
  await page.waitForTimeout(1300);
  await shot(page, '3-flashing');
  await page.waitForFunction(() => document.querySelector('.flash-bar[data-tone="ok"]'), null, { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.flash-onchip').textContent === 'Module 2 v0.1.0');
  await page.waitForTimeout(1600);
  await shot(page, '4-done');
  console.log('PASS flashing shows progress on the model and updates the chip');

  const pressed = await page.evaluate(async () => {
    const { sim } = window.__macropad;
    const { shownTarget } = await import('/src/device/target.js');
    const { partStates } = await import('/src/models/interactive-parts.js');
    const target = shownTarget();
    const pushed = target.controlNodes.get(13);
    const before = pushed.position.toArray();
    sim.sendLive(0, 1, 1);
    sim.sendLive(12, 4, 3);
    sim.sendLive(13, 5, 1);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const key = partStates.get(target.controlNodes.get(0)).isPressed;
    const enc = partStates.get(target.controlNodes.get(12)).controlOffset;
    const pushMoved = pushed.position.toArray().some((value, i) => value !== before[i]);
    sim.sendLive(0, 1, 0);
    sim.sendLive(13, 5, 0);
    return { key, enc, pushMoved };
  });
  assert.equal(pressed.key, true);
  assert(Math.abs(pressed.enc + 30 * Math.PI / 180) < 1e-6, `Encoder turned 3 detents clockwise, got ${pressed.enc}`);
  assert.equal(pressed.pushMoved, false, 'An encoder push does nothing on the model');
  await page.waitForTimeout(300);
  assert(await page.locator('.flash-live-chip').count() >= 3);
  assert.equal(await page.locator('.flash-live-chip', { hasText: 'Enc 13' }).count(), 0, 'Encoder pushes are not listed');
  console.log('PASS live input moves the model and lists events');
  assert.equal(await page.evaluate(async () => {
    const { setSetting } = await import('/src/ui/settings.js');
    const { shownTarget } = await import('/src/device/target.js');
    const { partStates } = await import('/src/models/interactive-parts.js');
    window.__macropad.sim.sendLive(0, 1, 1);
    setSetting('liveInput', false);
    const stuck = partStates.get(shownTarget().controlNodes.get(0)).isPressed;
    setSetting('liveInput', true);
    return stuck;
  }), false);
  console.log('PASS disabling live input releases held keys');


  // The simulator offers the flashed module's own controls, with no native dropdowns
  await page.locator('#sim-panel summary').click();
  assert.equal(await page.locator('#sim-panel select').count(), 0);
  assert.equal(await page.locator('#sim-panel .control-key-grid .control-key', { hasText: /^Key \d+$/ }).count(), 12);
  await page.locator('#sim-panel .control-key', { hasText: 'Key 3' }).dispatchEvent('pointerdown');
  await page.waitForFunction(() => document.querySelector('.flash-live-chip.fresh')?.textContent.startsWith('Key 3 ↓'), null, { timeout: 2000 });
  await page.locator('#sim-panel .control-key', { hasText: 'Key 3' }).dispatchEvent('pointerup');
  await page.locator('#sim-panel').evaluate((panel) => { panel.querySelector('.control-panel-body').scrollTop = 0; });
  await shot(page, '9-simulator');
  await page.locator('#sim-panel summary').click();
  console.log('PASS the simulator panel uses model-panel controls for the board\'s keys');

  await page.locator('#flash-module-select').selectOption('keys8_pot4_enc4');
  // The silhouette arcs in: a copy of the lit model leaves while the dark one arrives
  await page.waitForFunction(() => window.__macropad.scene.children.filter((node) => node.name === 'Macropad 2 Assembly_holder').length === 2, null, { timeout: 1000 });
  await page.waitForFunction(() => window.__flasherTest.silhouette.silhouette()?.preset.name === 'keys8_pot4_enc4');
  await page.waitForTimeout(900);
  assert(await page.locator('.flash-silhouette-badge.visible').count());
  // The closest real module stands in, all its materials swapped for the silhouette
  assert(await page.evaluate(async () => {
    const { currentModelId, loadedModels } = await import('/src/models/carousel.js');
    let meshes = 0;
    let dark = 0;
    loadedModels.get(currentModelId).root.traverse((object) => {
      if (!object.isMesh) return;
      meshes++;
      if (object.material.isShaderMaterial) dark++;
    });
    return currentModelId === 'Macropad 2 Assembly' && meshes === dark;
  }));
  assert.equal(await page.locator('.flash-primary-text').textContent(), 'Hold to flash');
  assert.equal(await page.locator('.flash-note').textContent(), 'DIP says Module 2');
  await shot(page, '5-silhouette-override');
  const box = await page.locator('.flash-primary').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('.flash-onchip').textContent(), 'Module 2 v0.1.0', 'A short press does not flash an override');
  await page.mouse.down();
  await page.waitForTimeout(1100);
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.flash-onchip').textContent === 'Module 6 v0.1.0', null, { timeout: 15000 });
  console.log('PASS override needs a hold and flashes a preset shown as a silhouette');

  await page.evaluate(() => { window.__macropad.sim.options.outcome = 'fail-verify'; });
  await page.locator('#flash-module-select').selectOption('auto');
  await page.waitForFunction(() => !window.__flasherTest.silhouette.silhouette());
  // The reveal restores the real materials under the flash
  await page.waitForFunction(() => {
    const { currentModelId, loadedModels } = window.__flasherTest.carousel;
    let restored = true;
    loadedModels.get(currentModelId).root.traverse((object) => {
      if (object.isMesh && !object.name.startsWith('flash-') && object.material.isShaderMaterial) restored = false;
    });
    return restored;
  }, null, { timeout: 2000 });
  await page.locator('.flash-primary').click();
  await page.waitForFunction(() => document.querySelector('.flash-result[data-tone="error"]'), null, { timeout: 15000 });
  await page.waitForTimeout(500);
  await shot(page, '6-error');
  assert.equal(await page.locator('.flash-result').textContent(), 'Verify failed');
  assert.match(await page.locator('.flash-result').getAttribute('title'), /3 bytes differ/);
  assert.equal(await page.locator('.flash-bar').getAttribute('data-tone'), 'error');
  assert.equal(await page.locator('.flash-primary-text').textContent(), 'Retry');
  const visible = await page.evaluate(() => [document.querySelector('#flash-panel'), document.querySelector('.device-toast')].map((el) => el.innerText).join(' '));
  assert(!/[A-Z0-9]+_[A-Z0-9]/.test(visible), `No preset code names in the UI: ${visible}`);
  console.log('PASS a failed verify marks the step and offers a retry');

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.body.classList.contains('flash-mode'));
  // No Pico: no hub pill, and the hub view stays shut
  assert.equal(await page.locator('#hub-toggle').isVisible(), false);
  await page.keyboard.press('p');
  assert.equal(await page.evaluate(() => document.body.classList.contains('hub-mode')), false);
  // Auto connect off (the default): the Pico gets the board popup, offering to connect
  assert.equal(await page.evaluate(async () => (await import('/src/state.js')).state.autoConnectHub), false);
  await page.evaluate(() => window.__macropad.sim.plugPico('running', '0.0.9'));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#hub-toggle')).visibility === 'visible');
  await page.waitForFunction(() => !document.querySelector('.device-toast').hidden && document.querySelector('.device-toast-title').textContent === 'Hub connected');
  assert.equal(await page.locator('.device-toast-action-text').textContent(), 'Open hub');
  assert.equal(await page.locator('.hub-firmware.visible').count(), 0, 'Firmware waits for Connect');
  await page.waitForTimeout(1000);
  await page.locator('.device-toast-main').click();
  await page.waitForFunction(() => document.body.classList.contains('hub-mode'));
  await page.waitForFunction(() => document.querySelector('.hub-firmware.visible'));
  assert.equal(await page.locator('.hub-firmware-text').textContent(), 'v0.0.9 → v0.1.0');
  await page.waitForTimeout(600);
  await shot(page, '8-hub-firmware');
  await page.locator('.hub-firmware-btn').click();
  await page.waitForFunction(() => document.querySelector('.hub-firmware[data-state="done"]'), null, { timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('.hub-firmware.visible'), null, { timeout: 5000 });
  console.log('PASS the hub pill needs a Pico, and its firmware updates from the hub view');

  // Unplugging the Pico leaves the hub view and hides its pill
  await page.evaluate(() => window.__macropad.sim.unplugPico());
  await page.waitForFunction(() => !document.body.classList.contains('hub-mode'));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#hub-toggle')).visibility === 'hidden');
  console.log('PASS unplugging the Pico leaves the hub view');
  // BOOTSEL installation is accessible without entering the hub view.
  await page.evaluate(() => window.__macropad.sim.plugPico('bootsel'));
  await page.waitForFunction(() => document.querySelector('.device-toast-title').textContent === 'Pico bootloader');
  assert.equal(await page.locator('.device-toast-action-text').textContent(), 'Install firmware');
  assert(await page.locator('#hub-toggle').isDisabled(), 'BOOTSEL cannot enter the running hub view');
  assert.equal(await page.evaluate(() => document.body.classList.contains('hub-mode')), false);
  await page.locator('#devices-toggle').click();
  assert.match(await page.locator('.hub-status').textContent(), /Bootloader/);
  await page.locator('.device-install').click();
  await page.waitForFunction(() => document.querySelector('.hub-status').textContent.includes('installed'), null, { timeout: 15000 });
  assert.equal(await page.evaluate(() => document.body.classList.contains('hub-mode')), false);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__macropad.sim.unplugPico());
  // Past the grace a running hub gets for a brownout restart, so the next plug is new
  await page.waitForTimeout(3000);
  console.log('PASS BOOTSEL installs without opening the hub preview');


  // Auto connect on: plugging a Pico opens the hub view by itself
  await page.evaluate(async () => (await import('/src/ui/settings.js')).setSetting('autoConnectHub', true));
  await page.evaluate(() => window.__macropad.sim.plugPico('running', '0.1.0'));
  await page.waitForFunction(() => document.body.classList.contains('hub-mode'), null, { timeout: 4000 });
  await page.waitForFunction(() => document.querySelector('.device-toast-title').textContent === 'Hub connected');
  await page.waitForTimeout(1500);
  await page.evaluate(async () => (await import('/src/hub/connect.js')).setHubConnected(false));
  await page.waitForFunction(() => !document.body.classList.contains('hub-mode'));
  await page.waitForTimeout(1500);
  console.log('PASS a Pico connects to the hub view automatically when turned on');

  // A hub that lists its bus: only those modules join, and they follow plugs and unplugs
  const attached = () => page.evaluate(() => [...window.__flasherTest.layout.hubAttachedIds].sort());
  const part = (id, controlId) => page.evaluate(([model, control]) => {
    const { carousel, target, parts } = window.__flasherTest;
    const node = target.controlMapForRecord(carousel.loadedModels.get(model)).get(control);
    const { controlOffset = 0, isPressed = false } = parts.partStates.get(node);
    return { controlOffset, isPressed };
  }, [id, controlId]);
  await page.evaluate(() => window.__macropad.sim.setHubModules([5]));
  await page.evaluate(async () => (await import('/src/hub/connect.js')).setHubConnected(true));
  await page.waitForFunction(() => document.body.classList.contains('hub-mode') && document.body.classList.contains('hub-live'));
  assert.deepEqual(await attached(), ['Macropad 5 Assembly']);
  assert.equal(await page.locator('#hub-tray').isVisible(), false, 'the real bus replaces the Demo bus tray');
  assert.equal(await page.evaluate(async () => (await import('/src/state.js')).state.hubDeviceStatus), 'Connected · 1 module');
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__macropad.sim.setHubModules([5, 6]));
  assert.deepEqual(await attached(), ['Macropad 5 Assembly', 'Macropad 6 Assembly']);
  await page.waitForTimeout(1200);
  // MIDI from the hub: a fader CC on address 5, a key note on address 6
  const fader = await part('Macropad 5 Assembly', 0);
  await page.evaluate(() => window.__macropad.sim.sendHubInput(5, 0, 'cc', 127));
  await page.waitForTimeout(400);
  assert.notEqual((await part('Macropad 5 Assembly', 0)).controlOffset, fader.controlOffset, 'the fader follows its CC');
  await page.evaluate(() => window.__macropad.sim.sendHubInput(6, 0, 'note', 1));
  await page.waitForTimeout(100);
  assert.equal((await part('Macropad 6 Assembly', 0)).isPressed, true, 'a note presses the key');
  await page.evaluate(() => window.__macropad.sim.sendHubInput(6, 0, 'note', 0));
  await page.waitForTimeout(100);
  assert.equal((await part('Macropad 6 Assembly', 0)).isPressed, false, 'note off releases it');
  // Unplugging on the bus unplugs on screen; a hub that stops listing falls back to the preview
  await page.evaluate(() => window.__macropad.sim.setHubModules([6]));
  assert.deepEqual(await attached(), ['Macropad 6 Assembly']);
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__macropad.sim.setHubModules(null));
  assert.equal((await attached()).length, 16, 'no list: every module, as a preview');
  assert.equal(await page.evaluate(() => document.body.classList.contains('hub-live')), false);
  await page.waitForTimeout(1200);
  await page.evaluate(async () => (await import('/src/hub/connect.js')).setHubConnected(false));
  await page.waitForFunction(() => !document.body.classList.contains('hub-mode'));
  await page.waitForTimeout(1500);
  console.log('PASS the hub view shows the modules on the bus and their MIDI moves them');

  // A hub that drops off USB for a moment (a brownout restart) keeps the hub view and its modules
  await page.evaluate(() => window.__macropad.sim.setHubModules([5]));
  await page.evaluate(async () => (await import('/src/hub/connect.js')).setHubConnected(true));
  await page.waitForFunction(() => document.body.classList.contains('hub-mode'));
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__macropad.sim.unplugPico());
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__macropad.sim.plugPico('running', '0.1.0'));
  await page.waitForTimeout(800);
  assert(await page.evaluate(() => document.body.classList.contains('hub-mode')), 'a blip keeps the hub view');
  assert.deepEqual(await attached(), ['Macropad 5 Assembly']);
  await page.evaluate(() => window.__macropad.sim.setHubModules(null));
  await page.evaluate(async () => (await import('/src/hub/connect.js')).setHubConnected(false));
  await page.waitForFunction(() => !document.body.classList.contains('hub-mode'));
  await page.waitForTimeout(1500);
  console.log('PASS a hub that restarts in under a second keeps the hub view');

  // Settings > Hardware: auto flash mode skips the popup
  await page.evaluate(async () => (await import('/src/ui/settings.js')).setSetting('autoFlashMode', true));
  await page.evaluate(() => window.__macropad.sim.plugProbe({ dip: 5 }));
  await page.waitForFunction(() => document.body.classList.contains('flash-mode'), null, { timeout: 4000 });
  await page.waitForFunction(() => window.__flasherTest.carousel.currentModelId === 'Macropad 5 Assembly');
  console.log('PASS auto flash mode opens straight onto the detected module');

  await page.setViewportSize({ width: 760, height: 900 });
  await page.waitForTimeout(700);
  await shot(page, '7-narrow');
  const sheet = await page.locator('.flash-panel').boundingBox();
  assert(sheet.y > 400 && sheet.x >= 0 && sheet.x + sheet.width <= 760, 'Bottom sheet on narrow windows');
  console.log('PASS narrow windows use a bottom sheet');

  await page.setViewportSize({ width: 1440, height: 900 });
  // From the hub, the board's module lifts straight into view: no carousel slide after
  await page.evaluate(() => window.__macropad.sim.unplugProbe());
  await page.waitForFunction(() => !document.body.classList.contains('flash-mode'), null, { timeout: 4000 });
  await page.evaluate(async () => (await import('/src/hub/connect.js')).setHubConnected(true));
  await page.waitForFunction(() => document.body.classList.contains('hub-mode'));
  await page.waitForTimeout(2500);
  const fromHub = await page.evaluate(async () => {
    const { state } = await import('/src/state.js');
    let slid = false;
    const watch = setInterval(() => { if (state.activeTransitionTween) slid = true; }, 16);
    window.__macropad.sim.plugProbe({ dip: 2 });
    await new Promise((resolve) => {
      const check = () => (document.body.classList.contains('flash-mode') && !state.hubTimeline && !state.hubConnected ? resolve() : setTimeout(check, 50));
      check();
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    clearInterval(watch);
    return { slid, model: window.__flasherTest.carousel.currentModelId };
  });
  assert.deepEqual(fromHub, { slid: false, model: 'Macropad 2 Assembly' });
  console.log('PASS from the hub, the board\'s module lifts straight into flash mode');

  // Unplugging leaves flash mode for the viewer, also in the middle of a flash
  await page.evaluate(() => window.__macropad.sim.setTarget(null));
  await page.waitForFunction(() => !document.body.classList.contains('flash-mode'), null, { timeout: 4000 });
  await page.evaluate(() => window.__macropad.sim.setTarget('g030'));
  await page.waitForFunction(() => document.body.classList.contains('flash-mode'), null, { timeout: 4000 });
  await page.evaluate(() => { window.__macropad.sim.options.outcome = 'success'; window.__macropad.sim.options.speed = 1; });
  await page.locator('.flash-primary').click();
  await page.waitForFunction(() => document.querySelector('.flash-primary.is-busy'));
  await page.evaluate(() => window.__macropad.sim.unplugProbe());
  await page.waitForFunction(() => !document.body.classList.contains('flash-mode'), null, { timeout: 4000 });
  assert.equal(await page.evaluate(async () => (await import('/src/device/silhouette.js')).silhouette()), null);
  console.log('PASS unplugging returns to the viewer, even mid-flash');

  await page.evaluate(() => window.__macropad.sim.plugProbe({ dip: 5 }));
  await page.waitForFunction(() => document.body.classList.contains('flash-mode'), null, { timeout: 4000 });
  await page.evaluate(async () => (await import('/src/ui/settings.js')).setSetting('debugMode', false));
  await page.waitForFunction(() => !document.body.classList.contains('flash-mode'));
  assert(await page.locator('#sim-panel').isHidden());
  console.log('PASS turning Debug mode off removes simulated boards and the simulator');
  // A notification arriving during an exit must survive the old completion.
  for (const reduced of [false, true]) {
    await page.evaluate(async (reduced) => {
      (await import('/src/ui/settings.js')).setSetting('reduceMotion', reduced);
      const toast = await import('/src/device/toast.js');
      toast.dismissToast('hub');
      toast.dismissToast('module');
    }, reduced);
    await page.waitForFunction(() => document.querySelector('.device-toast').hidden);
    await page.evaluate(async () => {
      const toast = await import('/src/device/toast.js');
      toast.showToast('exit-test', { title: 'First notification', sticky: true });
      toast.dismissToast('exit-test');
      toast.showToast('next-test', { title: 'Next notification', sticky: true });
    });
    await page.waitForFunction(() => !document.querySelector('.device-toast').hidden && document.querySelector('.device-toast-title').textContent === 'Next notification');
    await page.waitForTimeout(1100);
    assert(await page.locator('.device-toast').isVisible());
    await page.evaluate(async () => (await import('/src/device/toast.js')).dismissToast('next-test'));
    await page.waitForFunction(() => document.querySelector('.device-toast').hidden);
  }
  console.log('PASS popup replacement survives exits with normal and reduced motion');
  await page.evaluate(async () => {
    const toast = await import('/src/device/toast.js');
    const options = { title: 'Stable device', hold: 150 };
    toast.showToast('stable-test', options);
    window.__repeatToast = setInterval(() => toast.updateToast('stable-test', options), 50);
  });
  await page.waitForFunction(() => document.querySelector('.device-toast').hidden, null, { timeout: 2000 });
  await page.evaluate(() => clearInterval(window.__repeatToast));
  console.log('PASS repeated device snapshots do not extend popup lifetime');


  await page.setViewportSize({ width: 360, height: 640 });
  await page.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await page.locator('#devices-toggle').click();
  const details = await page.locator('#connection-panel').boundingBox();
  assert(details.x >= 0 && details.x + details.width <= 360 && details.y + details.height <= 640);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'devices-toggle');
  console.log('PASS device details fit a narrow dark viewport and return keyboard focus');


  // The website (no Tauri shell) never loads the feature
  const web = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  web.on('pageerror', (error) => errors.push(error.message));
  await web.goto(url);
  await web.waitForFunction(() => document.querySelector('#loading.hidden'), null, { timeout: 90000 });
  assert.equal(await web.locator('#flash-toggle').count(), 0);
  assert.equal(await web.locator('#settings-tab-hardware').count(), 0);
  console.log('PASS the browser version has no flashing UI');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
