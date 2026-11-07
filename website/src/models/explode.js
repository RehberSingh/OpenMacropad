// Exploded view: layer offsets, tween, explode button and scrubber.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { playExplodeSound, playLayerFocusSound } from '../audio/ui.js';
import { closeAllColorArcs } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import {
  computeCameraPresetState,
  currentCameraPreset,
  updateCameraPresetUI,
} from '../core/camera.js';
import {
  explodeFillEl,
  explodeScrubberEl,
  explodeThumbEl,
  explodeToggleBtn,
  layerCalloutsEl,
  leftNavEl,
  rightNavEl,
} from '../core/dom.js';
import { camera, contactShadow, controls } from '../core/scene.js';
import { triggerHaptic } from '../core/util.js';
import { initLayerCalloutsDom, updateLayerCalloutsPositions } from './callouts.js';
import { currentModelId, loadedModels } from './carousel.js';
import { syncUrlHash } from './manifest.js';
import { state } from '../state.js';

export const EXPLODE_OFFSETS_M = {
  baseCase: { x: -0.026, y: -0.044, z: -0.005 },
  pcb: { x: -0.013, y: -0.020, z: -0.003 },
  switches: { x: 0.0, y: 0.006, z: 0.0 },
  faceplate: { x: 0.013, y: 0.034, z: 0.003 },
  controls: { x: 0.026, y: 0.062, z: 0.005 },
};

const EXPLODED_CAMERA_DIR = new THREE.Vector3(0.88, 0.16, 0.44).normalize();

let activeExplodeTween = null;
let lastScrubberSoundDetent = -1;

function updateSideNavVisibility() {
  const record = loadedModels.get(currentModelId);
  const isExploded = Boolean(record?.isExploded || (record?.explodeProgress || 0) > 0.05);
  document.body.classList.toggle('exploded-mode', isExploded);
  if (isExploded) {
    closeAllColorArcs();
    setColorDropdownOpen(false);
  }
  if (leftNavEl) {
    leftNavEl.classList.toggle('hidden-exploded', isExploded);
    leftNavEl.setAttribute('aria-hidden', isExploded ? 'true' : 'false');
  }
  if (rightNavEl) {
    rightNavEl.classList.toggle('hidden-exploded', isExploded);
    rightNavEl.setAttribute('aria-hidden', isExploded ? 'true' : 'false');
  }
}

export function updateExplodeButtonUI(record) {
  if (!explodeToggleBtn) return;
  const supported = Boolean(record?.explodeGroups);
  explodeToggleBtn.classList.toggle('hidden', !supported);
  const isExplodedMode = Boolean(supported && record?.isExploded);
  explodeToggleBtn.classList.toggle('active', isExplodedMode);
  explodeToggleBtn.setAttribute('aria-pressed', isExplodedMode ? 'true' : 'false');
  updateExplodeScrubberUI(record?.explodeProgress ?? (isExplodedMode ? 1 : 0), isExplodedMode);
  updateSideNavVisibility();
}

function updateExplodeScrubberUI(progress, isExplodedMode) {
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  const pct = Math.round(p * 100);

  if (explodeFillEl) {
    explodeFillEl.style.height = `${pct}%`;
  }
  if (explodeThumbEl) {
    explodeThumbEl.style.bottom = `${pct}%`;
  }

  if (explodeScrubberEl) {
    const record = loadedModels.get(currentModelId);
    const supported = Boolean(record?.explodeGroups);
    const visible = supported && (isExplodedMode ?? Boolean(record?.isExploded));
    explodeScrubberEl.classList.toggle('visible', visible);
    explodeScrubberEl.setAttribute('aria-valuenow', pct);
  }
}

