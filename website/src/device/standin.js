// A simple stand-in model for presets that have no 3D model yet, built from the
// preset's control layout. Its keys, knobs and faders register like a real
// model's, so presses, live input and flash progress all work on it.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { playModuleTransitionSound } from '../audio/ui.js';
import { motionReduced } from '../core/motion.js';
import { scene } from '../core/scene.js';
import { DEG2RAD } from '../core/util.js';
import { cancelAllGestures } from '../interaction/gestures.js';
import {
  activateModelRecord,
  applyArcTransform,
  computeArcMetrics,
  currentModelId,
  loadedModels,
} from '../models/carousel.js';
import { EXPLODE_OFFSETS_M, snapRecordToAssembled } from '../models/explode.js';
import { meshMeta, partStates } from '../models/interactive-parts.js';
import { ensureModelReady } from '../models/preload.js';
import { state } from '../state.js';
import { hideTooltip, setHovered } from '../ui/hover.js';
import { presetControls } from './presets.js';

// Millimetres, matching the printed modules: MX pitch and the case footprint
const PITCH = 0.01905;
const CASE = { w: 0.0922, d: 0.1072, h: 0.011 };
const TRANSITION_S = 0.78;

let active = null; // { preset, model }
let transition = null;

function material(rgb, roughness, extra = {}) {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(...rgb), roughness, metalness: 0, ...extra });
}

const DEFINITIONS = {
  key: { type: 'key', motion: { kind: 'translate', axis: '-y', travel_mm: 3.5, duration: 0.08 }, switchLabel: 'Preview key' },
  encoder: { type: 'encoder', motion: { kind: 'rotate', axis: 'y', mode: 'drag', detents: false, limit_deg: null } },
  pot: { type: 'pot', motion: { kind: 'rotate', axis: 'y', limit_deg: [0, 270] } },
  fader: { type: 'fader', motion: { kind: 'translate', axis: 'x', travel_mm: 60 } },
};

function controlMesh(type) {
  if (type === 'key') return new RoundedBoxGeometry(0.0172, 0.0078, 0.0172, 3, 0.0018);
  if (type === 'encoder') return new THREE.CylinderGeometry(0.0062, 0.0068, 0.0165, 28);
  if (type === 'pot') return new THREE.CylinderGeometry(0.0074, 0.0078, 0.0125, 32);
  return new RoundedBoxGeometry(0.0092, 0.0092, 0.0165, 2, 0.0016);
}

export function buildStandIn(preset) {
  const holder = new THREE.Group();
  holder.name = `StandIn_${preset.name}_holder`;
  const root = new THREE.Group();
  root.name = `StandIn_${preset.name}`;
  holder.add(root);

  const ivory = material([0.84, 0.81, 0.75], 0.95);
  const resin = material([0.024, 0.024, 0.027], 0.88);
  const solder = material([0.06, 0.24, 0.13], 0.42, { envMapIntensity: 0.55 });
  const chip = material([0.03, 0.03, 0.035], 0.5);
  const slotMat = material([0.05, 0.05, 0.055], 0.7);
  const resources = new Set([ivory, resin, solder, chip, slotMat]);
  const track = (object) => {
    object.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      resources.add(child.geometry);
    });
    return object;
  };

  const groups = {};
  ['baseCase', 'pcb', 'faceplate', 'controls'].forEach((key) => {
    groups[key] = new THREE.Group();
    groups[key].name = `ExplodeGroup_${key}`;
    root.add(groups[key]);
  });

  const base = new THREE.Mesh(new RoundedBoxGeometry(CASE.w, CASE.h, CASE.d, 4, 0.004), ivory);
  base.position.y = CASE.h / 2;
  groups.baseCase.add(track(base));

  const board = new THREE.Mesh(new THREE.BoxGeometry(CASE.w - 0.008, 0.0016, CASE.d - 0.008), solder);
  board.position.y = CASE.h + 0.0012;
  const mcu = new THREE.Mesh(new THREE.BoxGeometry(0.0072, 0.0012, 0.0072), chip);
  mcu.position.set(PITCH, CASE.h + 0.0026, PITCH * 1.5);
  mcu.rotation.y = 45 * DEG2RAD;
  groups.pcb.add(track(board), track(mcu));

  const plate = new THREE.Mesh(new RoundedBoxGeometry(CASE.w, 0.003, CASE.d, 3, 0.0012), ivory);
  plate.position.y = CASE.h + 0.0046;
  groups.faceplate.add(track(plate));
  const plateTop = CASE.h + 0.0061;

  const interactiveMeshes = [];
  const interactiveNodes = new Map();
  const controlNodes = new Map();
  const counts = { key: 0, encoder: 0, pot: 0, fader: 0 };
  const rowZ = (row) => (row - 1.5) * PITCH;

  presetControls(preset).forEach((control) => {
    counts[control.type]++;
    const name = `${{ key: 'Key', encoder: 'Enc', pot: 'Pot', fader: 'Fader' }[control.type]}_${String(counts[control.type]).padStart(2, '0')}`;
    const node = new THREE.Group();
    node.name = name;
    const own = resin.clone();
    resources.add(own);
    const mesh = new THREE.Mesh(controlMesh(control.type), own);
    track(mesh);
    if (control.type === 'fader') {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.0006, 0.0028), slotMat);
      slot.position.set(0, plateTop + 0.0003, rowZ(control.row));
      groups.faceplate.add(track(slot));
      node.position.set(0, plateTop + 0.0046, rowZ(control.row));
    } else {
      const height = control.type === 'key' ? 0.0078 : control.type === 'encoder' ? 0.0165 : 0.0125;
      node.position.set((control.col - 1.5) * PITCH, plateTop + 0.0045 + height / 2, rowZ(control.row));
    }
    if (control.type === 'pot' || control.type === 'encoder') {
      // Index line on top, like the real knobs
      const radius = control.type === 'pot' ? 0.0074 : 0.0062;
      const height = control.type === 'pot' ? 0.0125 : 0.0165;
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.0007, 0.0004, radius * 0.5), ivory);
      marker.position.set(0, height / 2 + 0.0002, -radius * 0.55);
      marker.raycast = () => {};
      resources.add(marker.geometry);
      mesh.add(marker);
    }
    node.add(mesh);
    groups.controls.add(node);

    const definition = { ...DEFINITIONS[control.type], name };
    meshMeta.set(mesh, {
      node,
      definition,
      materials: [own],
      baseEmissive: [{ color: own.emissive.clone(), intensity: own.emissiveIntensity }],
    });
    partStates.set(node, {
      definition,
      basePosition: node.position.clone(),
      baseRotationY: node.rotation.y,
      meshes: [mesh],
      isPressed: false,
      pressComplete: false,
      releaseQueued: false,
      activeTimeline: null,
    });
    interactiveMeshes.push(mesh);
    interactiveNodes.set(name, node);
    controlNodes.set(control.id, node);
  });

  // Tilt toward the viewer and centre, as prepare.js does for real models
  root.rotation.x = 26 * DEG2RAD;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.position.sub(box.getCenter(new THREE.Vector3()));
  const size = box.getSize(new THREE.Vector3());

  const pcbMeshes = [board, mcu];
  return {
    preset,
    holder,
    root,
    baseRootY: root.position.y,
    size,
    maxDim: Math.max(size.x, size.y, size.z),
    groups,
    pcbGroup: groups.pcb,
    pcbMeshes,
    interactiveMeshes,
    interactiveNodes,
    controlNodes,
    setExplode(progress) {
      const p = THREE.MathUtils.clamp(progress, 0, 1);
      Object.entries(groups).forEach(([key, group]) => {
        const offset = EXPLODE_OFFSETS_M[key];
        group.position.set(offset.x * p, offset.y * p, offset.z * p);
      });
    },
    dispose() {
      holder.removeFromParent();
      resources.forEach((resource) => resource.dispose());
    },
  };
}

