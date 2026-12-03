import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}/?debug`);
  await page.waitForFunction(() => window.__macropad?.modelId, null, { timeout: 90000 });
  const point = await page.evaluate(async () => {
    const { currentModelId, loadedModels } = await import('/src/models/carousel.js');
    const { projectNodeToScreen } = await import('/src/core/util.js');
    const { pickAt } = await import('/src/ui/hover.js');
    for (const node of loadedModels.get(currentModelId).interactiveNodes.values()) {
      const point = projectNodeToScreen(node);
      const hit = pickAt(point.x, point.y);
      if (hit?.meta.node === node) return { ...point, switchLabel: hit.meta.definition.switchLabel };
    }
  });
  assert(point, 'Find a visible key');
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(() => !document.querySelector('#tooltip').hidden);
  const tooltipText = await page.locator('#tooltip').textContent();
  assert.match(tooltipText, /Mechanical key.*Key \d+/);
  assert(tooltipText.includes(point.switchLabel));
  await page.locator('#settings-toggle').hover();
  await page.waitForFunction(() => document.querySelector('#tooltip').hidden);
  console.log('PASS key tooltip content and dismissal over interface');
  await page.evaluate(async () => {
    const { loadedModels, currentModelId } = await import('/src/models/carousel.js');
    const mesh = loadedModels.get(currentModelId).interactiveMeshes[0];
    (await import('/src/ui/hover.js')).showTooltip(mesh, { clientX: innerWidth - 2, clientY: innerHeight - 2 });
  });
  const bounds = await page.locator('#tooltip').boundingBox();
  assert(bounds && bounds.x >= 12 && bounds.y >= 12 && bounds.x + bounds.width <= 1268 && bounds.y + bounds.height <= 888);
  await page.mouse.move(point.x, point.y);
  await page.mouse.move(1200, 800);
  await page.mouse.down();
  await page.mouse.move(point.x, point.y, { steps: 3 });
  assert(await page.locator('#tooltip').evaluate((el) => el.hidden));
  await page.mouse.up();
  console.log('PASS tooltip stays within viewport and hides while orbiting');
  await page.evaluate(async () => (await import('/src/models/carousel.js')).loadModel('Macropad 5 Assembly'));
  await page.locator('#accessible-controls summary').click();
  const fader = page.locator('#accessible-control-list input[type="range"]').first();
  assert.equal(await fader.getAttribute('min'), '0');
  assert.equal(await fader.getAttribute('max'), '60');
  await fader.focus();
  await page.keyboard.press('End');
  assert.equal(await fader.inputValue(), '60');
  assert.equal(await fader.locator('xpath=..').locator('output').textContent(), '60 mm');
  assert(await page.evaluate(async () => {
    const c = await import('/src/models/carousel.js');
    const { partStates } = await import('/src/models/interactive-parts.js');
    return [...c.loadedModels.get(c.currentModelId).interactiveNodes.values()]
      .some((node) => partStates.get(node).definition.type === 'fader' && partStates.get(node).controlOffset === 0.03);
  }));
  await page.getByRole('button', { name: 'Increase Encoder 01 on Macropad 5 Assembly' }).click();
  assert.equal(await page.locator('#accessible-control-list input[type="number"]').first().inputValue(), '12');
  console.log('PASS control panel sliders, readouts and encoder steppers operate the model');
  await page.setViewportSize({ width: 400, height: 500 });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const panel = await page.locator('#accessible-controls').boundingBox();
  assert(panel && panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= 400 && panel.y + panel.height <= 500);
  await page.locator('#accessible-controls summary').focus();
  await page.evaluate(async () => (await import('/src/core/theme.js')).applyStudioTheme(true, false));
  if (process.env.UI_CAPTURE_DIR) {
    const { mkdir } = await import('node:fs/promises');
    await mkdir(process.env.UI_CAPTURE_DIR, { recursive: true });
    await page.screenshot({ path: `${process.env.UI_CAPTURE_DIR}/model-controls-dark.png` });
  }
  console.log('PASS control panel fits a short mobile viewport');
  const normal = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  normal.on('pageerror', (error) => errors.push(error.message));
  const waitForViewer = () => normal.waitForFunction(() => document.querySelector('#canvas-container.ready') && document.querySelector('#loading.hidden'), null, { timeout: 90000 });
  await normal.addInitScript(() => { if (!localStorage.getItem('macropad-highlights-enabled')) localStorage.setItem('macropad_highlights', 'true'); });
  await normal.goto(url);
  await waitForViewer();
  assert(await normal.locator('#accessible-controls').evaluate((el) => el.hidden && !el.open));
  assert.equal(await normal.locator('#accessible-control-list').evaluate((el) => el.childElementCount), 0);
  assert.equal(await normal.evaluate(() => window.__macropad), undefined);
  await normal.locator('#settings-toggle').click();
  const motionHelp = normal.locator('#setting-reduce-motion-help');
  await normal.emulateMedia({ reducedMotion: 'no-preference' });
  const motionTrigger = normal.locator('#setting-reduce-motion-help-trigger');
  await motionTrigger.hover();
  await normal.waitForFunction(() => {
    const tip = document.querySelector('#setting-reduce-motion-help');
    return !tip.hidden && tip.classList.contains('is-visible') && getComputedStyle(tip).opacity === '1';
  });
  assert.equal(await normal.locator('.settings-help-trigger').count(), 10);
  assert.equal(await normal.locator('.settings-row-description').count(), 0);
  await normal.evaluate(() => {
    window.__helpFlicker = false;
    window.__helpObserver = new MutationObserver(() => {
      const tip = document.querySelector('#setting-reduce-motion-help');
      if (tip.hidden || !tip.classList.contains('is-visible')) window.__helpFlicker = true;
    });
    window.__helpObserver.observe(document.querySelector('#setting-reduce-motion-help'), { attributes: true, attributeFilter: ['hidden', 'class'] });
  });
  await motionHelp.hover();
  await normal.waitForTimeout(220);
  await motionTrigger.hover();
  await normal.waitForTimeout(220);
  assert.equal(await normal.evaluate(() => { window.__helpObserver.disconnect(); return window.__helpFlicker; }), false);
  if (process.env.UI_CAPTURE_DIR) await normal.screenshot({ path: `${process.env.UI_CAPTURE_DIR}/settings-info.png` });
  const unchanged = await normal.locator('#setting-reduce-motion').isChecked();
  await motionTrigger.click();
  assert.equal(await normal.locator('#setting-reduce-motion').isChecked(), unchanged);
  assert.match(await motionHelp.textContent(), /Pause floating/);
  assert.equal(await normal.locator('#setting-debug-mode').isChecked(), false);
  await normal.locator('#settings-tab-animation').focus();
  await normal.keyboard.press('Tab');
  await normal.mouse.move(10, 10);
  await normal.waitForTimeout(220);
  assert(await motionHelp.isVisible());
  await normal.keyboard.press('Escape');
  assert(await motionHelp.evaluate((el) => el.hidden));
  assert.equal(await normal.locator('#settings').getAttribute('aria-hidden'), 'false');
  await normal.mouse.move(10, 10);
  await motionTrigger.hover();
  await normal.waitForTimeout(60);
  await normal.mouse.move(10, 10);
  await normal.waitForTimeout(250);
  assert(await motionHelp.evaluate((el) => el.hidden));
  console.log('PASS info icons do not toggle settings or flicker across tooltip hover, and quick passes stay closed');
  await normal.keyboard.press('Escape');
  await normal.emulateMedia({ reducedMotion: 'reduce' });
  await normal.locator('#settings-toggle').click();
  assert.equal(await normal.locator('#highlight-toggle').count(), 0);
  assert.equal(await normal.locator('#setting-highlights').isChecked(), true);
  await normal.locator('#setting-highlights').uncheck();
  await normal.locator('#setting-highlights').check();
  await normal.locator('#setting-sound').uncheck();
  assert.equal(await normal.evaluate(async () => (await import('/src/audio/engine.js')).ensureAudioContext()), null);
  assert.equal(await normal.evaluate(() => localStorage.getItem('macropad-sound-enabled')), 'false');
  await normal.locator('#setting-sound').check();
  console.log('PASS sound can be muted and the preference is saved');

  await normal.keyboard.press('Escape');
  const keyPoint = await normal.evaluate(async () => {
    const c = await import('/src/models/carousel.js');
    const { projectNodeToScreen } = await import('/src/core/util.js');
    const { pickAt } = await import('/src/ui/hover.js');
    for (const node of c.loadedModels.get(c.currentModelId).interactiveNodes.values()) {
      const point = projectNodeToScreen(node);
      if (pickAt(point.x, point.y)?.meta.node === node) return point;
    }
  });
  await normal.mouse.move(keyPoint.x, keyPoint.y);
  await normal.waitForFunction(() => document.querySelector('canvas').style.cursor === 'pointer');
  assert(await normal.evaluate(async () => {
    const { state } = await import('/src/state.js');
    const { meshMeta } = await import('/src/models/interactive-parts.js');
    const meta = meshMeta.get(state.hoveredMesh);
    return meta.materials.some((material, index) => material.emissive?.getHex() !== meta.baseEmissive[index].color?.getHex());
  }));
  await normal.keyboard.press('h');
  assert.equal(await normal.locator('#setting-highlights').isChecked(), false);
  await normal.reload();
  await waitForViewer();
  assert.equal(await normal.locator('#setting-highlights').isChecked(), false);
  await normal.mouse.move(keyPoint.x + 1, keyPoint.y);
  await normal.waitForFunction(() => document.querySelector('canvas').style.cursor === 'pointer');
  assert(await normal.locator('#tooltip').evaluate((el) => el.hidden));
  assert(await normal.evaluate(async (point) => {
    const c = await import('/src/models/carousel.js');
    (await import('/src/ui/hover.js')).showTooltip(c.loadedModels.get(c.currentModelId).interactiveMeshes[0], { clientX: point.x, clientY: point.y });
    return document.querySelector('#tooltip').hidden;
  }, keyPoint));
  console.log('PASS glow moved to Settings with legacy preferences, live keyboard sync and persistence');
  await normal.locator('#settings-toggle').click();
  await normal.locator('#settings-tab-developer').click();
  assert.equal(await normal.locator('#setting-debug-mode').isChecked(), false);
  await normal.locator('#setting-debug-mode').check();
  await normal.keyboard.press('Escape');
  assert(await normal.locator('#accessible-controls').isVisible());
  assert(await normal.evaluate(() => !window.__macropad.scene.children.some((node) => node.name.startsWith('debug-'))), 'Debug mode adds no scene guides');
  await normal.mouse.move(keyPoint.x, keyPoint.y);
  await normal.waitForFunction(() => !document.querySelector('#tooltip').hidden);
  await normal.evaluate(async () => (await import('/src/ui/settings.js')).setSetting('debugMode', false));
  assert(await normal.locator('#tooltip').evaluate((el) => el.hidden));
  await normal.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert(await normal.locator('#tooltip').evaluate((el) => el.hidden));
  await normal.evaluate(async () => (await import('/src/ui/settings.js')).setSetting('debugMode', true));
  await normal.locator('#accessible-controls summary').click();
  assert.equal(await normal.locator('.control-key').count(), 16);
  await normal.locator('#settings-toggle').click();
  await normal.locator('#setting-debug-mode').uncheck();
  await normal.keyboard.press('Escape');
  assert(await normal.locator('#accessible-controls').evaluate((el) => el.hidden && !el.open));
  assert.equal(await normal.locator('#accessible-control-list').evaluate((el) => el.childElementCount), 0);
  assert.equal(await normal.evaluate(() => window.__macropad), undefined);
  assert(await normal.evaluate(async () => !(await import('/src/core/scene.js')).scene.children.some((node) => node.name.startsWith('debug-'))));
  console.log('PASS Debug mode gates model tooltips and removes controls and diagnostics when disabled');
  await normal.goto(`${url}/?debug`);
  await waitForViewer();
  assert.equal(await normal.locator('#setting-debug-mode').isChecked(), false);
  assert(await normal.locator('#accessible-controls').evaluate((el) => el.hidden));
  await normal.locator('#settings-toggle').click();
  await normal.locator('#settings-tab-developer').click();
  await normal.locator('#setting-debug-mode').check();
  await normal.goto(url);
  await waitForViewer();
  assert(await normal.locator('#accessible-controls').isVisible());
  assert.equal(await normal.locator('#setting-debug-mode').isChecked(), true);
  console.log('PASS Debug setting persists and an explicit saved off choice overrides the legacy query');
  const tsukiyo = (id) => normal.evaluate(async (id) => {
    const c = await import('/src/models/carousel.js');
    const { partStates } = await import('/src/models/interactive-parts.js');
    const record = await (await import('/src/models/preload.js')).ensureModelReady(id);
    const nodes = [...record.interactiveNodes.values()];
    const replaced = nodes.flatMap((node) => partStates.get(node).meshes)
      .flatMap((mesh) => [mesh.material].flat()).filter((mat) => mat.name === 'Resin Printer Black');
    const faceplate = record.layerEntries.faceplate[0].materials[0].color.getHexString();
    return {
      attached: Boolean(record.tsukiyo?.attached),
      parts: record.tsukiyo?.parts.length || 0,
      inlay: Boolean(record.root.getObjectByName('Layer_Faceplate_tsukiyo_inlay')?.parent),
      themedControls: nodes.filter((node) => node.children.some((child) => child.name.includes('_tsukiyo_'))).length,
      controls: nodes.length,
      originalsHidden: replaced.length > 0 && replaced.every((mat) => !mat.visible),
      originalsShown: replaced.every((mat) => mat.visible),
      faceplate,
      onScreen: c.currentModelId === id,
    };
  }, id);
  assert.equal(await normal.evaluate(async () => (await import('/src/state.js')).state.tsukiyoTheme), true, 'Tsukiyo is on by default');
  await normal.evaluate(async () => (await import('/src/models/carousel.js')).loadModel('Macropad 2 Assembly'));
  for (const n of [1, 2, 3, 4, 5]) {
    const on = await tsukiyo(`Macropad ${n} Assembly`);
    assert(on.attached && on.inlay && on.originalsHidden, `Module ${n} wears Tsukiyo: ${JSON.stringify(on)}`);
    assert.equal(on.themedControls, on.controls, `every control of Module ${n} has its Tsukiyo part`);
    assert.equal(on.faceplate, '161616', `Module ${n} faceplate is Tsukiyo black`);
  }
  const six = await tsukiyo('Macropad 6 Assembly');
  assert(!six.attached && !six.parts && six.originalsShown, 'Module 6 keeps its stock parts');
  assert(await normal.locator('#faceplate-color-trigger').isDisabled(), 'the faceplate colour comes from the theme');
  await normal.keyboard.press('Shift+ArrowDown');
  assert.equal((await tsukiyo('Macropad 2 Assembly')).faceplate, '161616', 'arrow keys leave themed colours alone');

  await normal.locator('#settings-toggle').click();
  await normal.locator('#settings-tab-appearance').click();
  await normal.locator('#setting-tsukiyo-theme').uncheck();
  await normal.waitForFunction(async () => !(await import('/src/models/carousel.js')).loadedModels.get('Macropad 2 Assembly').tsukiyo.attached);
  const off = await tsukiyo('Macropad 2 Assembly');
  assert(!off.inlay && off.originalsShown && off.themedControls === 0, `Off brings the stock parts back: ${JSON.stringify(off)}`);
  assert.notEqual(off.faceplate, '161616', 'Off restores the saved faceplate colour');
  assert.equal(await normal.locator('#faceplate-color-trigger').isDisabled(), false);
  assert.equal(await normal.evaluate(() => localStorage.getItem('macropad-tsukiyo-theme')), 'false');
  await normal.reload();
  await waitForViewer();
  assert.equal(await normal.locator('#setting-tsukiyo-theme').isChecked(), false);
  assert.equal((await tsukiyo('Macropad 1 Assembly')).attached, false, 'the off choice is remembered');
  await normal.locator('#settings-toggle').click();
  await normal.locator('#settings-tab-appearance').click();
  await normal.locator('#setting-tsukiyo-theme').check();
  await normal.waitForFunction(async () => (await import('/src/models/carousel.js')).loadedModels.get('Macropad 1 Assembly')?.tsukiyo?.attached);
  await normal.keyboard.press('Escape');
  console.log('PASS the Tsukiyo theme dresses Modules 1–5 by default, leaves the rest, and its Settings switch takes it off and on');

  const simpsons = (id) => normal.evaluate(async (id) => {
    const { partStates } = await import('/src/models/interactive-parts.js');
    const record = await (await import('/src/models/preload.js')).ensureModelReady(id);
    const nodes = [...record.interactiveNodes.values()];
    const replaced = nodes.flatMap((node) => partStates.get(node).meshes)
      .flatMap((mesh) => [mesh.material].flat()).filter((mat) => mat.name === 'Resin Printer Black');
    const faceplate = record.layerEntries.faceplate[0].materials[0].color.getHexString();
    return {
      attached: Boolean(record.simpsons?.attached),
      tsukiyoAttached: Boolean(record.tsukiyo?.attached),
      parts: record.simpsons?.parts.length || 0,
      inlay: Boolean(record.root.getObjectByName('Layer_Faceplate_simpsons_inlay')?.parent),
      themedControls: nodes.filter((node) => node.children.some((child) => child.name.includes('_simpsons_'))).length,
      controls: nodes.length,
      originalsHidden: replaced.length > 0 && replaced.every((mat) => !mat.visible),
      faceplate,
    };
  }, id);
  await normal.locator('#settings-toggle').click();
  await normal.locator('#settings-tab-appearance').click();
  await normal.locator('#setting-simpsons-theme').check();
  assert.equal(await normal.locator('#setting-tsukiyo-theme').isChecked(), false, 'Simpsons turns Tsukiyo off');
  await normal.waitForFunction(async () => (await import('/src/models/carousel.js')).loadedModels.get('Macropad 1 Assembly')?.simpsons?.attached);
  await normal.keyboard.press('Escape');
  const expectedPlates = { 1: '7e5299', 2: '7a4924', 3: '62c7fa', 4: '7a4924', 5: '161616' };
  for (const n of [1, 2, 3, 4, 5]) {
    const on = await simpsons(`Macropad ${n} Assembly`);
    assert(on.attached && !on.tsukiyoAttached && on.inlay && on.originalsHidden, `Module ${n} wears Simpsons: ${JSON.stringify(on)}`);
    assert.equal(on.themedControls, on.controls, `every control of Module ${n} has its Simpsons 3D part`);
    assert.equal(on.faceplate, expectedPlates[n], `Module ${n} faceplate has its Simpsons colour`);
  }
  const sixSimpsons = await simpsons('Macropad 6 Assembly');
  assert(!sixSimpsons.attached && !sixSimpsons.parts, 'Module 6 stays untouched under Simpsons');
  assert(await normal.locator('#faceplate-color-trigger').isDisabled(), 'colour picker rests while Simpsons is on');
  await normal.reload();
  await waitForViewer();
  assert.equal(await normal.locator('#setting-simpsons-theme').isChecked(), true);
  assert.equal(await normal.locator('#setting-tsukiyo-theme').isChecked(), false);
  await normal.waitForFunction(async () => (await import('/src/models/carousel.js')).loadedModels.get('Macropad 1 Assembly')?.simpsons?.attached);
  await normal.locator('#settings-toggle').click();
  await normal.locator('#settings-tab-appearance').click();
  await normal.locator('#setting-tsukiyo-theme').check();
  assert.equal(await normal.locator('#setting-simpsons-theme').isChecked(), false, 'Tsukiyo turns Simpsons off');
  await normal.waitForFunction(async () => {
    const rec = (await import('/src/models/carousel.js')).loadedModels.get('Macropad 1 Assembly');
    return Boolean(rec?.tsukiyo?.attached && !rec?.simpsons?.attached);
  });
  await normal.keyboard.press('Escape');
  console.log('PASS the Simpsons theme swaps real 3D parts on Modules 1–5, toggles cleanly with Tsukiyo, and persists');
  await normal.setViewportSize({ width: 400, height: 500 });
  await normal.locator('#settings-toggle').click();
  await normal.locator('#settings-tab-developer').click();
  await normal.locator('#setting-debug-mode-help-trigger').focus();
  await normal.waitForFunction(() => document.querySelector('#setting-debug-mode-help').classList.contains('is-visible'));
  const helpBounds = await normal.locator('#setting-debug-mode-help').boundingBox();
  assert(helpBounds && helpBounds.x >= 16 && helpBounds.y >= 16 && helpBounds.x + helpBounds.width <= 384 && helpBounds.y + helpBounds.height <= 484);
  assert(await normal.locator('.settings-switch').evaluateAll((inputs) => inputs.every((input) => {
    const help = document.getElementById(input.getAttribute('aria-describedby'));
    return help?.getAttribute('role') === 'tooltip' && help.textContent.length < 100;
  })));
  await normal.keyboard.press('Escape');
  assert.equal(await normal.locator('.settings-help-tooltip:not([hidden])').count(), 0);
  await normal.keyboard.press('Escape');
  console.log('PASS concise Settings help works on hover/focus without Debug mode and fits mobile screens');

  await normal.close();
  assert.deepEqual(errors, []);
  await page.close();
} finally {
  await browser.close();
  await server.close();
}
