// Active module and the arc carousel that switches between modules.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { playExplodeSound, playModuleTransitionSound } from '../audio/ui.js';
import { colorArcs, revertArcPreview, updateColorPickerUI } from '../colors/arc-picker.js';
import { computeCameraPresetState, updateCameraPresetUI } from '../core/camera.js';
import { layerCalloutsEl, modelSelector } from '../core/dom.js';
import {
  camera,
  contactShadow,
  controls,
  positionLightsAndShadows,
  renderer,
} from '../core/scene.js';
import { DEG2RAD } from '../core/util.js';
import { cancelHubSnap } from '../hub/snap.js';
import { stowHubRecord } from '../hub/stage.js';
import { cancelAllGestures } from '../interaction/gestures.js';
import { highlightExplodedLayer } from './callouts.js';
import { cancelExplode, snapRecordToAssembled, updateExplodeButtonUI } from './explode.js';
import { MODELS, syncUrlHash } from './manifest.js';
import { ensureModelReady } from './preload.js';
import { motion, motionReduced } from '../core/motion.js';
import { updateAccessibleControls } from '../ui/accessible-controls.js';
import { state } from '../state.js';
import { hideTooltip } from '../ui/hover.js';
import { updateInfoPaneContent } from '../ui/info-pane.js';
import { showError } from '../ui/loading.js';
import { moduleDotBtns } from '../ui/nav.js';

export let currentModel = null;
export let currentModelId = null;
export let currentModelIndex = 0;
export let modelData = null;
export const loadedModels = new Map();
export let interactiveNodes = new Map();

export function activateModelRecord(record, direction = 0, duration = 0) {
  state.hoveredMesh = null;
  hideTooltip();
  renderer.domElement.style.cursor = '';

  currentModel = record.holder;
  currentModelId = record.id;
  currentModelIndex = record.index;
  modelData = record.data;
  state.interactiveMeshes = record.interactiveMeshes;
  interactiveNodes = record.interactiveNodes;
  if (modelSelector) modelSelector.value = record.id;

  moduleDotBtns.forEach((btn, idx) => {
    const isActive = idx === record.index;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    btn.tabIndex = isActive ? 0 : -1;
  });

  updateExplodeButtonUI(record);
  positionLightsAndShadows(record.size, record.maxDim);
  syncUrlHash();
  updateInfoPaneContent(record.index, direction, duration);
  colorArcs.forEach((arc) => revertArcPreview(arc, false));
  updateColorPickerUI();
  updateAccessibleControls();
  window.dispatchEvent(new Event('macropad:model-change'));
}

// Custom modules come and go, which moves the ones after them along.
export function syncCurrentIndex() {
  const record = loadedModels.get(currentModelId);
  if (record) currentModelIndex = record.index;
}

export function computeArcMetrics(maxDim) {
  const camDist = Math.max(camera.position.distanceTo(controls.target), maxDim * 2);
  const halfH = camDist * Math.tan((camera.fov * DEG2RAD) / 2);
  const halfW = halfH * camera.aspect;

  const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  rightVec.y = 0;
  if (rightVec.lengthSq() < 1e-6) rightVec.set(1, 0, 0);
  else rightVec.normalize();

  const forwardVec = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  forwardVec.y = 0;
  if (forwardVec.lengthSq() < 1e-6) forwardVec.set(0, 0, -1);
  else forwardVec.normalize();

  return {
    rightVec,
    forwardVec,
    // Guarantee the model travels well past the left/right edges of the viewport
    spanX: halfW * 2.45 + maxDim * 1.9,
    arcY: halfH * 0.55 + maxDim * 0.45,
    arcZ: maxDim * 1.15,
  };
}

export function applyArcTransform(holder, u, metrics) {
  const curve = u * u;
  const offsetRight = u * metrics.spanX;
  const offsetY = -curve * metrics.arcY;
  const offsetDepth = -curve * metrics.arcZ;

  holder.position.set(0, offsetY, 0);
  holder.position.addScaledVector(metrics.rightVec, offsetRight);
  holder.position.addScaledVector(metrics.forwardVec, offsetDepth);
  holder.rotation.set(0, u * 0.52, -u * 0.2);
}

function disposeGhostHolder(holder) {
  if (!holder) return;
  holder.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((m) => {
      if (m && typeof m.dispose === 'function') {
        m.dispose();
      }
    });
  });
}

