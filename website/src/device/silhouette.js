// Presets without a 3D model show the real module whose layout is closest, as a
// dark silhouette, "Who's that Pokémon?" style. Nothing new is modelled: the
// model's own materials are swapped out and put back on the reveal.
import * as THREE from 'three';
import { motionReduced } from '../core/motion.js';
import { isDarkMode } from '../core/theme.js';
import { currentModelId, loadModel, loadedModels } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { ensureModelReady } from '../models/preload.js';
import { state } from '../state.js';
import { presetByName } from './presets.js';

// The flash peaks this far into its CSS animation; the swap happens under it
const FLASH_PEAK_MS = 170;

let active = null; // { preset, record, saved, material }
let flashEl = null;

export function createSilhouetteFlash() {
  flashEl = document.createElement('div');
  flashEl.className = 'silhouette-flash';
  flashEl.setAttribute('aria-hidden', 'true');
  flashEl.addEventListener('animationend', () => flashEl.classList.remove('play'));
  return flashEl;
}

function flash() {
  if (!flashEl || motionReduced()) return Promise.resolve();
  flashEl.classList.remove('play');
  void flashEl.offsetWidth;
  flashEl.classList.add('play');
  return new Promise((resolve) => setTimeout(resolve, FLASH_PEAK_MS));
}

// The module with the most physical rows in common
export function closestModel(preset) {
  let best = null;
  let bestScore = -1;
  MODELS.forEach((model) => {
    const other = presetByName(model.firmwarePreset);
    if (!other) return;
    const score = preset.rows.filter((row, index) => row === other.rows[index]).length;
    if (score > bestScore) {
      best = model;
      bestScore = score;
    }
  });
  return best;
}

function silhouetteMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(isDarkMode ? 0x050507 : 0x17181d) },
      uRim: { value: new THREE.Color(isDarkMode ? 0x5eead4 : 0x8b95a7) },
      uRimStrength: { value: isDarkMode ? 0.5 : 0.32 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uRim;
      uniform float uRimStrength;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        // A faint rim keeps the outline readable on either background
        float rim = pow(1.0 - max(dot(normalize(vNormal), normalize(vView)), 0.0), 3.0);
        gl_FragColor = vec4(uColor + uRim * rim * uRimStrength, 1.0);
      }`,
  });
}

function apply(record) {
  const material = silhouetteMaterial();
  const saved = new Map();
  record.root.traverse((object) => {
    if (object.name.startsWith('flash-')) return;
    if (object.isLine) {
      // Case seam lines would give the shape away
      saved.set(object, object.visible);
      object.visible = false;
    } else if (object.isMesh) {
      saved.set(object, object.material);
      object.material = material;
    }
  });
  return { record, saved, material };
}

function restore(entry) {
  entry.saved.forEach((value, object) => {
    if (typeof value === 'boolean') object.visible = value;
    else object.material = value;
  });
  entry.material.dispose();
}

export function silhouette() {
  return active;
}

// Shows the closest module as a silhouette: in place under a flash when it is
// already on screen, otherwise it arcs in already dark
export async function showSilhouette(preset) {
  const base = closestModel(preset);
  if (!base) return;
  if (active?.record.id === base.id) {
    active.preset = preset;
    return;
  }
  const record = loadedModels.get(base.id) || await ensureModelReady(base.id);
  const previous = active;
  if (record.id === currentModelId) {
    await flash();
    active = { preset, ...apply(record) };
  } else {
    active = { preset, ...apply(record) };
    await loadModel(record.id);
  }
  state.interactiveMeshes = [];
  if (previous) restore(previous);
}

// Puts the real materials back; on screen that is the reveal, under a flash
export async function hideSilhouette() {
  if (!active) return;
  const entry = active;
  active = null;
  if (entry.record.id === currentModelId) {
    await flash();
    restore(entry);
    state.interactiveMeshes = entry.record.interactiveMeshes;
  } else {
    restore(entry);
  }
}
