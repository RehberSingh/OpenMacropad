// The module browser: open, sort, filter, keyboard, pick a module, remember
// the sort. Run: npm run test:browse   (UI_CAPTURE_DIR=… saves screenshots)
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const errors = [];
const shots = process.env.UI_CAPTURE_DIR;
if (shots) await mkdir(shots, { recursive: true });
const shoot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);

const ready = (page) => page.waitForFunction(
  () => document.querySelector('#canvas-container.ready') && document.querySelector('#loading.hidden'),
  null,
  { timeout: 90000 },
);
const cardNames = (page) => page.locator('#module-browser .mb-card[data-index] .mb-card-name').allTextContents();
const count = (page) => page.locator('.module-browser-count').textContent();

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}/#module-4`);
  await ready(page);

  await page.locator('.module-dot-browse').click();
  await page.locator('#module-browser.open').waitFor();
  assert.equal(await page.locator('#module-browser .mb-card').count(), 17, 'sixteen modules and Build your own');
  assert.equal(await count(page), '16 modules');
  assert.equal(await page.locator('.mb-card[aria-current] .mb-card-name').textContent(), 'Macropad 4');
  await page.waitForFunction(() => document.activeElement.querySelector('.mb-card-name')?.textContent === 'Macropad 4', null, { timeout: 2000 });
  assert(await page.locator('#bottom-nav').evaluate((el) => el.closest('[inert]') || el.inert), 'the viewer behind is inert');
  console.log('PASS opens from the dots with every module and the one on screen focused');

  await page.getByRole('radio', { name: 'Faders' }).click();
  assert.deepEqual((await cardNames(page)).slice(0, 4), ['Macropad 5', 'Macropad 12', 'Macropad 9', 'Macropad 10']);
  assert.equal(await page.locator('.mb-card').first().locator('.mb-card-aside').textContent(), '3 faders');
  await page.getByRole('button', { name: 'Pots', exact: true }).click();
  assert.equal(await count(page), '7 of 16 have pots');
  assert.deepEqual((await cardNames(page)).slice(0, 7), ['Macropad 9', 'Macropad 16', 'Macropad 8', 'Macropad 3', 'Macropad 6', 'Macropad 13', 'Macropad 15']);
  assert.equal(await page.locator('.mb-item.mb-dim').count(), 9);
  await shoot(page, 'browser-light');
  await page.getByRole('button', { name: 'Faders', exact: true }).click();
  assert.equal(await count(page), '3 of 16 have pots and faders');
  await page.getByRole('button', { name: 'Clear' }).click();
  assert.equal(await count(page), '16 modules');
  assert.equal(await page.locator('.mb-item.mb-dim').count(), 0);
  console.log('PASS sorts by faders and filters by pots, then faders, then clears');

  await page.keyboard.press('Escape');
  await page.locator('#module-browser:not(.open)').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.className), 'module-dot-browse', 'focus goes back to the button');
  await page.locator('#info-toggle').focus();
  await page.keyboard.press('g');
  await page.locator('#module-browser.open').waitFor();
  await page.waitForFunction(() => document.activeElement.matches('.mb-card[aria-current]'));
  // Grid of 5 columns at this width: Macropad 4 is first on the second row by faders (5, 12, 9, 10, 11, 14, 16, 4…)
  await page.keyboard.press('ArrowUp');
  const up = await page.evaluate(() => document.activeElement.querySelector('.mb-card-name')?.textContent);
  await page.keyboard.press('ArrowRight');
  const right = await page.evaluate(() => document.activeElement.querySelector('.mb-card-name')?.textContent);
  const order = await cardNames(page);
  const columns = await page.locator('.module-browser-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  assert.equal(order.indexOf(up), order.indexOf('Macropad 4') - columns);
  assert.equal(order.indexOf(right), order.indexOf(up) + 1);
  assert.equal(await page.evaluate(() => location.hash), '#module-4', 'arrows in the browser leave the carousel alone');
  console.log('PASS G opens it, Escape closes it, arrows move between cards');

  await page.locator('.mb-card', { hasText: 'Macropad 9' }).click();
  await page.locator('#module-browser:not(.open)').waitFor();
  await page.waitForFunction(() => location.hash === '#module-9' && window.__macropad?.modelId !== 'Macropad 4 Assembly', null, { timeout: 30000 });
  console.log('PASS picking a card loads that module');

  await page.reload();
  await ready(page);
  await page.keyboard.press('g');
  await page.locator('#module-browser.open').waitFor();
  assert.equal(await page.getByRole('radio', { name: 'Faders' }).getAttribute('aria-checked'), 'true', 'the sort is remembered');
  await page.evaluate(async () => (await import('/src/core/theme.js')).applyStudioTheme(true, false));
  await shoot(page, 'browser-dark');
  console.log('PASS remembers the sort after a reload');

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', isMobile: true, hasTouch: true });
  phone.on('pageerror', (error) => errors.push(error.message));
  // One module of the person's own, with empty sockets
  await phone.addInitScript(() => localStorage.setItem('macropad-custom-modules', JSON.stringify([{
    id: 'test1', name: 'Desk dial', rows: [['encoder', null, null, 'encoder'], ['fader'], ['key', 'key', 'key', 'key'], [null, null, null, null]],
  }])));
  await phone.goto(`${url}/`);
  await ready(phone);
  await phone.locator('.module-dot-browse').tap();
  await phone.locator('#module-browser.open').waitFor();
  assert.equal(await count(phone), '17 modules · 1 of yours');
  const mine = phone.locator('.mb-card', { hasText: 'Desk dial' });
  assert.equal(await mine.locator('.mb-card-tag').textContent(), 'Yours');
  assert.equal(await mine.getAttribute('aria-label'), 'Desk dial: 4 keys, 2 encoders, 1 fader');
  assert.equal(await mine.locator('.sk-empty').count(), 6);
  const dialog = await phone.locator('.module-browser-dialog').boundingBox();
  assert(dialog.x >= 0 && dialog.x + dialog.width <= 390, 'the dialog fits the phone');
  assert.equal(await phone.locator('.module-browser-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length), 2);
  const scroll = phone.locator('.module-browser-scroll');
  assert(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight), 'the grid scrolls');
  await shoot(phone, 'browser-phone');
  console.log('PASS fits a phone in two columns, with your own modules marked');

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
