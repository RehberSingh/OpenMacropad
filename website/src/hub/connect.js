// Connecting / disconnecting the hub: assembling and lifting modules.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs, updateColorPickerUI } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import {
  computeCameraPresetState,
  currentCameraPreset,
  setCameraPreset,
  tweenCameraTo,
  updateCameraPresetUI,
} from '../core/camera.js';
import { layerCalloutsEl } from '../core/dom.js';
import { camera, contactShadow, controls, positionLightsAndShadows } from '../core/scene.js';
import { triggerHaptic } from '../core/util.js';
import { hubLabelEls, syncHubAttachUI, updateHubToggleUI } from './hud.js';
import {
  HUB_JOIN_DURATION,
  HUB_JOIN_STAGGER,
  HUB_SLIDE_M,
  computeHubCameraState,
  computeHubLayout,
  hubAttachedIds,
  hubCentreRecord,
  hubJoinDirection,
  hubRecords,
  hubRestPose,
  killHubTweens,
  unsnapHubModule,
} from './layout.js';
import { SNAP_REFORM_S, cancelHubSnap, prewarmHubDust, snapHubModule } from './snap.js';
import {
  applyHubTableOpacity,
  hubTable,
  hubTableFade,
  layHubTable,
  placeHubShadow,
  setHubEmptyShown,
  singleShadowFade,
  stowDetachedHubRecords,
  stowHubRecord,
} from './stage.js';
import { cancelAllGestures } from '../interaction/gestures.js';
import { highlightExplodedLayer } from '../models/callouts.js';
import { activateModelRecord, currentModelId, loadedModels } from '../models/carousel.js';
import {
  cancelExplode,
  setRecordExploded,
  snapRecordToAssembled,
  updateExplodeButtonUI,
} from '../models/explode.js';
import { motion, motionReduced } from '../core/motion.js';
import { updateAccessibleControls } from '../ui/accessible-controls.js';
import { state } from '../state.js';
import { hideTooltip, setHovered } from '../ui/hover.js';
import { infoPaneOpen, setInfoPaneOpen } from '../ui/info-pane.js';

export let hubSavedMaxDistance = null;

