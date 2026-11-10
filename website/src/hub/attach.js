// Simulated USB plug / unplug while the hub is connected.
import { gsap } from 'gsap';
import { playUiClickSound } from '../audio/ui.js';
import { currentCameraPreset, tweenCameraTo, updateCameraPresetUI } from '../core/camera.js';
import { controls, positionLightsAndShadows } from '../core/scene.js';
import { triggerHaptic } from '../core/util.js';
import { hubSavedMaxDistance, settleHubTransition } from './connect.js';
import { hubLabelEls, syncHubAttachUI } from './hud.js';
import {
  HUB_JOIN_DURATION,
  HUB_SLIDE_M,
  computeHubCameraState,
  computeHubLayout,
  hubAttachedIds,
  hubPlugDirection,
  hubRecords,
  hubRestPose,
  hubRowNeighbours,
  killHubTweens,
  unsnapHubModule,
} from './layout.js';
import { SNAP_REFORM_S, cancelHubSnap, snapHubModule } from './snap.js';
import {
  hubTable,
  hubTableScale,
  placeHubShadow,
  setHubEmptyShown,
  stowDetachedHubRecords,
} from './stage.js';
import { cancelAllGestures } from '../interaction/gestures.js';
import { activateModelRecord, currentModelId, loadedModels } from '../models/carousel.js';
import { snapRecordToAssembled } from '../models/explode.js';
import { motion, motionReduced } from '../core/motion.js';
import { updateAccessibleControls } from '../ui/accessible-controls.js';
import { state } from '../state.js';
import { hideTooltip, setHovered } from '../ui/hover.js';

