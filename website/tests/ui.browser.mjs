import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { port: 0, open: false, hmr: false }, logLevel: 'error' });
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
  assert.equal(await normal.locator('#highlight-toggle').count(), 0);
  assert.equal(await normal.locator('#setting-highlights').isChecked(), true);
  await normal.locator('#setting-highlights').uncheck();
  await normal.locator('#setting-highlights').check();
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
  assert(await normal.evaluate(() => window.__macropad.scene.children.some((node) => node.name === 'debug-axes')));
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
  console.log('PASS Debug mode gates model tooltips and removes controls, guides and diagnostics when disabled');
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
  await normal.close();
  assert.deepEqual(errors, []);
  await page.close();
} finally {
  await browser.close();
  await server.close();
}