export function applyRecordExplodeProgress(record, progress) {
  if (!record?.explodeGroups) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  record.explodeProgress = p;

  Object.entries(EXPLODE_OFFSETS_M).forEach(([key, offset]) => {
    const group = record.explodeGroups[key];
    if (!group) return;
    group.position.set(offset.x * p, offset.y * p, offset.z * p);
  });

  // Keep switch stems seated inside the switch housings when exploding keycaps
  const stemDelta = {
    x: EXPLODE_OFFSETS_M.switches.x - EXPLODE_OFFSETS_M.controls.x,
    y: EXPLODE_OFFSETS_M.switches.y - EXPLODE_OFFSETS_M.controls.y,
    z: EXPLODE_OFFSETS_M.switches.z - EXPLODE_OFFSETS_M.controls.z,
  };
  (record.stemEntries || []).forEach(({ mesh, basePos, scale }) => {
    mesh.position.set(
      basePos.x + (stemDelta.x / (scale.x || 1)) * p,
      basePos.y + (stemDelta.y / (scale.y || 1)) * p,
      basePos.z + (stemDelta.z / (scale.z || 1)) * p,
    );
  });

  const baseShadowW = record.size.x * 1.85;
  if (record.id === currentModelId && !state.hubConnected) {
    contactShadow.scale.x = baseShadowW * (1 + 0.4 * p);
  }

  if (record.id === currentModelId) {
    updateExplodeButtonUI(record);

    if (layerCalloutsEl) {
      const showCallouts = p > 0.08;
      layerCalloutsEl.classList.toggle('visible', showCallouts);
      const calloutAlpha = THREE.MathUtils.clamp((p - 0.08) / 0.32, 0, 1);
      layerCalloutsEl.style.opacity = calloutAlpha.toFixed(3);
      if (showCallouts) {
        initLayerCalloutsDom();
        updateLayerCalloutsPositions();
      }
    }

    // Physical detent audio ticks when scrubbing through 5 discrete assembly layers
    const detentStep = Math.round(p * 4);
    if (detentStep !== lastScrubberSoundDetent) {
      lastScrubberSoundDetent = detentStep;
      if (p > 0.04 && p < 0.96) {
        playLayerFocusSound(true);
        triggerHaptic(4);
      }
    }
  }
}

function computeExplodedCameraPosition(record) {
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  const maxDim = Math.max(record.size.x, record.size.y, record.size.z);
  const fovRad = (camera.fov * Math.PI) / 180;
  const fitDistance = maxDim / 2 / Math.tan(fovRad / 2);
  const mobileZoomOut = aspect < 0.75 ? 1.48 : aspect < 1.0 ? 1.3 : 1.0;
  const explodedDistance = THREE.MathUtils.clamp(
    fitDistance * 1.68 * mobileZoomOut * (aspect < 1 ? 1.34 : 1.24),
    controls.minDistance,
    controls.maxDistance,
  );
  const targetControlsTarget = new THREE.Vector3(0, 0.006, 0);
  const targetCamPos = targetControlsTarget.clone().addScaledVector(
    EXPLODED_CAMERA_DIR,
    explodedDistance,
  );
  return { targetCamPos, targetControlsTarget };
}

