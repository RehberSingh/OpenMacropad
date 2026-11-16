import { getCanvasRect } from '../core/viewport.js';
// Exploded-view layer callouts and layer highlighting.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { playLayerFocusSound } from '../audio/ui.js';
import { layerCalloutsEl } from '../core/dom.js';
import { camera, renderer } from '../core/scene.js';
import { triggerHaptic } from '../core/util.js';
import { currentModelId, loadedModels } from './carousel.js';
import { EXPLODE_OFFSETS_M } from './explode.js';
import { MODELS } from './manifest.js';
import { state } from '../state.js';
import { highlightsEnabled } from '../ui/hover.js';

const LAYER_CALLOUT_DEFS = [
  {
    key: 'controls',
    label: 'Keycaps',
    side: 'right',
    anchorLocal: new THREE.Vector3(0.076, 0.024, -0.068),
    elbowX: 72,
    elbowY: -24,
  },
  {
    key: 'faceplate',
    label: 'Faceplate',
    side: 'left',
    anchorLocal: new THREE.Vector3(0.000, 0.0165, -0.015),
    elbowX: -74,
    elbowY: -22,
  },
  {
    key: 'switches',
    label: 'Outemu Switches',
    side: 'right',
    anchorLocal: new THREE.Vector3(0.082, 0.015, -0.070),
    elbowX: 74,
    elbowY: -22,
  },
  {
    key: 'pcb',
    label: 'Internal PCB',
    side: 'left',
    anchorLocal: new THREE.Vector3(0.002, 0.0078, -0.018),
    elbowX: -74,
    elbowY: -20,
  },
  {
    key: 'baseCase',
    label: 'Base Case',
    side: 'right',
    anchorLocal: new THREE.Vector3(0.088, 0.0085, -0.065),
    elbowX: 74,
    elbowY: -20,
  },
];

const calloutDomItems = [];

