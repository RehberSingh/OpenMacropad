// The Hardware Downloads cards in the info pane download real files.
// Run: npm run test:downloads   (SHOT=file.png saves a screenshot)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
  await page.goto(`${url}/#module-14`);
  await page.locator('#info-toggle').click();
  await page.locator('#info-pane[aria-hidden="false"]').waitFor({ timeout: 30000 });
  await page.locator('#info-downloads-box').scrollIntoViewIfNeeded();
  const cards = page.locator('#info-downloads-grid .info-download-card');
  await cards.first().waitFor({ state: 'visible', timeout: 30000 });
  assert.equal(await cards.count(), 5);
  const links = page.locator('#info-downloads-grid a.info-download-btn');
  const expected = ['OpenMacropad-macropad-14-print-files.zip', 'OpenMacropad-macropad-14-parts.csv',
    'OpenMacropad-module-PCB.zip', 'OpenMacropad-hub.zip', 'OpenMacropad-all-hardware.zip'];
  for (let i = 0; i < expected.length; i++) {
    const [download] = await Promise.all([page.waitForEvent('download'), links.nth(i).click()]);
    assert.equal(download.suggestedFilename(), expected[i]);
    const bytes = readFileSync(await download.path());
    assert.ok(bytes.length > 1000, `${expected[i]} has content`);
    if (expected[i].endsWith('.zip')) assert.equal(bytes.readUInt32LE(0), 0x04034b50, `${expected[i]} is a zip`);
    else assert.match(bytes.toString(), /^Section,Item,Qty/);
  }
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  console.log('downloads: 5 cards, all five files downloaded');
} finally {
  await browser.close();
  await server.close();
}
