// Settings > Colors: keycap, knob and indicator colours per module, on the
// model and in the panel's sketch, saved across a reload, reset and Use on
// every module with Undo. Run: npm run test:colors   (UI_CAPTURE_DIR=… saves screenshots)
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
// The colour of each part's first material on the module on screen, as hex
const modelColors = (page) => page.evaluate(() => {
  const record = window.__macropad.record;
  const hex = (list) => (list?.[0] ? `#${list[0].color.getHexString()}` : null);
  return {
    keycaps: hex(record.keycapMaterials),
    knobs: hex(record.knobMaterials),
    faders: hex(record.faderMaterials),
    indicators: hex(record.indicatorMaterials),
    keyCount: record.keycapMaterials.length,
  };
});
const openColors = async (page) => {
  await page.locator('#settings-toggle').click();
  await page.locator('#settings.open').waitFor();
  await page.getByRole('tab', { name: 'Colors' }).click();
  await page.locator('#settings-panel-colors.active').waitFor();
};
const closeSettings = (page) => page.keyboard.press('Escape');

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}/?debug#module-4`);
  await ready(page);

  const before = await modelColors(page);
  assert.equal(before.keyCount, 8, 'Macropad 4 has eight keycaps to colour');
  await openColors(page);
  assert.equal(await page.locator('#cc-module').inputValue(), '3', 'the module on screen is picked');
  assert.deepEqual(await page.locator('.cc-part .settings-group-title').allTextContents(), ['Keycaps', 'Knobs and fader caps', 'Knob indicators']);
  assert(await page.locator('.cc-action[data-action="reset"]').isDisabled(), 'nothing to reset yet');
  console.log('PASS opens on the module on screen with a row per part it has');

  await page.getByRole('radiogroup', { name: 'Keycaps' }).getByRole('radio', { name: 'Scarlet Red' }).click();
  await page.getByRole('radiogroup', { name: 'Knobs and fader caps' }).getByRole('radio', { name: 'Sky Blue' }).click();
  await page.getByRole('radiogroup', { name: 'Knob indicators' }).getByRole('radio', { name: 'Lemon Yellow' }).click();
  await page.waitForTimeout(400);
  const after = await modelColors(page);
  assert.equal(after.keycaps, '#de4343');
  assert.equal(after.knobs, '#56b7e6');
  assert.equal(after.faders, '#56b7e6', 'fader caps take the knob colour');
  assert.equal(after.indicators, '#f7d959');
  assert.equal(await page.locator('.cc-part[data-part="keycaps"] .cc-current').textContent(), 'Scarlet Red');
  assert.match(await page.locator('.cc-preview').getAttribute('style'), /--cc-keycaps:#DE4343/);
  assert(!(await page.locator('.cc-action[data-action="reset"]').isDisabled()));
  await shoot(page, 'colors-light');
  console.log('PASS keycaps, knobs, fader caps and indicators change on the model and in the sketch');

  // Arrow keys choose along a row
  await page.getByRole('radiogroup', { name: 'Keycaps' }).getByRole('radio', { name: 'Scarlet Red' }).focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.cc-part[data-part="keycaps"] .cc-current').textContent(), 'Dark Red');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.color), 'Dark Red', 'focus follows the choice');
  console.log('PASS arrow keys move along the swatches and choose');

  // Another module keeps its own colours
  await page.locator('#cc-module').selectOption('0');
  assert.equal(await page.locator('.cc-part[data-part="keycaps"] .cc-current').textContent(), 'Charcoal');
  assert.deepEqual(await page.locator('.cc-part .settings-group-title').allTextContents(), ['Keycaps'], 'Macropad 1 has keys only');
  await page.getByRole('radio', { name: 'Grass Green' }).click();
  await page.locator('.cc-step[data-step="1"]').click();
  assert.equal(await page.locator('#cc-module').inputValue(), '1');
  await page.locator('.cc-step[data-step="-1"]').click();
  assert.equal(await page.locator('.cc-part[data-part="keycaps"] .cc-current').textContent(), 'Grass Green');
  console.log('PASS each module keeps its own colours; arrows step through modules');

  // Saved across a reload, and the model loads in them
  await closeSettings(page);
  await page.reload();
  await ready(page);
  assert.equal((await modelColors(page)).keycaps, '#bb3d43', 'Dark Red after the reload');
  await page.evaluate(() => window.__macropad.loadModel('Macropad 1 Assembly'));
  await page.waitForFunction(() => window.__macropad.modelId === 'Macropad 1 Assembly', null, { timeout: 30000 });
  assert.equal((await modelColors(page)).keycaps, '#61c680', 'Macropad 1 loads in Grass Green');
  console.log('PASS saved by module and worn when a module loads');

  // Use on every module, Undo, reset
  await openColors(page);
  assert.equal(await page.locator('#cc-module').inputValue(), '0');
  await page.locator('.cc-action[data-action="all"]').click();
  assert.match(await page.locator('.cc-status').textContent(), /Every module now wears Macropad 1/);
  await page.locator('#cc-module').selectOption('3');
  assert.equal(await page.locator('.cc-part[data-part="keycaps"] .cc-current').textContent(), 'Grass Green');
  assert.equal(await page.locator('.cc-part[data-part="indicators"] .cc-current').textContent(), 'Ivory White');
  await page.locator('.cc-undo').click();
  assert.equal(await page.locator('.cc-part[data-part="keycaps"] .cc-current').textContent(), 'Dark Red');
  assert.equal(await page.locator('.cc-part[data-part="indicators"] .cc-current').textContent(), 'Lemon Yellow');
  await page.locator('.cc-action[data-action="reset"]').click();
  assert.equal(await page.locator('.cc-part[data-part="keycaps"] .cc-current').textContent(), 'Charcoal');
  assert(await page.locator('.cc-action[data-action="reset"]').isDisabled());
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('macropad-control-colors')));
  assert.deepEqual(stored, { 'Macropad 1 Assembly': { keycaps: 'Grass Green' } });
  console.log('PASS Use on every module with Undo, and reset to default');

  // Back to the model's own materials
  await closeSettings(page);
  await page.evaluate(() => window.__macropad.loadModel('Macropad 4 Assembly'));
  await page.waitForFunction(() => window.__macropad.modelId === 'Macropad 4 Assembly', null, { timeout: 30000 });
  await page.waitForTimeout(400);
  assert.deepEqual(await modelColors(page), before, 'the default is the original material colour');
  console.log('PASS the default puts the original materials back');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.keyboard.press('d');
  await openColors(page);
  await shoot(page, 'colors-dark');

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  phone.on('pageerror', (error) => errors.push(error.message));
  await phone.goto(`${url}/#module-16`);
  await ready(phone);
  await openColors(phone);
  const overflow = await phone.evaluate(() => {
    const content = document.querySelector('.settings-content');
    return content.scrollWidth - content.clientWidth;
  });
  assert(overflow <= 1, `no sideways scroll on a phone (${overflow}px)`);
  await shoot(phone, 'colors-phone');
  console.log('PASS fits a phone');

  assert.deepEqual(errors, [], 'no page errors');
  console.log('All colors checks passed');
} finally {
  await browser.close();
  await server.close();
}
