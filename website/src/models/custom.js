// Custom modules in the carousel: they follow the sixteen in MODELS and
// MODULE_INFO_DATA, come and go as people save and delete them, and rebuild
// when their keycaps change.
import { initializeFilamentColors } from '../colors/filaments.js';
import { scene } from '../core/scene.js';
import { state } from '../state.js';
import { loadCatalog } from '../studio/stage/assets.js';
import { updateInfoPaneContent } from '../ui/info-pane.js';
import { renderInfoTabBtns, renderModelSelector, renderModuleDots, updateModelAvailability } from '../ui/nav.js';
import { activateModelRecord, currentModelId, currentModelIndex, loadedModels, loadModel, syncCurrentIndex } from './carousel.js';
import { customModelEntry, customModelId, customModelInfo, forgetCustomModule, readCustomModules } from './custom-modules.js';
import { MODELS, MODULE_INFO_DATA } from './manifest.js';
import { disposeModel, ensureModelReady } from './preload.js';

let designs = [];

// The modules that exist as hardware: the hub and the desktop device
// features only ever deal with these.
export function hardwareModels() {
  return MODELS.filter((model) => !model.custom);
}

function append(module) {
  const entry = customModelEntry(module, designs);
  MODELS.push(entry);
  MODULE_INFO_DATA.push({ ...customModelInfo(entry, state.owlKeycaps), index: MODELS.length - 1 });
  return entry;
}

// Runs from loadManifest, after the sixteen modules are in MODELS.
export async function registerCustomModules() {
  designs = await loadCatalog().then((catalog) => catalog.modules).catch(() => []);
  // The sixteen's layouts, for the module browser's sketches
  MODELS.forEach((model) => {
    model.rows ??= designs.find((design) => design.name === model.name)?.rows;
  });
  readCustomModules().forEach(append);
}

// Indices, colours and every list that names the modules, after a change.
function refreshModuleLists() {
  MODELS.forEach((model, index) => {
    const record = loadedModels.get(model.id);
    if (record) record.index = index;
  });
  MODULE_INFO_DATA.forEach((info, index) => { info.index = index; });
  syncCurrentIndex();
  initializeFilamentColors(MODELS);
  renderModuleDots();
  renderInfoTabBtns();
  renderModelSelector();
  updateModelAvailability();
  updateInfoPaneContent(currentModelIndex);
}

// Drop a record; one still on screen (sliding out of the carousel) goes once
// the slide is over.
function retire(record) {
  if (loadedModels.get(record.id) === record) loadedModels.delete(record.id);
  state.modelLoadStatus.delete(record.id);
  const drop = () => {
    scene.remove(record.holder);
    disposeModel(record.holder);
  };
  if (record.holder.visible) setTimeout(drop, 1200);
  else drop();
}

// Rebuild a custom module's model in place, e.g. after its layout or the
// keycaps changed. The one on screen is swapped without a transition.
async function rebuild(id) {
  const old = loadedModels.get(id);
  if (!old) return;
  const shown = id === currentModelId;
  const visible = old.holder.visible;
  old.holder.visible = false;
  retire(old);
  if (!shown) return;
  const record = await ensureModelReady(id);
  if (id !== currentModelId) return;
  record.holder.visible = visible;
  activateModelRecord(record);
}

export function addCustomModel(module) {
  const entry = append(module);
  refreshModuleLists();
  return entry.id;
}

export function updateCustomModel(module) {
  const id = customModelId(module);
  const index = MODELS.findIndex((model) => model.id === id);
  if (index < 0) return addCustomModel(module);
  const entry = customModelEntry(module, designs);
  MODELS[index] = entry;
  MODULE_INFO_DATA[index] = { ...customModelInfo(entry, state.owlKeycaps), index };
  refreshModuleLists();
  rebuild(id);
  return id;
}

// Deletes a saved module. If it is on screen, the carousel first slides back
// to the module before it.
export async function removeCustomModel(id) {
  const index = MODELS.findIndex((model) => model.id === id);
  if (index < 0 || !MODELS[index].custom) return;
  forgetCustomModule(MODELS[index].customId);
  if (id === currentModelId) await loadModel(MODELS[index - 1].id, -1);
  MODELS.splice(index, 1);
  MODULE_INFO_DATA.splice(index, 1);
  const record = loadedModels.get(id);
  if (record) retire(record);
  refreshModuleLists();
}

// The owl keycaps setting changed: custom modules swap keycaps.
function refreshCustomKeycaps() {
  MODELS.forEach((entry, index) => {
    if (!entry.custom) return;
    MODULE_INFO_DATA[index] = { ...customModelInfo(entry, state.owlKeycaps), index };
    rebuild(entry.id);
  });
  updateInfoPaneContent(currentModelIndex);
}

// Runs once from main.js
export function setupCustomModules() {
  window.addEventListener('macropad:setting-change', (event) => {
    if (event.detail === 'owlKeycaps') refreshCustomKeycaps();
  });
}
