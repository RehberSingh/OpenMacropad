// Camera presets, framing and camera tweens.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { cameraPresetBtns } from './dom.js';
import { camera, controls } from './scene.js';
import { DEG2RAD } from './util.js';
import { computeHubCameraState } from '../hub/layout.js';
import { currentModelId, loadedModels } from '../models/carousel.js';
import { state } from '../state.js';
import { infoPaneOpen, updateCameraViewOffset } from '../ui/info-pane.js';

export let currentCameraPreset = 'hero';

export function computeCameraPresetState(view = 'hero', size, isExploded = false) {
  const maxDim = Math.max(size.x, size.y, size.z);
  const fitDistance =
    (maxDim * 0.5) / Math.tan((camera.fov * DEG2RAD) / 2);
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  // Zoom out on portrait/mobile viewports so the full macropad has breathing room
  const mobileZoomOut =
    aspect < 1
      ? THREE.MathUtils.clamp(0.7 / Math.max(aspect, 0.42), 1.2, 1.5)
      : 1.0;
  const explodeZoom = isExploded ? (aspect < 1 ? 1.32 : 1.22) : 1.0;
  const baseDistance = fitDistance * 1.72 * mobileZoomOut;
  const distance = baseDistance * explodeZoom;
  const target = new THREE.Vector3(0, 0, 0);

  let direction;
  if (view === 'top') {
    // Face-on orthogonal view tilted 26 degrees matching the macropad body
    direction = new THREE.Vector3(0.0, 0.90, 0.44).normalize();
  } else if (view === 'side') {
    // Eye-level mechanical silhouette profile view
    direction = new THREE.Vector3(1.0, 0.12, 0.16).normalize();
  } else {
    // Sleek hardware-ad hero camera angle looking at the tilted hovering macropad
    direction = new THREE.Vector3(-0.32, 0.44, 1.0).normalize();
  }

  const position = target.clone().addScaledVector(direction, distance);
  return { maxDim, baseDistance, distance, target, position };
}

function computeDefaultCameraState(size, isExploded = false) {
  return computeCameraPresetState('hero', size, isExploded);
}

export function updateCameraPresetUI(view) {
  currentCameraPreset = view;
  cameraPresetBtns.forEach((btn) => {
    const isActive = btn.dataset.view === view;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

export function setCameraPreset(view = 'hero', animate = true) {
  state.preExplodeCameraState = null;
  updateCameraPresetUI(view);
  const record = loadedModels.get(currentModelId);
  if (!record) return;
  const { target, position } = state.hubConnected
    ? computeHubCameraState(view)
    : computeCameraPresetState(view, record.size, Boolean(record.isExploded));
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(controls.target);
  if (animate) {
    gsap.to(camera.position, {
      x: position.x,
      y: position.y,
      z: position.z,
      duration: 0.68,
      ease: 'power3.inOut',
    });
    gsap.to(controls.target, {
      x: target.x,
      y: target.y,
      z: target.z,
      duration: 0.68,
      ease: 'power3.inOut',
    });
  } else {
    camera.position.copy(position);
    controls.target.copy(target);
    controls.update();
  }
}

export function frameModel(size) {
  const { maxDim, baseDistance, target, position } = computeCameraPresetState(
    'hero',
    size,
    false,
  );

  camera.position.copy(position);
  // minDistance keeps the camera a few centimetres from the model, so a near
  // plane of ~3 mm clips nothing and buys 10x the depth precision of maxDim/400;
  // coarser depth made coplanar switch-housing faces flicker as the model bobs
  camera.near = Math.max(maxDim / 40, 0.0001);
  camera.far = Math.max(maxDim * 60, 5);
  camera.updateProjectionMatrix();
  if (infoPaneOpen) {
    updateCameraViewOffset();
  }

  controls.target.copy(target);
  controls.minDistance = baseDistance * 0.32;
  controls.maxDistance = baseDistance * 4.5;
  controls.update();
}

export function resetCameraView(animate = true) {
  setCameraPreset('hero', animate);
}

export function tweenCameraTo({ position, target }, duration) {
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(controls.target);
  gsap.to(camera.position, {
    x: position.x,
    y: position.y,
    z: position.z,
    duration,
    ease: 'power3.inOut',
    onUpdate: () => controls.update(),
  });
  gsap.to(controls.target, {
    x: target.x,
    y: target.y,
    z: target.z,
    duration,
    ease: 'power3.inOut',
  });
}

// Preserve the user's orbit and relative zoom while adapting to portrait width.
export function reframeViewport(previousAspect) {
  const record = loadedModels.get(currentModelId);
  if (!record || state.hubTimeline || state.activeTransitionTween) return;
  const portraitScale = (aspect) => aspect < 1
    ? THREE.MathUtils.clamp(0.7 / Math.max(aspect, 0.42), 1.2, 1.5) : 1;
  const ratio = portraitScale(camera.aspect) / portraitScale(previousAspect);
  if (state.hubConnected && currentCameraPreset !== 'custom') {
    setCameraPreset(currentCameraPreset, false);
    return;
  }
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(controls.target);
  camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);
  controls.minDistance *= ratio;
  controls.maxDistance *= ratio;
  if (state.preExplodeCameraState) {
    const saved = state.preExplodeCameraState;
    saved.position.sub(saved.target).multiplyScalar(ratio).add(saved.target);
  }
  controls.update();
}
