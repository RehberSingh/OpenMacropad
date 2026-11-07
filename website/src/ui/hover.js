import { getCanvasRect } from '../core/viewport.js';
// Component highlight toggle, hover highlighting and tooltip picking.
import * as THREE from 'three';
import { highlightToggleBtn, tooltip } from '../core/dom.js';
import { camera, controls, renderer } from '../core/scene.js';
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

// Cache content and dimensions per control, not per child mesh of a key.
let tooltipNode = null;
let tooltipSize = null;
let orbiting = false;

export function hideTooltip() {
  tooltip.hidden = true;
  tooltip.classList.remove('visible');
  tooltipNode = null;
  tooltipSize = null;
}

export function showTooltip(mesh, event) {
  const meta = meshMeta.get(mesh);
  if (!meta || document.elementFromPoint(event.clientX, event.clientY) !== renderer.domElement) {
    hideTooltip();
    return;
  }
  if (tooltipNode !== meta.node) {
    tooltipNode = meta.node;
    tooltipSize = null;
    const definition = meta.definition;
    const title = document.createElement('strong');
    title.className = 'tooltip-heading';
    title.textContent = definition.name.replace(/_/g, ' ');
    const category = document.createElement('span');
    category.className = 'tooltip-category';
    category.textContent = definition.type === 'key' ? 'Mechanical key' : definition.type === 'pot' ? 'Potentiometer' : definition.type;
    const detail = document.createElement('span');
    detail.className = 'tooltip-detail';
    detail.textContent = definition.switchLabel || ({ encoder: 'Drag to rotate', pot: 'Drag to adjust', fader: 'Drag to slide' }[definition.type]) || 'Click to press';
    tooltip.replaceChildren(category, title, detail);
  }
  tooltip.hidden = false;
  tooltip.classList.add('visible');
  if (!tooltipSize) tooltipSize = { width: tooltip.offsetWidth, height: tooltip.offsetHeight };
  const margin = 12;
  const gap = 16;
  const left = Math.max(margin, Math.min(event.clientX + gap, window.innerWidth - tooltipSize.width - margin));
  const below = event.clientY + gap;
  const top = Math.max(margin, Math.min(
    below + tooltipSize.height > window.innerHeight - margin ? event.clientY - tooltipSize.height - gap : below,
    window.innerHeight - tooltipSize.height - margin,
  ));
  tooltip.style.transform = `translate3d(${left}px, ${top}px, 0)`;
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
  if (orbiting || event.buttons) return;
  pendingHover = { clientX: event.clientX, clientY: event.clientY };
}

export function flushHover() {
  if (!pendingHover) return;
  const event = pendingHover;
  pendingHover = null;
  if (gestures.size || orbiting) return;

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
  const clearHover = () => {
    pendingHover = null;
    setHovered(null);
    hideTooltip();
  };
  renderer.domElement.addEventListener('pointerleave', clearHover);
  window.addEventListener('blur', clearHover);
  window.addEventListener('resize', clearHover);
  controls.addEventListener('start', () => { orbiting = true; clearHover(); });
  controls.addEventListener('end', () => { orbiting = false; });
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
