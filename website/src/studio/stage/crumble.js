// A part leaving the board crumbles to dust, the way a module unplugged from
// the hub does (hub/snap.js): a ragged front sweeps across it from the side
// the wind blows to, and its grains let go and blow away.
import * as THREE from "three";
import { playDustSound } from "../../audio/ui.js";
import { SNAP_DUST_LIFE_S, createDustPoints, installDissolve, sampleDust } from "../../hub/snap.js";

const DISSOLVE = 0.7; // seconds for the front to cross a part
const GRAINS = 1600;
const GRAIN_SIZE = 0.0006; // m
const SOUND_GAP = 150; // ms: a row of parts going at once makes one sound

// Grains per part shape (and caps on or off), in its model's space
const grains = new Map();
let lastSound = 0;

function shapeKey(part, skip) {
  const ids = [];
  part.model.traverse((o) => {
    if (o.isMesh && o.visible && !skip(o)) ids.push(o.geometry.uuid);
  });
  return ids.join();
}

// Starts `part` crumbling where it is, its dust carried on `wind` (world
// space, m/s). `view` is { renderer, camera }; the dust goes into `scene`.
// Returns { step(dt): still going, dispose() }.
export function crumble(part, scene, view, wind) {
  const skip = (o) => o === part.hit;
  part.ownMaterials();
  part.dissolve ||= installDissolve(part.model, { skip });
  const { uniforms, depthMaterial } = part.dissolve;

  part.model.updateMatrixWorld(true);
  const key = shapeKey(part, skip);
  if (!grains.has(key)) grains.set(key, sampleDust(part.model, GRAINS, skip));

  // The front starts on the side the wind blows to, so the dust blows clear
  // of what is left
  const box = new THREE.Box3();
  part.model.traverse((o) => {
    if (o.isMesh && o.visible && !skip(o)) box.expandByObject(o);
  });
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const sweep = wind.clone().setY(0).normalize().negate();
  if (sweep.lengthSq() < 0.5) sweep.set(-1, 0, 0);
  const span = Math.max(Math.abs(size.dot(sweep)), 1e-4);
  const origin = center.clone().addScaledVector(sweep, -span / 2);
  uniforms.uDissolveOrigin.value.copy(origin);
  uniforms.uDissolveDir.value.copy(sweep);
  uniforms.uDissolveSpan.value = span;
  uniforms.uDissolve.value = 0;
  part.model.traverse((o) => {
    if (o.isMesh && o.castShadow && !skip(o)) o.customDepthMaterial = depthMaterial;
  });

  const points = createDustPoints(grains.get(key), part.model.matrixWorld, origin, sweep, span, wind, view,
    { size: GRAIN_SIZE, duration: DISSOLVE });
  scene.add(points);
  const now = performance.now();
  if (now - lastSound > SOUND_GAP) {
    lastSound = now;
    playDustSound(DISSOLVE, THREE.MathUtils.clamp(center.x * 5, -0.3, 0.3));
  }

  const total = DISSOLVE + SNAP_DUST_LIFE_S;
  let time = 0;
  return {
    step(dt) {
      time = Math.min(total, time + dt);
      uniforms.uDissolve.value = Math.min(1.01, (time / DISSOLVE) * 1.01);
      points.material.uniforms.uTime.value = time;
      return time < total;
    },
    dispose() {
      points.removeFromParent();
      points.geometry.dispose();
      points.material.dispose();
    },
  };
}