function enterHubView(current) {
  if (current.isExploded || (current.explodeProgress || 0) > 0.005) {
    if (layerCalloutsEl) layerCalloutsEl.classList.remove('visible');
    highlightExplodedLayer(null);
    setRecordExploded(current, false, true);
  }
  state.preExplodeCameraState = null;
  if (infoPaneOpen) setInfoPaneOpen(false);
  closeAllColorArcs();
  setColorDropdownOpen(false);

  // Only modules the Pi reports join the assembly. The one on screen may not be
  // among them: it crumbles away and focus moves to the module nearest the
  // middle, which drops onto the table for the rest to join.
  state.hubLayout = computeHubLayout();
  const records = hubRecords();
  const departing = records.includes(current) ? null : current;
  const anchor = departing ? hubCentreRecord(records) : current;
  if (departing && anchor) activateModelRecord(anchor);
  syncHubAttachUI();
  state.interactiveMeshes = records.flatMap((record) => record.interactiveMeshes);
  prewarmHubDust(records);
  positionLightsAndShadows(state.hubLayout.size, state.hubLayout.maxDim, 0);
  contactShadow.visible = false;
  layHubTable();

  const cameraState = computeHubCameraState('hero');
  if (hubSavedMaxDistance === null) hubSavedMaxDistance = controls.maxDistance;
  controls.maxDistance = Math.max(hubSavedMaxDistance, cameraState.distance * 2.5);
  updateCameraPresetUI('hero');
  tweenCameraTo(cameraState, 0.9);

  playUiClickSound('drawer', true);
  state.hubTimeline = gsap.timeline({
    onComplete: () => {
      state.hubTimeline = null;
      stowDetachedHubRecords();
    },
  });
  state.hubTimeline.to(hubTableFade, { value: 1, duration: 0.6, onUpdate: applyHubTableOpacity }, 0);

  let goneAt = 0;
  if (departing) {
    const outward = new THREE.Vector3(1, 0, 0);
    goneAt = state.thanosSnapDisconnect && !motionReduced() ? snapHubModule(departing, outward) : unsnapHubModule(departing, outward);
  }
  if (!anchor) {
    // Pi detected but nothing plugged in: show the empty bay waiting for one
    state.hubTimeline.call(() => setHubEmptyShown(true), null, goneAt * 0.8);
    return;
  }

  const anchorSlot = state.hubLayout.slots.get(anchor.id);
  // A module dropping in waits for the departing one to get out of its way
  const settleDuration = departing ? goneAt + 0.4 : 0.8;
  records.forEach((record) => {
    killHubTweens(record);
    record.holder.rotation.set(0, 0, 0);
    placeHubShadow(record, state.hubLayout.slots.get(record.id));
  });
  const { x: ax, y: ay, z: az } = anchorSlot.position;
  const rest = hubRestPose(anchor);
  anchor.holder.visible = true;
  if (anchor === current) {
    // The focused module settles flat onto the table in its slot
    state.hubTimeline.to(anchor.holder.position, { x: ax, y: ay, z: az, duration: settleDuration, ease: motion.travel }, 0);
    state.hubTimeline.to(anchor.holder.scale, { x: 1, y: 1, z: 1, duration: 0.4 }, 0);
    state.hubTimeline.to(anchor.root.rotation, { x: rest.angle, z: 0, duration: settleDuration, ease: motion.travel }, 0);
    state.hubTimeline.to(anchor.root.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: settleDuration, ease: motion.travel }, 0);
  } else {
    // A module that is on the Pi drops into the middle slot instead
    const appearAt = settleDuration - 0.5;
    snapRecordToAssembled(anchor);
    anchor.root.rotation.set(rest.angle, 0, 0);
    anchor.root.position.copy(rest.position);
    anchor.holder.position.set(ax, ay + 0.03, az);
    anchor.holder.scale.setScalar(0.001);
    anchor.hubShadowFade.value = 0;
    state.hubTimeline.to(anchor.holder.scale, { x: 1, y: 1, z: 1, duration: 0.25, ease: 'power2.out' }, appearAt);
    state.hubTimeline.to(anchor.holder.position, { y: ay, duration: settleDuration - appearAt, ease: 'power2.in' }, appearAt);
  }
  state.hubTimeline.to(anchor.hubShadowFade, { value: 1, duration: 0.35, ease: 'power2.out' }, settleDuration - 0.3);
  state.hubTimeline.call(() => {
    playUiClickSound('toggle', false);
    triggerHaptic(5);
  }, null, settleDuration - 0.04);
  hubLabelEls.get(anchor.id)?.style.setProperty('--delay', `${Math.round(settleDuration * 1000)}ms`);

  // The rest slide in along the table one by one, nearest first, and snap on
  const joiners = records
    .filter((record) => record !== anchor)
    .sort((a, b) => {
      const pa = state.hubLayout.slots.get(a.id).position;
      const pb = state.hubLayout.slots.get(b.id).position;
      return pa.distanceTo(anchorSlot.position) - pb.distanceTo(anchorSlot.position);
    });

  joiners.forEach((record, i) => {
    const { holder, root } = record;
    const slot = state.hubLayout.slots.get(record.id);
    const dir = hubJoinDirection(slot, anchorSlot);
    const rest = hubRestPose(record);

    snapRecordToAssembled(record);
    root.rotation.set(rest.angle, 0, 0);
    root.position.copy(rest.position);
    holder.visible = true;
    holder.position.copy(slot.position).addScaledVector(dir, HUB_SLIDE_M);
    holder.scale.setScalar(0.001);
    record.hubShadowFade.value = 0;

    queueMagneticJoin(record, dir, settleDuration - 0.2 + i * HUB_JOIN_STAGGER);
  });
}