// Simulated USB attach / detach while the hub is connected: the joined modules
// slide to their new slots and the plugged module snaps on or pulls away
export function setHubModuleAttached(id, attached) {
  const record = loadedModels.get(id);
  if (!state.hubConnected || !state.hubLayout || !record) return;
  if (attached === hubAttachedIds.has(id)) return;

  if (state.hubTimeline) {
    state.hubTimeline.kill();
    state.hubTimeline = null;
  }
  settleHubTransition();
  cancelAllGestures();
  setHovered(null);
  hideTooltip();
  // Plugging a module back in mid-snap pulls it back together
  if (attached) cancelHubSnap(record);
  stowDetachedHubRecords();

  const previousLayout = state.hubLayout;
  if (attached) hubAttachedIds.add(id);
  else hubAttachedIds.delete(id);
  state.hubLayout = computeHubLayout();
  const records = hubRecords();
  if (previousLayout.empty) setHubEmptyShown(false);

  // Unplugging the focused module hands focus to its nearest neighbour, which is
  // the one that lifts back into the floating view on disconnect. With none left
  // focus stays put and that module re-forms on disconnect.
  if (attached && !hubAttachedIds.has(currentModelId)) {
    activateModelRecord(record);
  } else if (!attached && id === currentModelId && records.length) {
    const from = previousLayout.slots.get(id).position;
    const next = records.reduce((best, candidate) => {
      const d = previousLayout.slots.get(candidate.id).position.distanceTo(from);
      return !best || d < best.d ? { record: candidate, d } : best;
    }, null).record;
    activateModelRecord(next);
  }
  state.interactiveMeshes = records.flatMap((entry) => entry.interactiveMeshes);
  syncHubAttachUI();
  updateAccessibleControls();

  // Light and shadow the larger of the two assemblies until the move settles
  const lightLayout =
    previousLayout.maxDim > state.hubLayout.maxDim ? previousLayout : state.hubLayout;
  positionLightsAndShadows(lightLayout.size, lightLayout.maxDim, 0);

  state.hubTimeline = gsap.timeline({
    onComplete: () => {
      state.hubTimeline = null;
      stowDetachedHubRecords();
      positionLightsAndShadows(state.hubLayout.size, state.hubLayout.maxDim, 0);
    },
  });

  // An unplugged module crumbles to dust (or pulls away, with the snap turned
  // off) before the rest close the gap; a plugged one waits for its gap to open
  let shiftAt = 0;
  if (!attached) {
    const outward = hubPlugDirection(id, previousLayout);
    if (state.thanosSnapDisconnect && !motionReduced()) {
      shiftAt = snapHubModule(record, outward);
    } else {
      playUiClickSound('toggle', false);
      shiftAt = unsnapHubModule(record, outward);
    }
  }
  const shiftDuration = 0.55;
  // Unplugging from mid-row leaves a gap whose two sides pull together and
  // snap on magnetically; otherwise the row just recentres
  const { left, right } = attached ? {} : hubRowNeighbours(id, previousLayout);
  const closesGap = left && right;
  const shiftEase = closesGap ? motion.exit : motion.travel;

  // Everything still plugged in slides to its new slot and settles onto the table
  records.forEach((entry) => {
    if (entry === record) return;
    const slot = state.hubLayout.slots.get(entry.id);
    const rest = hubRestPose(entry);
    killHubTweens(entry);
    entry.holder.visible = true;
    placeHubShadow(entry, slot);
    gsap.killTweensOf(entry.hubShadowFade);
    entry.hubShadow.position.copy(entry.holder.position).setY(0.0002);
    const { x, y, z } = slot.position;
    state.hubTimeline.to(entry.holder.position, { x, y, z, duration: shiftDuration, ease: shiftEase }, shiftAt);
    state.hubTimeline.to(entry.holder.scale, { x: 1, y: 1, z: 1, duration: 0.2 }, shiftAt);
    state.hubTimeline.to(entry.root.rotation, { x: rest.angle, z: 0, duration: shiftDuration, ease: motion.travel }, shiftAt);
    state.hubTimeline.to(entry.root.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: shiftDuration, ease: motion.travel }, shiftAt);
    state.hubTimeline.to(entry.hubShadowFade, { value: 1, duration: 0.25 }, shiftAt);
  });

  if (closesGap) {
    state.hubTimeline.call(() => {
      playUiClickSound('toggle', true);
      triggerHaptic(6);
    }, null, shiftAt + shiftDuration - 0.02);
  }
  if (state.hubLayout.empty) {
    state.hubTimeline.call(() => setHubEmptyShown(true), null, shiftAt);
  }

  if (attached) {
    const { holder, root } = record;
    const slot = state.hubLayout.slots.get(id);
    const dir = hubPlugDirection(id, state.hubLayout);
    const { x, z } = slot.position;
    const rest = hubRestPose(record);
    snapRecordToAssembled(record);
    holder.rotation.set(0, 0, 0);
    root.rotation.set(rest.angle, 0, 0);
    root.position.copy(rest.position);
    placeHubShadow(record, slot);
    record.hubShadowFade.value = 0;

    // Hold off until its slot has opened, or it cuts through the neighbours that
    // are still sliding aside (a mid-row module overlaps them front to back)
    const at = records.length > 1 ? shiftAt + shiftDuration - 0.05 : 0.15;
    if (state.thanosSnapConnect && !motionReduced()) {
      // Its dust blows back in from outside and it re-forms in its slot
      holder.visible = false;
      holder.position.copy(slot.position);
      holder.scale.set(1, 1, 1);
      state.hubTimeline.call(() => {
        holder.visible = true;
        snapHubModule(record, dir, { reverse: true });
        gsap.to(record.hubShadowFade, { value: 1, duration: SNAP_REFORM_S * 0.6, delay: SNAP_REFORM_S * 0.4 });
      }, null, at);
      hubLabelEls.get(id)?.style.setProperty('--delay', `${Math.round((at + SNAP_REFORM_S) * 1000)}ms`);
    } else {
      // It slides in along the table and snaps on magnetically
      holder.visible = true;
      holder.position.copy(slot.position).addScaledVector(dir, HUB_SLIDE_M);
      holder.scale.setScalar(0.001);
      const contact = at + HUB_JOIN_DURATION;
      state.hubTimeline.to(holder.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power2.out' }, at);
      state.hubTimeline.to(record.hubShadowFade, { value: 1, duration: 0.25 }, at + 0.05);
      state.hubTimeline.to(holder.position, { x, z, duration: HUB_JOIN_DURATION, ease: motion.exit }, at);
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
      hubLabelEls.get(id)?.style.setProperty('--delay', `${Math.round(contact * 1000)}ms`);
    }
  }

  const table = hubTableScale(state.hubLayout);
  gsap.killTweensOf(hubTable.scale);
  state.hubTimeline.to(hubTable.scale, { x: table.x, y: table.y, duration: 0.6, ease: 'power2.inOut' }, shiftAt);

  // Reframe the resized assembly, keeping the chosen view
  const view = currentCameraPreset === 'custom' ? 'hero' : currentCameraPreset;
  const cameraState = computeHubCameraState(view);
  controls.maxDistance = Math.max(hubSavedMaxDistance ?? 0, cameraState.distance * 2.5);
  updateCameraPresetUI(view);
  state.hubTimeline.call(() => tweenCameraTo(cameraState, 0.8), null, shiftAt);
}
