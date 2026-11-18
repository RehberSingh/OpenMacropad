// The Layout Studio in a real browser: dragging parts like the original
// studio, saving a layout as a module in the carousel, owl keycaps, editing
// and deleting. Run with `npm run test:studio`.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const pass = (text) => console.log(`PASS ${text}`);

const ROWS = [['key', 'key', 'key', 'key'], [null, null, null, null], [null, null, null, null], [null, null, null, null]];

async function open(page, hash = '') {
  await page.goto(`${url}/?debug${hash}`);
  // Only the hash changed: load the page again to read what was saved
  if (hash) await page.reload();
  await page.waitForFunction(() => window.__macropad?.modelId, null, { timeout: 120000 });
}
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 24; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / 24, from.y + ((to.y - from.y) * i) / 24);
    await page.waitForTimeout(20);
  }
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(900);
}
const center = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
const card = async (page, type) => center(await page.locator(`.part-card[data-type="${type}"]`).boundingBox());
const rows = (page) => page.evaluate(() => window.__studio.doc.rows);
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('macropad-custom-modules') || '[]'));
// A socket on screen, aimed where the held point of a carried part is: the
// studio picks the socket the part would drop into from there.
const socket = (page, row, col, type = 'key', height = 0.014) =>
  page.evaluate(([r, c, t, h]) => {
    const s = window.__studio.studio;
    const v = s.socketFor(t, r, c);
    v.y = h;
    s.scene.updateMatrixWorld();
    s.root.localToWorld(v).project(s.camera);
    const b = s.canvas.getBoundingClientRect();
    return { x: b.left + ((v.x + 1) / 2) * b.width, y: b.top + ((1 - v.y) / 2) * b.height };
  }, [row, col, type, height]);
