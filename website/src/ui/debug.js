// Debug panel and helpers (?debug).
import * as THREE from 'three';
import { debugPanel, debugParts, debugToggle } from '../core/dom.js';
import { scene } from '../core/scene.js';
import { pressKey, releaseKey } from '../interaction/gestures.js';
import { interactiveNodes, modelData } from '../models/carousel.js';
import { partStates } from '../models/interactive-parts.js';

export const DEBUG = new URLSearchParams(window.location.search).has('debug');
let debugHelpers = [];

function clearDebugHelpers() {
  debugHelpers.forEach((helper) => {
    scene.remove(helper);
    if (helper.geometry) helper.geometry.dispose();
    if (helper.material) helper.material.dispose();
  });
  debugHelpers = [];
}

// ---------------------------------------------------------------------------
// Debug panel / helpers
// ---------------------------------------------------------------------------

export function updateDebugPanel() {
  if (!debugParts) return;
  debugParts.innerHTML = '';
  if (!modelData) return;

  (modelData.interactive || []).forEach((definition) => {
    const row = document.createElement('div');
    row.className = `part${definition.type === 'key' ? ' key' : ''}`;

    const name = document.createElement('span');
    name.textContent = definition.name;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = definition.switchFeel
      ? `${definition.type} · ${definition.switchFeel}`
      : definition.type;

    row.append(name, badge);
    if (definition.type === 'key') {
      row.addEventListener('click', () => {
        const node = interactiveNodes.get(definition.name);
        const state = node ? partStates.get(node) : null;
        if (!node || !state) return;
        pressKey(node, state);
        window.setTimeout(() => releaseKey(node, state), 140);
      });
    }
    debugParts.appendChild(row);
  });
}

export function setupDebugHelpers(maxDim) {
  clearDebugHelpers();
  if (!DEBUG) return;

  debugPanel.classList.add('visible');
  debugToggle.classList.add('active');

  const axes = new THREE.AxesHelper(maxDim * 0.7);
  scene.add(axes);
  debugHelpers.push(axes);

  const markerGeometry = new THREE.SphereGeometry(maxDim * 0.007, 10, 10);
  const markerMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  });

  interactiveNodes.forEach((node) => {
    const marker = new THREE.Mesh(markerGeometry, markerMaterial);
    const world = new THREE.Vector3();
    node.getWorldPosition(world);
    marker.position.copy(world);
    marker.renderOrder = 10;
    scene.add(marker);
    debugHelpers.push(marker);
  });
}

// Runs once from main.js, in the original load order
export function setupDebug() {
  debugToggle.addEventListener('click', () => {
    debugPanel.classList.toggle('visible');
    debugToggle.classList.toggle('active');
  });
}
