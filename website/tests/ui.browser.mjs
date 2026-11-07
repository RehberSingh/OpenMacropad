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
  await page.mouse.move(194, 40);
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
  assert.deepEqual(errors, []);
  await page.close();
} finally {
  await browser.close();
  await server.close();
}