const MODEL_LAYER_LABELS = {
  'Macropad 1 Assembly': {
    controls: 'Keycaps',
    faceplate: 'Faceplate',
    switches: 'Outemu Switches',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 2 Assembly': {
    controls: 'Keycaps & Knobs',
    faceplate: 'Faceplate',
    switches: 'Switches & Encoders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 3 Assembly': {
    controls: 'Keycaps & Knobs',
    faceplate: 'Faceplate',
    switches: 'Switches & Pots',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 4 Assembly': {
    controls: 'Keycaps, Knobs & Fader Cap',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders & Fader',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 5 Assembly': {
    controls: 'Knobs & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Encoders & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 6 Assembly': {
    controls: 'Keycaps & Knobs',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders & Pots',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 7 Assembly': {
    controls: 'Keycaps & Fader Cap',
    faceplate: 'Faceplate',
    switches: 'Switches & Fader',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 8 Assembly': {
    controls: 'Keycaps, Knobs & Fader Cap',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders, Pots & Fader',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 9 Assembly': {
    controls: 'Knobs & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Encoders, Pots & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 10 Assembly': {
    controls: 'Keycaps & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Switches & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 11 Assembly': {
    controls: 'Keycaps, Knobs & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 12 Assembly': {
    controls: 'Keycaps & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Switches & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 13 Assembly': {
    controls: 'Keycaps & Knobs',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders & Pots',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 14 Assembly': {
    controls: 'Keycaps, Knobs & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 15 Assembly': {
    controls: 'Keycaps & Knobs',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders & Pots',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 16 Assembly': {
    controls: 'Keycaps, Knobs & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Switches, Encoders, Pots & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
};

const LAYER_HIGHLIGHT_THEMES = {
  controls: {
    color: 0x60a5fa,
    intensity: 0.45,
    liftY: 0.007,
  },
  faceplate: {
    color: 0xe2d9c8,
    intensity: 0.55,
    liftY: 0.006,
  },
  switches: {
    color: 0x38bdf8,
    intensity: 0.65,
    liftY: 0.005,
  },
  pcb: {
    color: 0x22c55e,
    intensity: 0.72,
    liftY: 0.005,
  },
  baseCase: {
    color: 0xe2d9c8,
    intensity: 0.55,
    liftY: -0.006,
  },
};

export function highlightExplodedLayer(layerKey) {
  const record = loadedModels.get(currentModelId);
  if (!record?.explodeGroups || !record.isExploded) {
    state.currentHighlightedLayerKey = null;
    calloutDomItems.forEach(({ el }) => el.classList.remove('highlighted'));
    return;
  }

  if (state.currentHighlightedLayerKey === layerKey) return;
  state.currentHighlightedLayerKey = layerKey;

  calloutDomItems.forEach(({ def, el }) => {
    el.classList.toggle('highlighted', def.key === layerKey);
  });

  Object.entries(record.explodeGroups).forEach(([key, group]) => {
    const isTarget = key === layerKey;
    const baseOffset = EXPLODE_OFFSETS_M[key];
    if (!baseOffset) return;

    const theme = LAYER_HIGHLIGHT_THEMES[key];
    const targetY = isTarget && theme
      ? baseOffset.y + theme.liftY
      : baseOffset.y;

    gsap.killTweensOf(group.position);
    gsap.to(group.position, {
      y: targetY,
      duration: 0.22,
      ease: 'power2.out',
    });

    const entries = record.layerEntries?.[key] || [];
    entries.forEach(({ materials, baseEmissive }) => {
      materials.forEach((mat, idx) => {
        if (!mat || !mat.emissive) return;
        if (isTarget && theme && highlightsEnabled) {
          mat.emissive.setHex(theme.color);
          mat.emissiveIntensity = theme.intensity;
        } else {
          const base = baseEmissive[idx];
          if (base?.color) mat.emissive.copy(base.color);
          mat.emissiveIntensity = base?.intensity ?? 1;
        }
      });
    });
  });
}

export function initLayerCalloutsDom() {
  if (!layerCalloutsEl || calloutDomItems.length) return;
  const total = LAYER_CALLOUT_DEFS.length;
  LAYER_CALLOUT_DEFS.forEach((def, index) => {
    const item = document.createElement('div');
    item.className = `layer-callout ${def.side}`;
    // Stagger from bottom layer (baseCase) to top layer (controls)
    const staggerMs = (total - 1 - index) * 65;
    item.style.setProperty('--stagger', `${staggerMs}ms`);

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'callout-leader');
    const path = document.createElementNS(svgNS, 'path');
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '0');
    circle.setAttribute('cy', '0');
    circle.setAttribute('r', '2.2');
    svg.append(path, circle);

    const shelf = document.createElement('div');
    shelf.className = 'callout-shelf';
    const textSpan = document.createElement('span');
    textSpan.className = 'callout-text';
    textSpan.textContent = def.label;
    shelf.appendChild(textSpan);

    shelf.addEventListener('pointerenter', () => {
      if (state.currentHighlightedLayerKey !== def.key) {
        playLayerFocusSound(true);
      }
      highlightExplodedLayer(def.key);
    });
    shelf.addEventListener('pointerleave', () => {
      if (state.currentHighlightedLayerKey === def.key) {
        highlightExplodedLayer(null);
      }
    });
    shelf.addEventListener('click', (event) => {
      event.stopPropagation();
      triggerHaptic(6);
      if (state.currentHighlightedLayerKey === def.key) {
        playLayerFocusSound(false);
        highlightExplodedLayer(null);
      } else {
        playLayerFocusSound(true);
        highlightExplodedLayer(def.key);
      }
    });

    item.append(svg, shelf);
    layerCalloutsEl.appendChild(item);
    calloutDomItems.push({ def, el: item, path, shelf: textSpan });
  });
}

const calloutWorldPoint = new THREE.Vector3();
export function updateLayerCalloutsPositions() {
  if (!layerCalloutsEl) return;
  const record = loadedModels.get(currentModelId);
  const progress = record?.explodeProgress ?? (record?.isExploded ? 1 : 0);
  if (!record?.explodeGroups || progress < 0.04) return;

  initLayerCalloutsDom();
  // Custom modules name their layers from their parts (custom-modules.js)
  const labels = MODEL_LAYER_LABELS[record.id] || MODELS[record.index]?.layerLabels || {};
  const rect = getCanvasRect(renderer.domElement);
  const isMobile = window.innerWidth <= 720;
  const mobileScale = isMobile ? 0.65 : 1.0;
  const worldPt = calloutWorldPoint;

  calloutDomItems.forEach((item) => {
    const { def, el, path, shelf } = item;
    const group = record.explodeGroups[def.key];
    if (!group) return;
    const text = labels[def.key] || def.label;
    if (shelf.textContent !== text) shelf.textContent = text;

    worldPt.copy(def.anchorLocal).applyMatrix4(group.matrixWorld);
    worldPt.project(camera);

    const sx = rect.left + (worldPt.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (-worldPt.y * 0.5 + 0.5) * rect.height;

    // The leader shape only changes with the mobile breakpoint, so skip the
    // style and SVG writes on frames where it is unchanged
    if (item.leaderScale !== mobileScale) {
      item.leaderScale = mobileScale;
      const ex = Math.round(def.elbowX * mobileScale);
      const ey = Math.round(def.elbowY * mobileScale);
      el.style.setProperty('--shelf-offset-x', `${Math.abs(ex)}px`);
      el.style.setProperty('--shelf-offset-y', `${ey}px`);
      path.setAttribute('d', `M 0 0 L ${ex} ${ey}`);
    }

    const transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
    if (el.style.transform !== transform) el.style.transform = transform;
  });
}
