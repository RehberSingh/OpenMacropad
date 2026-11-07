// Optional scene guides and diagnostics controlled by Settings > Developer.
import * as THREE from 'three';
import { scene } from '../core/scene.js';
import { currentModelId, interactiveNodes, loadedModels } from '../models/carousel.js';
import { updateAccessibleControls } from './accessible-controls.js';
import { hideTooltip } from './hover.js';
import { state } from '../state.js';

const listeners = new Set();
let debugHelpers = [];
export function onDebugModeChange(listener) { listeners.add(listener); }

function clearDebugHelpers() {
  const resources = new Set();
  for (const helper of debugHelpers) {
    scene.remove(helper);
    if (helper.geometry) resources.add(helper.geometry);
    const materials = Array.isArray(helper.material) ? helper.material : [helper.material];
    materials.filter(Boolean).forEach((material) => resources.add(material));
  }
  resources.forEach((resource) => resource.dispose());
  debugHelpers = [];
}

export function setupDebugHelpers(maxDim) {
  clearDebugHelpers();
  if (!state.debugMode) return;
  const axes = new THREE.AxesHelper(maxDim * 0.7);
  axes.name = 'debug-axes';
  scene.add(axes);
  debugHelpers.push(axes);
  const geometry = new THREE.SphereGeometry(maxDim * 0.007, 10, 10);
  const material = new THREE.MeshBasicMaterial({ color: 0xffd166, depthTest: false, transparent: true, opacity: 0.95 });
  interactiveNodes.forEach((node) => {
    const marker = new THREE.Mesh(geometry, material);
    marker.name = `debug-marker-${node.name}`;
    node.getWorldPosition(marker.position);
    marker.renderOrder = 10;
    scene.add(marker);
    debugHelpers.push(marker);
  });
}

export function setDebugMode(enabled) {
  state.debugMode = Boolean(enabled);
  if (!state.debugMode) hideTooltip();
  const panel = document.getElementById('accessible-controls');
  if (panel) {
    if (!state.debugMode && panel.contains(document.activeElement)) document.getElementById('settings-toggle')?.focus();
    panel.hidden = !state.debugMode;
    if (!state.debugMode) panel.open = false;
  }
  const record = loadedModels.get(currentModelId);
  if (state.debugMode && record) setupDebugHelpers(record.maxDim);
  else clearDebugHelpers();
  updateAccessibleControls();
  listeners.forEach((listener) => listener(state.debugMode));
}

export function setupDebug() { setDebugMode(state.debugMode); }
