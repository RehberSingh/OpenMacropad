// Requested model first; other models prepare independently in the background.
import * as THREE from 'three';
import { DEFAULT_FILAMENT_COLORS, applyRecordFilamentColor, customFilamentColors, getColorByName } from '../colors/filaments.js';
import { applyRecordControlColors } from '../colors/control-materials.js';
import { frameModel } from '../core/camera.js';
import { camera, renderer, scene } from '../core/scene.js';
import { prewarmHubDust } from '../hub/snap.js';
import { activateModelRecord, loadedModels } from './carousel.js';
import { setRecordExploded } from './explode.js';
import { MODELS, parseUrlState, syncUrlHash } from './manifest.js';
import { prepareModelRecord } from './prepare.js';
import { applyTsukiyoTheme } from '../themes/tsukiyo.js';
import { composeCustomModule, finishCustomRecord } from './compose.js';
import { hardwareModels } from './custom.js';
import { state } from '../state.js';
import { setLoading, setLoadingProgress, showError } from '../ui/loading.js';
import { updateModelAvailability } from '../ui/nav.js';
import { hubToggleBtn } from '../core/dom.js';

const pending = new Map();

export function disposeModel(root) {
  const resources = new Set();
  root.traverse((object) => {
    if (object.geometry) resources.add(object.geometry);
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    mats.filter(Boolean).forEach((material) => {
      resources.add(material);
      Object.values(material).forEach((value) => { if (value?.isTexture) resources.add(value); });
    });
  });
  // Custom modules share the Layout Studio's geometry and textures.
  resources.forEach((resource) => { if (!resource.userData?.shared) resource.dispose(); });
}

export function ensureModelReady(id) {
  if (loadedModels.has(id)) return Promise.resolve(loadedModels.get(id));
  if (pending.has(id)) return pending.get(id);
  const index = MODELS.findIndex((entry) => entry.id === id);
  if (index < 0) return Promise.reject(new Error(`Unknown model: ${id}`));
  const entry = MODELS[index];
  state.modelLoadStatus.set(id, 'loading');
  updateModelAvailability();
  const task = (async () => {
    if (entry.custom) return prepareCustomModel(entry, index);
    const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
    const encoded = encodeURIComponent(id);
    const results = await Promise.allSettled([
      state.loader.loadAsync(`${base}${entry.assets?.glb || `models/${encoded}.glb`}`),
      fetch(`${base}${entry.assets?.parts || `models/${encoded}.json`}`).then((response) => {
        if (!response.ok) throw new Error(`Parts data missing for ${id} (${response.status})`);
        return response.json();
      }),
    ]);
    const [glb, parts] = results;
    if (results.some((result) => result.status === 'rejected')) {
      if (glb.status === 'fulfilled') disposeModel(glb.value.scene);
      throw new Error(`${id}: ${results.find((result) => result.status === 'rejected').reason}`);
    }
    return prepareRecord(id, index, glb.value.scene, parts.value);
  })().catch((error) => {
    state.modelLoadStatus.set(id, 'failed');
    throw error;
  }).finally(() => {
    pending.delete(id);
    state.modelsReady = hardwareModels().every((model) => loadedModels.has(model.id));
    if (hubToggleBtn) {
      hubToggleBtn.disabled = !state.modelsReady;
      hubToggleBtn.title = state.modelsReady ? 'Connect Raspberry Pi' : 'Hub needs all modules. Select an unavailable module to retry its load.';
    }
    updateModelAvailability();
  });
  pending.set(id, task);
  return task;
}

// A module someone built in the Layout Studio, composed from its parts.
async function prepareCustomModel(entry, index) {
  const { root, data } = await composeCustomModule(entry.rows, { name: entry.name, owl: state.owlKeycaps });
  const record = await prepareRecord(entry.id, index, root, data);
  finishCustomRecord(record);
  return record;
}

async function prepareRecord(id, index, model, parts) {
  const holder = new THREE.Group();
  holder.name = `${id}_holder`;
  holder.visible = false;
  holder.add(model);
  scene.add(holder);
  let record;
  try {
    record = prepareModelRecord(id, index, holder, model, parts);
    const colors = customFilamentColors[index] || DEFAULT_FILAMENT_COLORS;
    for (const part of ['baseCase', 'faceplate']) {
      applyRecordFilamentColor(record, part, getColorByName(colors[part]), false);
    }
    applyRecordControlColors(record);
    await applyTsukiyoTheme(record);
    // Compile only this record, without drawing or exposing background holders.
    holder.visible = true;
    scene.updateMatrixWorld(true);
    const compilation = renderer.compileAsync(holder, camera, scene);
    holder.visible = false;
    await compilation;
    // Upload buffers offscreen so first navigation does not pay that cost.
    const target = new THREE.WebGLRenderTarget(1, 1);
    target.texture.colorSpace = renderer.outputColorSpace;
    const previousTarget = renderer.getRenderTarget();
    try {
      holder.visible = true;
      renderer.setRenderTarget(target);
      scene.updateMatrixWorld(true);
      renderer.render(scene, camera);
    } finally {
      holder.visible = false;
      renderer.setRenderTarget(previousTarget);
      renderer.shadowMap.needsUpdate = true;
      target.dispose();
    }
    loadedModels.set(id, record);
    state.modelLoadStatus.set(id, 'ready');
    prewarmHubDust([record]);
    return record;
  } catch (error) {
    scene.remove(holder);
    disposeModel(holder);
    throw error;
  }
}

export async function preloadAllModels() {
  setLoading(true);
  setLoadingProgress(0.04);
  const { modelIndex, isExploded } = parseUrlState();
  const requested = MODELS[modelIndex] || MODELS[0];
  let initial;
  try { initial = await ensureModelReady(requested.id); }
  catch (error) {
    showError(error);
    for (const entry of MODELS) {
      if (entry === requested) continue;
      try { initial = await ensureModelReady(entry.id); break; } catch { /* Try another valid module. */ }
    }
    if (!initial) throw new Error('No modules could be loaded. Reload the viewer to retry.');
  }
  frameModel(initial.size);
  state.hasFramedOnce = true;
  initial.holder.visible = true;
  activateModelRecord(initial);
  if (isExploded && initial.id === requested.id) setRecordExploded(initial, true, false);
  syncUrlHash();
  setLoadingProgress(1);
  setLoading(false);
  // One background job at a time keeps decode/prepare work bounded.
  void (async () => {
    for (const entry of MODELS) {
      if (loadedModels.has(entry.id) || state.modelLoadStatus.get(entry.id) === 'failed') continue;
      await new Promise((resolve) => setTimeout(resolve, 0));
      try { await ensureModelReady(entry.id); } catch (error) { showError(error); }
    }
  })();
}
