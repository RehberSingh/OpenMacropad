// Run after `npx playwright install chromium`. Uses an isolated non-HMR server.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { host: '127.0.0.1', port: 0, open: false, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chromium' });
const errors = [];
let page;
async function check(name, callback) { await callback(); console.log(`PASS ${name}`); }
async function ready(target = page) {
  await target.waitForFunction(() => window.__macropad?.modelId, null, { timeout: 90000 });
}
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${url}/?debug`);
  await ready();
  await page.waitForFunction(() => !document.querySelector('#hub-toggle').disabled, null, { timeout: 90000 });
  console.log('PASS real-asset startup');
  await check('carousel ownership during exploded navigation', async () => {
    await page.evaluate(async () => {
      const c = await import('/src/models/carousel.js');
      const e = await import('/src/models/explode.js');
      const { state } = await import('/src/state.js');
      window.__transitionSettled = () => !state.activeTransitionTween;
      e.setRecordExploded(c.loadedModels.get(c.currentModelId), true, true);
      await new Promise((r) => setTimeout(r, 100));
      const first = c.loadModel('Macropad 2 Assembly');
      const last = c.loadModel('Macropad 3 Assembly');
      await Promise.all([first, last]);
    });
    await page.waitForFunction(() => window.__transitionSettled(), null, { timeout: 15000 });
    await page.evaluate(() => { delete window.__transitionSettled; });
    const result = await page.evaluate(async () => {
      const c = await import('/src/models/carousel.js');
      return { id: c.currentModelId, visible: [...c.loadedModels.values()].filter((r) => r.holder.visible).map((r) => r.id) };
    });
    assert.equal(result.id, 'Macropad 3 Assembly');
    assert.deepEqual(result.visible, [result.id]);
  });
  await check('cancelled swipe and repeated/native shortcuts do not act', async () => {
    const id = await page.evaluate(() => window.__macropad.modelId);
    const client = await page.context().newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 1200, y: 850, id: 1 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 1000, y: 850, id: 1 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await client.detach();
    assert(await page.evaluate(async (id) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true }));
      return window.__macropad.modelId === id && !(await import('/src/state.js')).state.hubConnected;
    }, id));
  });
  await check('a second touch transfers a part gesture to camera pinch', async () => {
    const point = await page.evaluate(async () => {
      const c = await import('/src/models/carousel.js');
      const { partStates } = await import('/src/models/interactive-parts.js');
      const { projectNodeToScreen } = await import('/src/core/util.js');
      const { pickAt } = await import('/src/ui/hover.js');
      for (const node of c.loadedModels.get(c.currentModelId).interactiveNodes.values()) {
        if (partStates.get(node).definition.type !== 'pot') continue;
        const point = projectNodeToScreen(node);
        for (const dx of [12, -12, 6, -6]) {
          if (pickAt(point.x + dx, point.y)?.meta.node === node) return { x: point.x + dx, y: point.y };
        }
      }
    });
    assert(point, 'Find a visible potentiometer');
    const client = await page.context().newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1 }] });
    assert.equal(await page.evaluate(() => window.__macropad.controls.enabled), false);
    const before = await page.evaluate(() => window.__macropad.camera.position.distanceTo(window.__macropad.controls.target));
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1 }, { x: 1000, y: 800, id: 2 }] });
    assert.equal(await page.evaluate(() => window.__macropad.controls.enabled), true);
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x - 30, y: point.y, id: 1 }, { x: 1100, y: 850, id: 2 }] });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const after = await page.evaluate(() => window.__macropad.camera.position.distanceTo(window.__macropad.controls.target));
    assert.notEqual(after, before);
    assert(await page.evaluate(async () => !(await import('/src/interaction/gestures.js')).gestures.size));
    await client.detach();
  });
  await check('modal contains focus and restores it after Escape', async () => {
    await page.locator('#settings-toggle').click();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      assert(await page.evaluate(() => document.querySelector('#settings').contains(document.activeElement)));
    }
    await page.keyboard.press('Escape');
    assert(await page.locator('#settings-toggle').evaluate((el) => el === document.activeElement));
  });
  await check('character shortcuts can be disabled without disabling native controls', async () => {
    await page.locator('#settings-toggle').click();
    await page.locator('#setting-shortcuts').uncheck();
    await page.keyboard.press('Escape');
    const before = await page.locator('html').getAttribute('data-theme');
    await page.keyboard.press('d');
    assert.equal(await page.locator('html').getAttribute('data-theme'), before);
  });
  await check('scrubber consumes arrows and recovers from blur', async () => {
    await page.locator('#explode-toggle').click();
    await page.waitForTimeout(900);
    const before = await page.evaluate(async () => ({ id: window.__macropad.modelId, colors: JSON.stringify((await import('/src/colors/filaments.js')).customFilamentColors) }));
    await page.locator('#explode-scrubber').focus();
    await page.keyboard.press('ArrowDown');
    const after = await page.evaluate(async () => ({ id: window.__macropad.modelId, colors: JSON.stringify((await import('/src/colors/filaments.js')).customFilamentColors) }));
    assert.deepEqual(after, before);
    const box = await page.locator('#explode-scrubber').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.mouse.up();
    assert(await page.evaluate(() => window.__macropad.controls.enabled && !document.querySelector('#explode-scrubber').classList.contains('dragging')));
    await page.locator('#explode-toggle').click();
    await page.waitForTimeout(900);
  });
  await check('preview restores outgoing color', async () => {
    assert(await page.evaluate(async () => {
      const c = await import('/src/models/carousel.js');
      const a = await import('/src/colors/arc-picker.js');
      const old = c.loadedModels.get(c.currentModelId);
      const material = old.layerEntries.baseCase[0].materials[0];
      const before = material.color.getHex();
      a.setColorArcOpen(a.colorArcs[0], true);
      const swatch = a.colorArcs[0].swatches.find((el) => el.dataset.color === 'Lemon Yellow');
      swatch.dispatchEvent(new Event('pointerenter'));
      await new Promise((r) => setTimeout(r, 150));
      await c.loadModel('Macropad 1 Assembly');
      return material.color.getHex() === before;
    }));
  });
  await check('hub interruptions reconcile attached module visibility', async () => {
    await page.evaluate(async () => {
      const { setHubConnected } = await import('/src/hub/connect.js');
      setHubConnected(true);
    });
    await page.waitForTimeout(1800);
    await page.evaluate(async () => {
      const { setHubModuleAttached } = await import('/src/hub/attach.js');
      setHubModuleAttached('Macropad 2 Assembly', false);
    });
    await page.waitForTimeout(200);
    await page.evaluate(async () => {
      const { setHubModuleAttached } = await import('/src/hub/attach.js');
      setHubModuleAttached('Macropad 2 Assembly', true);
      (await import('/src/hub/connect.js')).setHubConnected(false);
      window.__hubState = (await import('/src/state.js')).state;
    });
    // Modules leave one after another, so the exit takes longer with more of them
    await page.waitForFunction(() => !window.__hubState.hubTimeline, null, { timeout: 15000 });
    await page.evaluate(() => { delete window.__hubState; });
    assert(await page.evaluate(async () => {
      const c = await import('/src/models/carousel.js');
      return [...c.loadedModels.values()].filter((r) => r.holder.visible).length === 1
        && c.loadedModels.get(c.currentModelId).holder.visible;
    }));
  });
  await check('theme switches update hub tabletop color and opacity', async () => {
    await page.evaluate(async () => {
      const { applyStudioTheme } = await import('/src/core/theme.js');
      const { setHubConnected } = await import('/src/hub/connect.js');
      applyStudioTheme(false, false);
      setHubConnected(true);
      window.__hubState = (await import('/src/state.js')).state;
    });
    await page.waitForFunction(() => !window.__hubState.hubTimeline, null, { timeout: 15000 });
    await page.locator('#theme-toggle').click();
    await page.waitForTimeout(550);
    const darkTable = await page.evaluate(async () => {
      const { hubTable } = await import('/src/hub/stage.js');
      return { hex: hubTable.material.color.getHex(), opacity: Number(hubTable.material.opacity.toFixed(2)), visible: hubTable.visible };
    });
    assert.deepEqual(darkTable, { hex: 0x2a2a31, opacity: 0.62, visible: true });
    await page.locator('#theme-toggle').click();
    await page.waitForTimeout(550);
    const lightTable = await page.evaluate(async () => {
      const { hubTable } = await import('/src/hub/stage.js');
      return { hex: hubTable.material.color.getHex(), opacity: Number(hubTable.material.opacity.toFixed(2)), visible: hubTable.visible };
    });
    assert.deepEqual(lightTable, { hex: 0xdcd8ce, opacity: 0.55, visible: true });
    await page.evaluate(async () => (await import('/src/hub/connect.js')).setHubConnected(false));
    await page.waitForFunction(() => !window.__hubState.hubTimeline, null, { timeout: 15000 });
    await page.evaluate(() => { delete window.__hubState; });
  });
  await check('audio graphs clean up after their last scheduled source', async () => {
    await page.locator('#theme-toggle').click();
    await page.evaluate(async () => (await import('/src/audio/ui.js')).playModuleTransitionSound(1, 0.1));
    await page.waitForTimeout(4500);
    assert.deepEqual(await page.evaluate(async () => (await import('/src/audio/engine.js')).audioResources), { sources: 0, panners: 0 });
  });
  await check('reduced motion freezes decorative bobbing', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForTimeout(100);
    const a = await page.evaluate(() => window.__macropad.model.children[0].position.y);
    await page.waitForTimeout(200);
    const b = await page.evaluate(() => window.__macropad.model.children[0].position.y);
    assert.equal(a, b);
  });
  await check('short viewports expose a reachable scrollable palette', async () => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.waitForTimeout(100);
    assert(await page.locator('body').evaluate((el) => el.classList.contains('compact-colors')));
    await page.locator('#color-toggle').click();
    assert(await page.locator('#color-dropdown').isVisible());
  });
  await check('module navigation uses local arrow keys and roving focus', async () => {
    await page.locator('#color-toggle').click();
    const active = page.locator('.module-dot[tabindex="0"]');
    await active.focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.module-dot[tabindex="0"]').count(), 1);
    assert(await page.locator('.module-dot[tabindex="0"]').evaluate((el) => el === document.activeElement));
  });
  await check('context loss restores the generated environment', async () => {
    await page.evaluate(() => window.__macropad.renderer.forceContextLoss());
    await page.waitForFunction(() => !document.querySelector('.graphics-status').hidden);
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__macropad.renderer.forceContextRestore());
    await page.waitForFunction(() => document.querySelector('.graphics-status').hidden, null, { timeout: 30000 });
    assert(await page.evaluate(() => !!window.__macropad.scene.environment));
  });
  await page.close();
  await check('blocked storage still permits startup', async () => {
    const denied = await browser.newPage({ reducedMotion: 'reduce' });
    await denied.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Denied', 'SecurityError'); } }));
    await denied.goto(`${url}/?debug`);
    await ready(denied);
    await denied.close();
  });
  await check('unrelated slow/failed models do not block requested module', async () => {
    const isolated = await browser.newPage({ reducedMotion: 'reduce' });
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    await isolated.route('**/*.glb', async (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname);
      if (path.endsWith('/Macropad 2 Assembly.glb')) await gate;
      if (path.endsWith('/Macropad 5 Assembly.glb')) await route.abort();
      else await route.continue();
    });
    await isolated.goto(`${url}/?debug`);
    await ready(isolated);
    assert.equal(await isolated.evaluate(() => window.__macropad.modelId), 'Macropad 1 Assembly');
    release();
    await isolated.waitForFunction(() => !document.querySelector('#error-display').hidden, null, { timeout: 90000 });
    assert.equal(await isolated.evaluate(() => window.__macropad.modelId), 'Macropad 1 Assembly');
    await isolated.close();
  });
  await check('two-digit module links open that module, not module 1', async () => {
    const linked = await browser.newPage({ reducedMotion: 'reduce' });
    await linked.goto(`${url}/?debug#module-11-exploded`);
    await ready(linked);
    assert.equal(await linked.evaluate(() => window.__macropad.modelId), 'Macropad 11 Assembly');
    await linked.close();
  });
  await check('fifth-module colors survive reload and manifest reorder', async () => {
    const dynamic = await browser.newPage({ reducedMotion: 'reduce' });
    let reordered = false;
    await dynamic.route('**/manifest.json', async (route) => {
      const response = await route.fetch();
      const manifest = await response.json();
      const extra = { ...manifest.modules[0], id: 'Extra Assembly', name: 'Extra', slug: 'extra' };
      manifest.modules.push(extra);
      if (reordered) manifest.modules = [extra, ...manifest.modules.slice(0, -1)];
      await route.fulfill({ json: manifest });
    });
    await dynamic.goto(`${url}/?debug#extra`);
    await ready(dynamic);
    await dynamic.evaluate(async () => (await import('/src/colors/filaments.js')).applyFilamentColor('baseCase', 'Lemon Yellow', false));
    reordered = true;
    await dynamic.reload();
    await ready(dynamic);
    assert.equal(await dynamic.evaluate(async () => {
      const c = await import('/src/models/carousel.js');
      return (await import('/src/colors/filaments.js')).customFilamentColors[c.currentModelIndex].baseCase;
    }), 'Lemon Yellow');
    await dynamic.close();
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
