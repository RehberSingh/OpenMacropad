import { getCanvasRect } from '../core/viewport.js';
// Component highlight toggle, hover highlighting and tooltip picking.
import * as THREE from 'three';
import { highlightToggleBtn, tooltip } from '../core/dom.js';
import { camera, renderer } from '../core/scene.js';
import { gestures } from '../interaction/gestures.js';
import { highlightExplodedLayer } from '../models/callouts.js';
import { currentModelId, loadedModels } from '../models/carousel.js';
import { meshMeta, partStates } from '../models/interactive-parts.js';
import { state } from '../state.js';

export let highlightsEnabled = false;

function updateHighlightToggleUI() {
  if (!highlightToggleBtn) return;
  highlightToggleBtn.classList.toggle('active', highlightsEnabled);
  highlightToggleBtn.setAttribute('aria-pressed', highlightsEnabled ? 'true' : 'false');
  highlightToggleBtn.setAttribute(
    'title',
    highlightsEnabled
      ? 'Highlights: On (click to remove)'
      : 'Highlights: Off (click to enable)',
  );
  highlightToggleBtn.setAttribute(
    'aria-label',
    highlightsEnabled
      ? 'Disable component highlights'
      : 'Enable component highlights',
  );
}

export function setHighlightsEnabled(enabled) {
  highlightsEnabled = Boolean(enabled);
  try {
    localStorage.setItem('macropad_highlights', highlightsEnabled ? 'true' : 'false');
  } catch {
    // Ignore
  }
  updateHighlightToggleUI();

  if (!highlightsEnabled) {
    if (state.hoveredMesh) {
      const meta = meshMeta.get(state.hoveredMesh);
      if (meta?.node) {
        setNodeHighlight(meta.node, 0);
      }
    }
    // partStates is a WeakMap (not iterable), so walk each module's nodes instead
    loadedModels.forEach((record) => {
      record.interactiveNodes.forEach((node) => setNodeHighlight(node, 0));
    });
    if (state.currentHighlightedLayerKey) {
      const record = loadedModels.get(currentModelId);
      const entries = record?.layerEntries?.[state.currentHighlightedLayerKey] || [];
      entries.forEach(({ materials, baseEmissive }) => {
        materials.forEach((mat, idx) => {
          if (!mat || !mat.emissive) return;
          const base = baseEmissive[idx];
          if (base?.color) mat.emissive.copy(base.color);
          mat.emissiveIntensity = base?.intensity ?? 1;
        });
      });
    }
  } else {
    if (state.hoveredMesh) {
      const meta = meshMeta.get(state.hoveredMesh);
      if (meta?.node) {
        const state = partStates.get(meta.node);
        setNodeHighlight(meta.node, state?.isPressed ? 0.42 : 0.24);
      }
    }
    if (state.currentHighlightedLayerKey) {
      const key = state.currentHighlightedLayerKey;
      state.currentHighlightedLayerKey = null;
      highlightExplodedLayer(key);
    }
  }
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

// ---------------------------------------------------------------------------
// Hover / highlight / tooltip
// ---------------------------------------------------------------------------

function accentColorForDefinition(definition) {
  if (definition?.switchVariant === 'blue' || definition?.switchFeel === 'clicky') {
    return 0x38bdf8; // Outemu Blue (Clicky)
  }
  if (definition?.switchVariant === 'purple' || definition?.switchFeel === 'tactile') {
    return 0xa855f7; // Outemu Purple (Tactile)
  }
  return 0x4ade80;
}

export function setNodeHighlight(node, intensity = 0) {
  const state = node ? partStates.get(node) : null;
  if (!state) return;
  const hex = accentColorForDefinition(state.definition);
  state.meshes.forEach((meshObj) => {
    const meta = meshMeta.get(meshObj);
    if (!meta) return;
    meta.materials.forEach((material, index) => {
      if (!material.emissive) return;
      if (highlightsEnabled && intensity > 0) {
        material.emissive.setHex(hex);
        material.emissiveIntensity = intensity;
      } else {
        const base = meta.baseEmissive[index];
        if (base?.color) material.emissive.copy(base.color);
        material.emissiveIntensity = base?.intensity ?? 1;
      }
    });
  });
}

export function setHovered(mesh, allowPointerCursor = true) {
  if (state.hoveredMesh === mesh) return;

  if (state.hoveredMesh) {
    const previous = meshMeta.get(state.hoveredMesh);
    if (previous) {
      const prevState = partStates.get(previous.node);
      setNodeHighlight(previous.node, prevState?.isPressed ? 0.36 : 0);
    }
  }

  state.hoveredMesh = mesh;

  if (mesh) {
    const meta = meshMeta.get(mesh);
    if (meta) {
      const state = partStates.get(meta.node);
      setNodeHighlight(meta.node, state?.isPressed ? 0.42 : 0.24);
      if (allowPointerCursor) {
        renderer.domElement.style.cursor = 'pointer';
      }
      return;
    }
  }

  renderer.domElement.style.cursor = '';
}

// Mesh whose details are currently in the tooltip, so its HTML is only rebuilt
// when the hovered part changes
let tooltipMesh = null;

export function hideTooltip() {
  tooltip.hidden = true;
  tooltip.classList.remove('visible');
  tooltipMesh = null;
}

export function showTooltip(mesh, event) {
  const meta = meshMeta.get(mesh);
  if (!meta) return;

  if (tooltipMesh !== mesh) {
    tooltipMesh = mesh;
    const definition = meta.definition;
    const switchInfo = definition.switchLabel
      ? `<div class="name">${definition.switchLabel}</div>`
      : `<div class="name">${definition.originalName || ''}</div>`;
    tooltip.innerHTML =
      `<div class="type">${definition.switchFeel ? `${definition.type} · ${definition.switchFeel}` : definition.type}</div>` +
      `<div>${definition.name}</div>` +
      switchInfo;
  }
  tooltip.hidden = false;
  tooltip.classList.add('visible');

  const margin = 14;
  const width = 180;
  const left = Math.min(event.clientX + 16, window.innerWidth - width - margin);
  const top = Math.min(event.clientY + 16, window.innerHeight - 80);
  tooltip.style.left = `${Math.max(margin, left)}px`;
  tooltip.style.top = `${Math.max(margin, top)}px`;
}

export function pickAt(clientX, clientY) {
  if (!state.interactiveMeshes.length) return null;

  const rect = getCanvasRect(renderer.domElement);
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const hits = raycaster.intersectObjects(state.interactiveMeshes, false);
  if (!hits.length) return null;
  return { mesh: hits[0].object, meta: meshMeta.get(hits[0].object) };
}

// Latest mouse position over the canvas, picked once per rendered frame: mice
// can report far more often than the display refreshes, and every pick
// raycasts against the interactive meshes' triangles
let pendingHover = null;

export function queueHover(event) {
  pendingHover = { clientX: event.clientX, clientY: event.clientY };
}

export function flushHover() {
  if (!pendingHover) return;
  const event = pendingHover;
  pendingHover = null;
  if (gestures.size) return;

  const hit = pickAt(event.clientX, event.clientY);
  if (hit) {
    setHovered(hit.mesh);
    showTooltip(hit.mesh, event);
  } else {
    setHovered(null);
    hideTooltip();
  }
}

// Runs once from main.js, in the original load order
export function setupHover() {
  try {
    const savedHighlights = localStorage.getItem('macropad_highlights');
    if (savedHighlights !== null) {
      highlightsEnabled = savedHighlights === 'true';
    }
  } catch {
    // Ignore
  }

  updateHighlightToggleUI();
}