// A module that starts HUB_SLIDE_M out along `dir` grows in, slides to its
// slot and snaps onto its neighbour, starting at `at` on the hub timeline
export function queueMagneticJoin(record, dir, at) {
  const { holder } = record;
  const { x, z } = state.hubLayout.slots.get(record.id).position;
  const contact = at + HUB_JOIN_DURATION;
  state.hubTimeline.to(holder.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power2.out' }, at);
  state.hubTimeline.to(record.hubShadowFade, { value: 1, duration: 0.25 }, at + 0.05);
  // Accelerate into the neighbour like it is being pulled by the magnets...
  state.hubTimeline.to(holder.position, { x, z, duration: HUB_JOIN_DURATION, ease: motion.exit }, at);
  // ...then a tiny recoil off the contact face
  state.hubTimeline.to(holder.position, {
    x: x + dir.x * 0.0012,
    z: z + dir.z * 0.0012,
    duration: 0.05,
    ease: 'power1.out',
  }, contact);
  state.hubTimeline.to(holder.position, { x, z, duration: 0.12, ease: 'power2.in' }, contact + 0.05);
  state.hubTimeline.call(() => {
    playUiClickSound('toggle', true);
    triggerHaptic(6);
  }, null, contact - 0.02);
  hubLabelEls.get(record.id)?.style.setProperty('--delay', `${Math.round(contact * 1000)}ms`);
}

function exitHubView(current) {
  const records = hubRecords();
  state.interactiveMeshes = current.interactiveMeshes;
  playUiClickSound('drawer', false);

  // The focused module is off the Pi when the hub is empty; it re-forms from
  // dust (or slides back in, with the connect snap turned off) instead of
  // lifting off the table
  const restoring = !hubAttachedIds.has(current.id);
  const anchorSlot = state.hubLayout.slots.get(current.id) || { position: new THREE.Vector3() };
  setHubEmptyShown(false);
  if (restoring) {
    cancelHubSnap(current);
    stowHubRecord(current);
  }
  state.hubTimeline = gsap.timeline({
    onComplete: () => {
      document.body.classList.remove('hub-exiting');
      state.hubTimeline = null;
      records.forEach((record) => {
        if (record.hubShadow) record.hubShadow.visible = false;
        if (record === current) return;
        record.holder.visible = false;
        record.holder.position.set(0, 0, 0);
        record.holder.scale.set(1, 1, 1);
        record.root.position.copy(record.baseRootPosition);
        record.root.rotation.set(record.baseRootRotX, 0, record.baseRootRotZ);
      });
      hubTableFade.value = 0;
      applyHubTableOpacity();
      hubTable.visible = false;
      if (hubSavedMaxDistance !== null) controls.maxDistance = hubSavedMaxDistance;
      hubSavedMaxDistance = null;
      state.hubLayout = null;
    },
  });

  // Pull the others off the magnets, furthest first
  const leavers = records
    .filter((record) => record !== current && record.holder.visible)
    .sort((a, b) => {
      const pa = state.hubLayout.slots.get(a.id).position;
      const pb = state.hubLayout.slots.get(b.id).position;
      return pb.distanceTo(anchorSlot.position) - pa.distanceTo(anchorSlot.position);
    });

  leavers.forEach((record, i) => {
    const { holder } = record;
    const slot = state.hubLayout.slots.get(record.id);
    const dir = hubJoinDirection(slot, anchorSlot);
    const at = i * 0.1;
    killHubTweens(record);
    state.hubTimeline.to(holder.position, {
      x: holder.position.x + dir.x * HUB_SLIDE_M,
      z: holder.position.z + dir.z * HUB_SLIDE_M,
      duration: 0.4,
      ease: 'power2.out',
    }, at);
    state.hubTimeline.to(holder.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.2, ease: 'power2.in' }, at + 0.2);
    if (record.hubShadowFade) {
      state.hubTimeline.to(record.hubShadowFade, { value: 0, duration: 0.25 }, at + 0.15);
    }
  });

  // Then lift the focused module off the table and back into its floating pose
  const liftAt = leavers.length ? (leavers.length - 1) * 0.1 + 0.3 : 0;
  const liftDuration = restoring && state.thanosSnapConnect && !motionReduced() ? SNAP_REFORM_S : 0.8;
  const base = current.baseRootPosition;
  if (restoring && state.thanosSnapConnect && !motionReduced()) {
    state.hubTimeline.call(() => {
      current.holder.visible = true;
      snapHubModule(current, new THREE.Vector3(1, 0, 0), { reverse: true });
    }, null, liftAt);
  } else if (restoring) {
    // Grows back in from where it pulled away to
    current.holder.visible = true;
    current.holder.position.set(HUB_SLIDE_M, 0, 0);
    current.holder.scale.setScalar(0.001);
    state.hubTimeline.to(current.holder.scale, { x: 1, y: 1, z: 1, duration: 0.25, ease: 'power2.out' }, liftAt);
    state.hubTimeline.to(current.holder.position, { x: 0, duration: liftDuration, ease: motion.enter }, liftAt);
  } else {
    killHubTweens(current);
    state.hubTimeline.to(current.holder.position, { x: 0, y: 0, z: 0, duration: liftDuration, ease: motion.travel }, liftAt);
    state.hubTimeline.to(current.holder.scale, { x: 1, y: 1, z: 1, duration: 0.3 }, liftAt);
    state.hubTimeline.to(current.root.rotation, { x: current.baseRootRotX, z: current.baseRootRotZ, duration: liftDuration, ease: motion.travel }, liftAt);
    state.hubTimeline.to(current.root.position, { x: base.x, y: base.y, z: base.z, duration: liftDuration, ease: motion.travel }, liftAt);
    if (current.hubShadowFade) {
      state.hubTimeline.to(current.hubShadowFade, { value: 0, duration: 0.25 }, liftAt);
    }
  }
  state.hubTimeline.to(hubTableFade, { value: 0, duration: 0.5, onUpdate: applyHubTableOpacity }, liftAt);
  state.hubTimeline.call(() => {
    positionLightsAndShadows(current.size, current.maxDim);
    singleShadowFade.value = 0;
    contactShadow.visible = true;
  }, null, liftAt + 0.2);
  state.hubTimeline.to(singleShadowFade, { value: 1, duration: liftDuration - 0.2 }, liftAt + 0.2);

  updateCameraPresetUI('hero');
  state.hubTimeline.call(() => {
    tweenCameraTo(computeCameraPresetState('hero', current.size, false), 0.96);
  }, null, Math.max(0, liftAt - 0.15));
  updateExplodeButtonUI(current);
  updateColorPickerUI();
}