// Whether each key on the module on screen wears the owl keycap.
const owlKeys = (page) =>
  page.evaluate(async () => {
    const { currentModelId, loadedModels } = await import('/src/models/carousel.js');
    const { partStates } = await import('/src/models/interactive-parts.js');
    return [...loadedModels.get(currentModelId).interactiveNodes.values()]
      .map((node) => partStates.get(node).definition)
      .filter((d) => d.type === 'key')
      .map((d) => Boolean(d.owl));
  });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  await page.evaluate(() => localStorage.removeItem('macropad-custom-modules'));

  // Drag and drop, as in the original studio
  await page.keyboard.press('b');
  await page.waitForSelector('#studio.ready', { timeout: 120000 });
  assert(await page.evaluate(() => document.body.classList.contains('studio-open')));
  const opened = await page.evaluate(() => ({ on: window.__studio.studio.caseOn, base: window.__studio.studio.caseModel.visible, plate: window.__studio.studio.plate.model.visible }));
  assert.deepEqual(opened, { on: false, base: false, plate: false });
  pass('the studio opens with the base and faceplate off');
  await page.click('#studio-clear').catch(() => {});
  await page.waitForTimeout(600);
  await drag(page, await card(page, 'key'), await socket(page, 1, 1));
  assert.equal((await rows(page))[1][1], 'key');
  pass('a switch dragged from the tray drops into its socket');
  await drag(page, await socket(page, 1, 1, 'key', 0.012), await socket(page, 1, 3, 'key', 0.012));
  const moved = await rows(page);
  assert.deepEqual(moved[1], [null, null, null, 'key']);
  pass('a placed part moves to another socket');
  await drag(page, await card(page, 'encoder'), await socket(page, 1, 0));
  assert.deepEqual(await rows(page), moved);
  pass('an encoder is refused outside the top row');
  await drag(page, await card(page, 'fader'), await socket(page, 2, 0, 'fader', 0.008));
  assert.deepEqual((await rows(page))[2], ['fader']);
  pass('a fader takes a whole row');
  await drag(page, await socket(page, 1, 3, 'key', 0.012), { x: 1300, y: 140 });
  assert.equal((await rows(page))[1][3], null);
  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(500);
  assert.equal((await rows(page))[1][3], 'key');
  pass('thrown off the board removes it, and undo puts it back');
  assert.equal(await page.evaluate(() => window.__studio.studio.owl), false);
  pass('keys default to stock keycaps');

  // Save as a module: it joins the carousel
  await page.fill('#studio-title', 'Test pad');
  await page.press('#studio-title', 'Enter');
  await page.click('#studio-save');
  await page.waitForFunction(() => !document.body.classList.contains('studio-open'));
  await page.waitForFunction(() => window.__macropad.modelId?.startsWith('custom-'), null, { timeout: 30000 });
  assert.deepEqual((await saved(page)).map((m) => m.name), ['Test pad']);
  const closed = await page.evaluate(() => ({ on: window.__studio.studio.caseOn, base: window.__studio.studio.base.p, plate: window.__studio.studio.plate.p }));
  // Headless frames are slow; the save gives the plate 1.5 s to seat.
  assert(closed.on && closed.base === 1 && closed.plate > 0.95, JSON.stringify(closed));
  pass('saving puts the base and faceplate on before it goes');
  assert.equal(await page.locator('.module-dot.custom').count(), 1);
  assert.deepEqual(await owlKeys(page), [false]);
  pass('Add to my modules shows it in the carousel with stock keycaps');

  // Owl keycaps: only custom modules wear them, and only when switched on
  await page.click('#settings-toggle');
  await page.click('#settings-tab-studio');
  await page.click('#setting-owl-keycaps');
  await page.keyboard.press('Escape');
  await page.waitForFunction(async () => {
    const { currentModelId, loadedModels } = await import('/src/models/carousel.js');
    return loadedModels.get(currentModelId)?.holder.visible;
  });
  assert.deepEqual(await owlKeys(page), [true]);
  const shippedOwl = await page.evaluate(async () => {
    const { loadedModels } = await import('/src/models/carousel.js');
    const { partStates } = await import('/src/models/interactive-parts.js');
    return [...loadedModels.values()].some((r) => !r.id.startsWith('custom-') && [...r.interactiveNodes.values()].some((n) => partStates.get(n).definition.owl));
  });
  assert.equal(shippedOwl, false);
  pass('Owl keycaps puts owl caps on custom modules only');

  // Delete from the info pane: it asks once more
  await page.keyboard.press('i');
  await page.waitForTimeout(500);
  assert(await page.locator('#info-custom-actions').isVisible());
  await page.click('#info-custom-delete');
  assert.match(await page.locator('#info-custom-delete').textContent(), /again/);
  await page.click('#info-custom-delete');
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('.module-dot.custom').count(), 0);
  assert.deepEqual(await saved(page), []);
  assert(!(await page.evaluate(() => window.__macropad.modelId)).startsWith('custom-'));
  pass('Delete module takes it out of the carousel');
  await page.close();

  // Edit a saved module, then delete it from the studio and undo
  const edit = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  edit.on('pageerror', (error) => errors.push(error.message));
  await open(edit);
  await edit.evaluate((rows) => {
    localStorage.setItem('macropad-custom-modules', JSON.stringify([{ id: 'abc1', name: 'Edit me', rows }]));
    localStorage.setItem('macropad-owl-keycaps', 'false');
  }, ROWS);
  await open(edit, '#custom-abc1');
  await edit.waitForFunction(() => window.__macropad.modelId === 'custom-abc1');
  pass('a custom module opens from its URL');
  await edit.keyboard.press('i');
  await edit.waitForTimeout(500);
  await edit.click('#info-custom-edit');
  await edit.waitForSelector('#studio.ready', { timeout: 120000 });
  await edit.waitForTimeout(500);
  assert.equal(await edit.inputValue('#studio-title'), 'Edit me');
  assert.equal(await edit.textContent('#studio-save'), 'Save changes');
  await edit.focus('#studio-viewport');
  await edit.keyboard.press('ArrowDown');
  await edit.keyboard.press('1');
  await edit.keyboard.press('Enter');
  await edit.waitForTimeout(400);
  await edit.click('#studio-save');
  await edit.waitForFunction(() => !document.body.classList.contains('studio-open'));
  const after = await saved(edit);
  assert.equal(after.length, 1);
  assert.equal(after[0].id, 'abc1');
  assert.equal(after[0].rows[1][0], 'key');
  assert.equal(await edit.evaluate(async () => (await import('/src/models/manifest.js')).MODELS.find((m) => m.id === 'custom-abc1').detail), '5 keys');
  pass('Save changes updates the same module');
  await edit.keyboard.press('b');
  await edit.waitForSelector('body.studio-open');
  await edit.waitForTimeout(400);
  await edit.click('#studio-designs');
  await edit.hover('#studio-mine-grid .design-cell');
  await edit.click('#studio-mine-grid .design-delete');
  await edit.waitForTimeout(1500);
  assert.deepEqual(await saved(edit), []);
  await edit.click('#studio-toasts button');
  await edit.waitForTimeout(500);
  assert.equal((await saved(edit)).length, 1);
  assert.equal(await edit.locator('.module-dot.custom').count(), 1);
  pass('Your modules deletes with Undo');
  await edit.keyboard.press('Escape');
  await edit.waitForFunction(() => !document.body.classList.contains('studio-open'));
  pass('Escape goes back to the modules');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