export function standInModel() {
  return active?.model || null;
}

function bob(time) {
  const model = active?.model;
  if (!model || motionReduced()) return;
  model.root.position.y = model.baseRootY + Math.sin(time * 1.45) * 0.0016;
}

function finishTransition() {
  if (transition) transition.progress(1);
}

// Swaps whatever is on screen for the stand-in, arcing like the carousel
export function showStandIn(preset) {
  if (active?.preset.name === preset.name) return Promise.resolve(active.model);
  finishTransition();
  if (state.activeTransitionTween) state.activeTransitionTween.progress(1);
  cancelAllGestures();
  setHovered(null);
  hideTooltip();

  const model = buildStandIn(preset);
  scene.add(model.holder);
  const previous = active;
  const outgoing = previous ? previous.model.holder : loadedModels.get(currentModelId)?.holder;
  const outgoingRecord = previous ? null : loadedModels.get(currentModelId);
  active = { preset, model };
  if (!previous) gsap.ticker.add(bob);
  state.interactiveMeshes = model.interactiveMeshes;

  const metrics = computeArcMetrics(model.maxDim);
  const duration = motionReduced() ? 0 : TRANSITION_S;
  const progress = { value: 0 };
  applyArcTransform(model.holder, 1, metrics);
  playModuleTransitionSound(1, duration || 0.3);
  return new Promise((resolve) => {
    transition = gsap.to(progress, {
      value: 1,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => {
        if (outgoing) applyArcTransform(outgoing, -progress.value, metrics);
        applyArcTransform(model.holder, 1 - progress.value, metrics);
      },
      onComplete: () => {
        transition = null;
        model.holder.position.set(0, 0, 0);
        model.holder.rotation.set(0, 0, 0);
        if (outgoing) {
          outgoing.visible = false;
          outgoing.position.set(0, 0, 0);
          outgoing.rotation.set(0, 0, 0);
        }
        if (outgoingRecord) snapRecordToAssembled(outgoingRecord);
        previous?.model.dispose();
        resolve(model);
      },
    });
  });
}

// Brings a real model back in place of the stand-in
export async function hideStandIn(modelId) {
  if (!active) return;
  finishTransition();
  const record = loadedModels.get(modelId) || await ensureModelReady(modelId);
  if (!active) return;
  const { model } = active;
  active = null;
  gsap.ticker.remove(bob);
  cancelAllGestures();
  setHovered(null);
  hideTooltip();
  activateModelRecord(record);
  record.holder.visible = true;

  const metrics = computeArcMetrics(record.maxDim);
  const duration = motionReduced() ? 0 : TRANSITION_S;
  const progress = { value: 0 };
  applyArcTransform(record.holder, 1, metrics);
  playModuleTransitionSound(1, duration || 0.3);
  await new Promise((resolve) => {
    transition = gsap.to(progress, {
      value: 1,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => {
        applyArcTransform(model.holder, -progress.value, metrics);
        applyArcTransform(record.holder, 1 - progress.value, metrics);
      },
      onComplete: () => {
        transition = null;
        record.holder.position.set(0, 0, 0);
        record.holder.rotation.set(0, 0, 0);
        model.dispose();
        resolve();
      },
    });
  });
}