// Cancel child effects as well as parent callbacks, then normalize visibility.
export function settleHubTransition() {
  state.hubTimeline?.kill();
  state.hubTimeline = null;
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(controls.target);
  gsap.killTweensOf(hubTableFade);
  gsap.killTweensOf(hubTable.scale);
  if (state.hubConnected && state.hubLayout) {
    hubTableFade.value = 1;
    applyHubTableOpacity();
  }
  gsap.killTweensOf(singleShadowFade);
  loadedModels.forEach((record) => {
    cancelHubSnap(record);
    killHubTweens(record);
    if (record.hubShadowFade) gsap.killTweensOf(record.hubShadowFade);
    record.holder.scale.set(1, 1, 1);
    record.holder.rotation.set(0, 0, 0);
    const slot = state.hubConnected && state.hubLayout?.slots.get(record.id);
    if (slot) {
      const rest = hubRestPose(record);
      record.holder.visible = true;
      record.holder.position.copy(slot.position);
      record.root.position.copy(rest.position);
      record.root.rotation.set(rest.angle, 0, 0);
      placeHubShadow(record, slot);
      record.hubShadowFade.value = 1;
    } else {
      stowHubRecord(record);
      if (!state.hubConnected && record.id === currentModelId) record.holder.visible = true;
    }
  });
}

export function setHubConnected(connected) {
  const next = Boolean(connected);
  if (next && (!state.modelsReady || !state.hubAvailable)) return;
  if (next === state.hubConnected) return;
  const current = loadedModels.get(currentModelId);
  if (!current) return;

  cancelExplode(current);
  ++state.modelLoadEpoch;
  ++state.urlLoadEpoch;
  state.isApplyingUrlHash = false;
  if (state.activeTransitionTween) {
    // Finish any module carousel slide so every holder is at rest
    state.activeTransitionTween.progress(1);
    state.activeTransitionTween?.kill();
    state.activeTransitionTween = null;
  }
  if (state.hubTimeline) {
    state.hubTimeline.kill();
    state.hubTimeline = null;
  }
  document.body.classList.remove('hub-exiting');
  settleHubTransition();
  if (!next && !state.hubLayout) return;

  cancelAllGestures();
  setHovered(null);
  hideTooltip();

  state.hubConnected = next;
  document.body.classList.toggle('hub-mode', state.hubConnected);
  updateHubToggleUI();

  if (state.hubConnected) {
    enterHubView(current);
  } else {
    document.body.classList.add('hub-exiting');
    exitHubView(current);
  }
  updateAccessibleControls();
}

export function relayoutHub() {
  if (!state.hubConnected || state.hubTimeline || !state.hubLayout) return;
  const next = computeHubLayout();
  if (next.cols === state.hubLayout.cols) return;

  // Orientation flipped between a row and a grid: snap modules into the new slots
  state.hubLayout = next;
  hubRecords().forEach((record) => {
    const slot = state.hubLayout.slots.get(record.id);
    record.holder.position.copy(slot.position);
    placeHubShadow(record, slot);
  });
  layHubTable();
  positionLightsAndShadows(state.hubLayout.size, state.hubLayout.maxDim, 0);
  setCameraPreset(currentCameraPreset === 'custom' ? 'hero' : currentCameraPreset, false);
}