export async function loadModel(modelId, direction = 0) {
  if (state.hubConnected) return;
  const epoch = ++state.modelLoadEpoch;
  const isCurrent = () => epoch === state.modelLoadEpoch && !state.hubConnected;
  if (state.activeTransitionTween) {
    state.activeTransitionTween.kill();
    state.activeTransitionTween = null;
    loadedModels.forEach((record) => {
      record.holder.visible = record.id === currentModelId;
      record.holder.position.set(0, 0, 0);
      record.holder.rotation.set(0, 0, 0);
    });
  }
  const nextRecord = loadedModels.get(modelId) || await ensureModelReady(modelId);
  if (!isCurrent()) return false;
  if (nextRecord.snap) {
    // Still crumbling from a hub unplug: rebuild it before showing it again
    cancelHubSnap(nextRecord);
    stowHubRecord(nextRecord);
  }
  if (nextRecord.id === currentModelId && !state.activeTransitionTween) {
    return;
  }

  if (state.activeTransitionTween) {
    state.activeTransitionTween.kill();
    state.activeTransitionTween = null;
  }

  cancelAllGestures();

  const previousRecord = loadedModels.get(currentModelId);
  const wasExploded = Boolean(previousRecord?.isExploded || (previousRecord?.explodeProgress || 0) > 0.05);

  cancelExplode();
  if (wasExploded) {
    // 1. Immediately hide callout HUD to prevent frozen floating labels
    if (layerCalloutsEl) layerCalloutsEl.classList.remove('visible');
    highlightExplodedLayer(null);
    playExplodeSound(false);

    // 2. Smoothly collapse previous record in place before sliding
    const returnPos =
      state.preExplodeCameraState?.position ||
      computeCameraPresetState('hero', previousRecord.size, false).position;
    const returnTarget =
      state.preExplodeCameraState?.target ||
      computeCameraPresetState('hero', previousRecord.size, false).target;
    const returnPreset = state.preExplodeCameraState?.preset || 'hero';
    state.preExplodeCameraState = null;

    previousRecord.isExploded = false;
    previousRecord.explodeProgress = 0;
    updateExplodeButtonUI(previousRecord);

    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(controls.target);
    gsap.to(camera.position, {
      x: returnPos.x,
      y: returnPos.y,
      z: returnPos.z,
      duration: 0.28,
      ease: 'power2.inOut',
      onUpdate: () => controls.update(),
    });
    gsap.to(controls.target, {
      x: returnTarget.x,
      y: returnTarget.y,
      z: returnTarget.z,
      duration: 0.28,
      ease: 'power2.inOut',
      onComplete: () => {
        updateCameraPresetUI(returnPreset);
      },
    });

    const baseShadowW = previousRecord.size.x * 1.85;
    gsap.killTweensOf(contactShadow.scale);
    gsap.to(contactShadow.scale, {
      x: baseShadowW,
      duration: 0.28,
      ease: 'power2.inOut',
    });

    Object.values(previousRecord.explodeGroups || {}).forEach((group) => {
      gsap.killTweensOf(group.position);
      gsap.to(group.position, {
        x: 0,
        y: 0,
        z: 0,
        duration: 0.28,
        ease: 'power2.inOut',
      });
    });

    (previousRecord.stemEntries || []).forEach(({ mesh, basePos }) => {
      gsap.killTweensOf(mesh.position);
      gsap.to(mesh.position, {
        x: basePos.x,
        y: basePos.y,
        z: basePos.z,
        duration: 0.28,
        ease: 'power2.inOut',
      });
    });

    // Wait for the collapse animation to finish so the macropad is solidly assembled
    await new Promise((resolve) => setTimeout(resolve, motionReduced() ? 0 : 280));

    if (!isCurrent()) return false;

    // Ensure layers are cleanly at zero
    snapRecordToAssembled(previousRecord);
  }

  const previousHolder = currentModel;
  const incomingHolder = nextRecord.holder;

  // Hide any other preloaded models that might have been mid-transition
  loadedModels.forEach((record) => {
    if (record.holder !== previousHolder && record.holder !== incomingHolder) {
      record.holder.visible = false;
      record.holder.position.set(0, 0, 0);
      record.holder.rotation.set(0, 0, 0);
      snapRecordToAssembled(record);
    }
  });

  const autoDir =
    direction !== 0 ? direction : nextRecord.index >= currentModelIndex ? 1 : -1;
  const isTransitioning = previousHolder && previousHolder !== incomingHolder && autoDir !== 0;
  const transitionDuration = wasExploded ? 0.62 : 0.78;

  activateModelRecord(
    nextRecord,
    isTransitioning ? autoDir : 0,
    isTransitioning ? transitionDuration : 0,
  );
  incomingHolder.visible = true;

  if (isTransitioning) {
    playModuleTransitionSound(autoDir, transitionDuration);
    previousHolder.visible = true;
    previousHolder.position.set(0, 0, 0);
    previousHolder.rotation.set(0, 0, 0);

    const dirSign = autoDir > 0 ? 1 : -1;
    const metrics = computeArcMetrics(nextRecord.maxDim);
    const transitionState = { progress: 0 };

    applyArcTransform(incomingHolder, dirSign, metrics);

    state.activeTransitionTween = gsap.to(transitionState, {
      progress: 1,
      duration: transitionDuration,
      ease: 'power2.inOut',
      onUpdate: () => {
        if (!isCurrent()) return;
        const p = transitionState.progress;
        const uOut = -dirSign * p;
        const uIn = dirSign * (1 - p);
        applyArcTransform(previousHolder, uOut, metrics);
        applyArcTransform(incomingHolder, uIn, metrics);
      },
      onComplete: () => {
        if (!isCurrent()) return;
        incomingHolder.visible = true;
        incomingHolder.position.set(0, 0, 0);
        incomingHolder.rotation.set(0, 0, 0);
        incomingHolder.updateMatrixWorld(true);

        previousHolder.visible = false;
        previousHolder.position.set(0, 0, 0);
        previousHolder.rotation.set(0, 0, 0);
        snapRecordToAssembled(previousRecord);
        state.activeTransitionTween = null;
      },
    });
  } else {
    if (previousHolder && previousHolder !== incomingHolder) {
      previousHolder.visible = false;
      snapRecordToAssembled(previousRecord);
    }
    incomingHolder.position.set(0, 0, 0);
    incomingHolder.rotation.set(0, 0, 0);
  }
}

// ---------------------------------------------------------------------------
// UI wiring / resize / loop
// ---------------------------------------------------------------------------

export function stepModel(direction) {
  if (state.hubConnected) return;
  const nextIndex = (currentModelIndex + direction + MODELS.length) % MODELS.length;
  loadModel(MODELS[nextIndex].id, direction).catch((error) => showError(error));
}