function animateExplodeTo(record, targetProgress, duration = 0.76) {
  if (!record?.explodeGroups) return;
  if (activeExplodeTween) {
    activeExplodeTween.kill();
    activeExplodeTween = null;
  }

  const p = THREE.MathUtils.clamp(targetProgress, 0, 1);
  const isOpening = p > 0.5;
  record.isExploded = isOpening;

  if (record.id === currentModelId) {
    syncUrlHash();
    if (duration > 0) {
      playExplodeSound(isOpening);
    }

    if (isOpening) {
      if (!state.preExplodeCameraState) {
        state.preExplodeCameraState = {
          position: camera.position.clone(),
          target: controls.target.clone(),
          preset: currentCameraPreset,
        };
      }
      const { targetCamPos, targetControlsTarget } = computeExplodedCameraPosition(record);
      updateCameraPresetUI('');

      gsap.killTweensOf(camera.position);
      gsap.killTweensOf(controls.target);
      if (duration > 0) {
        gsap.to(camera.position, {
          x: targetCamPos.x,
          y: targetCamPos.y,
          z: targetCamPos.z,
          duration,
          ease: 'power3.inOut',
          onUpdate: () => controls.update(),
        });
        gsap.to(controls.target, {
          x: targetControlsTarget.x,
          y: targetControlsTarget.y,
          z: targetControlsTarget.z,
          duration,
          ease: 'power3.inOut',
        });
      } else {
        camera.position.copy(targetCamPos);
        controls.target.copy(targetControlsTarget);
        controls.update();
      }
    } else {
      const returnPos =
        state.preExplodeCameraState?.position ||
        computeCameraPresetState('hero', record.size, false).position;
      const returnTarget =
        state.preExplodeCameraState?.target ||
        computeCameraPresetState('hero', record.size, false).target;
      const returnPreset = state.preExplodeCameraState?.preset || 'hero';

      gsap.killTweensOf(camera.position);
      gsap.killTweensOf(controls.target);
      if (duration > 0) {
        gsap.to(camera.position, {
          x: returnPos.x,
          y: returnPos.y,
          z: returnPos.z,
          duration,
          ease: 'power3.inOut',
          onUpdate: () => controls.update(),
        });
        gsap.to(controls.target, {
          x: returnTarget.x,
          y: returnTarget.y,
          z: returnTarget.z,
          duration,
          ease: 'power3.inOut',
          onComplete: () => {
            updateCameraPresetUI(returnPreset);
          },
        });
      } else {
        camera.position.copy(returnPos);
        controls.target.copy(returnTarget);
        controls.update();
        updateCameraPresetUI(returnPreset);
      }
      state.preExplodeCameraState = null;
    }
  }

  if (duration > 0) {
    const animObj = { progress: record.explodeProgress || 0 };
    activeExplodeTween = gsap.to(animObj, {
      progress: p,
      duration,
      ease: 'power3.inOut',
      onUpdate: () => {
        applyRecordExplodeProgress(record, animObj.progress);
      },
      onComplete: () => {
        activeExplodeTween = null;
        applyRecordExplodeProgress(record, p);
      },
    });
  } else {
    applyRecordExplodeProgress(record, p);
  }
}

export function setRecordExploded(record, exploded, animate = true) {
  record.isExploded = Boolean(exploded);
  const target = exploded ? 1.0 : 0.0;
  animateExplodeTo(record, target, animate ? 0.76 : 0);
  updateExplodeButtonUI(record);
}

export function cancelExplode(record) {
  if (activeExplodeTween) {
    activeExplodeTween.kill();
    activeExplodeTween = null;
  }
  if (record) snapRecordToAssembled(record);
}

export function snapRecordToAssembled(record) {
  if (!record?.explodeGroups) return;
  record.isExploded = false;
  record.explodeProgress = 0;
  if (record.id === currentModelId && !state.hubConnected) contactShadow.scale.x = record.size.x * 1.85;
  if (record.id === currentModelId) {
    updateExplodeButtonUI(record);
    updateExplodeScrubberUI(0);
  }
  Object.values(record.explodeGroups).forEach((group) => {
    gsap.killTweensOf(group.position);
    group.position.set(0, 0, 0);
  });
  (record.stemEntries || []).forEach(({ mesh, basePos }) => {
    gsap.killTweensOf(mesh.position);
    mesh.position.copy(basePos);
  });
}

