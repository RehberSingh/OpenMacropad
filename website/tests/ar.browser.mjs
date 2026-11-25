// The AR view on a phone (touch emulation, fake camera; no WebXR here, so the
// camera-feed table): the button, adding by tap, dragging up out of the
// carousel, joining, turning, dragging back to remove, and closing.
// Run with `npm run test:ar`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({
  headless: true,
  channel: 'chromium',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
const errors = [];
const pass = (text) => console.log(`PASS ${text}`);

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, permissions: ['camera'] });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  async function touchDrag(from, to, steps = 20) {
    await touch('touchStart', from.x, from.y);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
      await page.waitForTimeout(25);
    }
    await page.waitForTimeout(200);
    await touch('touchEnd');
    await page.waitForTimeout(900);
  }
  const pieces = () => page.evaluate(() => window.__ar.pieces.map(({ id, x, z, rot }) => ({ id, x, z, rot })));
  // A module's middle on screen
  const onScreen = (index) => page.evaluate((i) => {
    const { stage, pieces: list } = window.__ar;
    const v = stage.table.position.clone().set(list[i].x, 0.02, list[i].z);
    stage.table.localToWorld(v).project(stage.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }, index);

  await page.goto(url);
  await page.waitForSelector('#ar-toggle:not([hidden])', { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('hub-toggle')?.disabled, null, { timeout: 180000 });
  const presets = await page.locator('#camera-presets').boundingBox();
  const settings = await page.locator('#settings-toggle').boundingBox();
  assert.ok(presets.y >= settings.y + settings.height || presets.x >= settings.x + settings.width, 'camera views clear of the top-left buttons');
  pass('AR button shows on a phone, top row fits');

  await page.tap('#ar-toggle');
  await page.waitForFunction(() => document.body.classList.contains('ar-open') && document.querySelectorAll('.ar-card').length >= 16);
  assert.ok(await page.evaluate(() => document.querySelector('#ar-canvas canvas') !== null), 'the renderer draws inside the AR view');
  await page.waitForFunction(() => document.getElementById('ar').classList.contains('camera-live'), null, { timeout: 10000 });
  pass('AR opens over the camera feed with the module carousel');

  await page.tap('.ar-card >> nth=0');
  await page.waitForTimeout(1200);
  await page.tap('.ar-card >> nth=1');
  await page.waitForTimeout(1500);
  let list = await pieces();
  assert.equal(list.length, 2);
  assert.ok(Math.abs(list[1].x - list[0].x) < 0.1 && list[1].x > list[0].x, 'the second joins the right of the first');
  assert.match(await page.textContent('#ar-status-text'), /2 modules · all joined/);
  pass('tapping cards adds modules side by side, joined');

  // Up out of the carousel and onto the table, just off the left of the first module
  const first = await onScreen(0);
  const box = await page.locator('.ar-card >> nth=2').boundingBox();
  await touchDrag({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: Math.max(first.x - 150, 12), y: first.y - 10 });
  list = await pieces();
  assert.equal(list.length, 3, 'the dragged module was placed');
  // Same spacing as the pair already joined: case width plus the seam
  assert.ok(Math.abs((list[0].x - list[2].x) - (list[1].x - list[0].x)) < 1e-6, 'flush against the left of the first module');
  assert.match(await page.textContent('#ar-status-text'), /3 modules · all joined/);
  pass('dragging a card up places the module flush beside another');

  const second = await onScreen(1);
  await page.touchscreen.tap(second.x, second.y);
  await page.waitForSelector('#ar-selection:not([hidden])');
  await page.tap('#ar-rotate');
  await page.waitForTimeout(900);
  list = await pieces();
  assert.equal(list[1].rot, 1);
  assert.match(await page.textContent('#ar-status-text'), /all joined/);
  pass('a picked module turns a quarter and stays joined');

  await touchDrag(await onScreen(1), { x: 200, y: 800 });
  assert.equal((await pieces()).length, 2);
  assert.match(await page.textContent('#ar-toasts'), /Removed/);
  const undo = await page.locator('#ar-toasts button').boundingBox();
  await page.touchscreen.tap(undo.x + undo.width / 2, undo.y + undo.height / 2);
  await page.waitForTimeout(600);
  assert.equal((await pieces()).length, 3);
  pass('dragging a module back to the carousel removes it, with Undo');

  await page.tap('#ar-close');
  await page.waitForTimeout(600);
  assert.ok(await page.evaluate(() => document.getElementById('ar').hidden && document.querySelector('#canvas-container canvas') !== null));
  await page.reload();
  await page.waitForSelector('#ar-toggle:not([hidden])', { timeout: 60000 });
  await page.waitForFunction(() => !document.getElementById('hub-toggle')?.disabled, null, { timeout: 180000 });
  await page.tap('#ar-toggle');
  await page.waitForFunction(() => window.__ar.pieces.length === 3, null, { timeout: 20000 });
  pass('closing gives the viewer its canvas back; the table comes back next time');

  assert.deepEqual(errors, []);
  pass('no page errors');
} finally {
  await browser.close();
  await server.close();
}
