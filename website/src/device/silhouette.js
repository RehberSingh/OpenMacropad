// Presets without a 3D model show the real module whose layout is closest, as a
// dark silhouette, "Who's that Pokémon?" style. Nothing new is modelled: the
// model's own materials are swapped out and put back on the reveal. Both swaps
// use the carousel's arc, so the silhouette comes into view like any module.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { playModuleTransitionSound } from '../audio/ui.js';
import { motionReduced } from '../core/motion.js';
import { scene } from '../core/scene.js';
import { isDarkMode } from '../core/theme.js';
import {
  applyArcTransform,
  computeArcMetrics,
  currentModelId,
  loadModel,
  loadedModels,
} from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { ensureModelReady } from '../models/preload.js';
import { state } from '../state.js';
import { presetByName } from './presets.js';

// Matches the carousel's module switch
const ARC_S = 0.78;

let active = null; // { preset, record, saved, material }
let arc = null; // { tween, ghost }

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

function applySilhouetteTheme(material) {
  material.uniforms.uColor.value.setHex(isDarkMode ? 0x050507 : 0x17181d);
  material.uniforms.uRim.value.setHex(isDarkMode ? 0x5eead4 : 0x8b95a7);
  material.uniforms.uRimStrength.value = isDarkMode ? 0.5 : 0.32;
}

function silhouetteMaterial() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color() },
      uRim: { value: new THREE.Color() },
      uRimStrength: { value: 0 },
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
  applySilhouetteTheme(material);
  return material;
}

// A theme switch while a silhouette is up recolours it
export function setupSilhouette() {
  window.addEventListener('macropad:theme-change', () => {
    if (active) applySilhouetteTheme(active.material);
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

// The caller disposes entry.material once nothing draws with it
function restore(entry) {
  entry.saved.forEach((value, object) => {
    if (typeof value === 'boolean') object.visible = value;
    else object.material = value;
  });
}

export function silhouette() {
  return active;
}

// Jumps a running swap to its end, so nothing else moves the holders mid-arc
export function finishSilhouetteArc() {
  arc?.tween.progress(1);
}

// Swaps the look of the module on screen with an arc: a copy wearing the old
// look leaves to the left while the module itself, already changed, comes in
// from the right. The copy shares geometry and materials, so it costs nothing.
function arcSwap(record, change) {
  finishSilhouetteArc();
  const ghost = record.holder.clone(true);
  scene.add(ghost);
  change();
  const metrics = computeArcMetrics(record.maxDim);
  const duration = motionReduced() ? 0 : ARC_S;
  const progress = { value: 0 };
  applyArcTransform(record.holder, 1, metrics);
  playModuleTransitionSound(1, duration || 0.3);
  return new Promise((resolve) => {
    const finish = () => {
      ghost.removeFromParent();
      record.holder.position.set(0, 0, 0);
      record.holder.rotation.set(0, 0, 0);
      arc = null;
      resolve();
    };
    arc = {
      ghost,
      tween: gsap.to(progress, {
        value: 1,
        duration,
        ease: 'power2.inOut',
        onUpdate: () => {
          applyArcTransform(ghost, -progress.value, metrics);
          applyArcTransform(record.holder, 1 - progress.value, metrics);
        },
        onComplete: finish,
      }),
    };
  });
}

// Shows the closest module as a silhouette, arcing in like a module switch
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
    await arcSwap(record, () => { active = { preset, ...apply(record) }; });
  } else {
    active = { preset, ...apply(record) };
    await loadModel(record.id);
  }
  state.interactiveMeshes = [];
  if (previous) {
    restore(previous);
    previous.material.dispose();
  }
}

// Puts the real materials back; on screen that is the reveal, with the arc
export async function hideSilhouette() {
  if (!active) return;
  const entry = active;
  active = null;
  if (entry.record.id === currentModelId) {
    // The departing copy still wears the silhouette until the arc ends
    await arcSwap(entry.record, () => restore(entry));
    state.interactiveMeshes = entry.record.interactiveMeshes;
  } else {
    restore(entry);
  }
  entry.material.dispose();
}