// Runs once from main.js, in the original load order
export function setupExplode() {
  if (explodeScrubberEl) {
    let isDraggingScrubber = false;
    let dragPointerId = null;
    let dragStartClientY = 0;
    let dragStartProgress = 0;
    let dragIsThumbTarget = false;

    const onScrubberPointerMove = (e) => {
      if (!isDraggingScrubber || e.pointerId !== dragPointerId) return;
      e.preventDefault();
      const record = loadedModels.get(currentModelId);
      if (!record?.explodeGroups) return;

      const rect = explodeScrubberEl.getBoundingClientRect();
      if (rect.height <= 0) return;

      let nextProgress;
      if (dragIsThumbTarget) {
        // Relative drag from where user grabbed the thumb - ZERO JUMP on click!
        const deltaY = e.clientY - dragStartClientY;
        nextProgress = THREE.MathUtils.clamp(dragStartProgress - (deltaY / rect.height), 0, 1);
      } else {
        // Direct track positioning
        nextProgress = THREE.MathUtils.clamp((rect.bottom - e.clientY) / rect.height, 0, 1);
      }

      if (activeExplodeTween) {
        activeExplodeTween.kill();
        activeExplodeTween = null;
      }

      applyRecordExplodeProgress(record, nextProgress);
      updateExplodeScrubberUI(nextProgress, true);
    };

    const endScrubberDrag = (e) => {
      if (!isDraggingScrubber || (e?.pointerId !== undefined && e.pointerId !== dragPointerId)) return;
      isDraggingScrubber = false;
      const pointerId = dragPointerId;
      dragPointerId = null;
      if (explodeScrubberEl.hasPointerCapture(pointerId)) explodeScrubberEl.releasePointerCapture(pointerId);
      explodeScrubberEl.classList.remove('dragging');
      document.body.style.userSelect = '';
      document.body.style.webkitUserSelect = '';
      if (controls) controls.enabled = true;

      window.removeEventListener('pointermove', onScrubberPointerMove);
      window.removeEventListener('pointerup', endScrubberDrag);
      window.removeEventListener('pointercancel', endScrubberDrag);
      window.removeEventListener('blur', endScrubberDrag);

      const record = loadedModels.get(currentModelId);
      if (record) {
        updateExplodeButtonUI(record);
        syncUrlHash();
      }
    };

    const startScrubberDrag = (e) => {
      e.preventDefault();
      e.stopPropagation();

      const record = loadedModels.get(currentModelId);
      if (!record?.explodeGroups) return;

      if (isDraggingScrubber || (e.pointerType === 'mouse' && e.button !== 0)) return;
      isDraggingScrubber = true;
      dragPointerId = e.pointerId;
      explodeScrubberEl.setPointerCapture(e.pointerId);
      explodeScrubberEl.classList.add('dragging');
      document.body.style.userSelect = 'none';
      document.body.style.webkitUserSelect = 'none';
      if (controls) controls.enabled = false;

      const rect = explodeScrubberEl.getBoundingClientRect();
      dragStartClientY = e.clientY;
      dragStartProgress = record.explodeProgress ?? 1;

      // Check if user clicked on or near the thumb
      const isThumb = e.target === explodeThumbEl || Boolean(e.target?.closest?.('#explode-thumb'));
      dragIsThumbTarget = isThumb;

      if (!isThumb && rect.height > 0) {
        // Clicked on the track: move to that point
        const nextProgress = THREE.MathUtils.clamp((rect.bottom - e.clientY) / rect.height, 0, 1);
        dragStartProgress = nextProgress;
        if (activeExplodeTween) {
          activeExplodeTween.kill();
          activeExplodeTween = null;
        }
        applyRecordExplodeProgress(record, nextProgress);
        updateExplodeScrubberUI(nextProgress, true);
      }

      window.addEventListener('pointermove', onScrubberPointerMove, { passive: false });
      window.addEventListener('pointerup', endScrubberDrag, { passive: false });
      window.addEventListener('pointercancel', endScrubberDrag, { passive: false });
      window.addEventListener('blur', endScrubberDrag);
    };

    explodeScrubberEl.addEventListener('pointerdown', startScrubberDrag);
    explodeScrubberEl.addEventListener('lostpointercapture', endScrubberDrag);

    explodeScrubberEl.addEventListener('keydown', (e) => {
      let delta = 0;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') delta = 0.05;
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') delta = -0.05;
      else if (e.key === 'PageUp') delta = 0.2;
      else if (e.key === 'PageDown') delta = -0.2;
      else if (e.key === 'Home') delta = -1;
      else if (e.key === 'End') delta = 1;
      else return;

      e.preventDefault();
      e.stopPropagation();
      const record = loadedModels.get(currentModelId);
      if (!record?.explodeGroups) return;
      if (activeExplodeTween) {
        activeExplodeTween.kill();
        activeExplodeTween = null;
      }
      const current = record.explodeProgress ?? 0;
      const nextVal = THREE.MathUtils.clamp(current + delta, 0, 1);
      applyRecordExplodeProgress(record, nextVal);
      record.isExploded = nextVal > 0.05;
      updateExplodeButtonUI(record);
      syncUrlHash();
    });
  }
}
