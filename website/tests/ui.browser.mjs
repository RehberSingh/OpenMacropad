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
  assert.deepEqual(errors, []);
  await page.close();
} finally {
  await browser.close();
  await server.close();
}
