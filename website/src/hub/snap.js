// Thanos snap: dissolving a module into dust and re-forming it.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { gsap } from 'gsap';
import { playDustSound } from '../audio/ui.js';
import { camera, invalidateShadows, renderer, scene } from '../core/scene.js';
import { DEG2RAD } from '../core/util.js';
import { hubAttachedIds, killHubTweens } from './layout.js';
import { DISSOLVE_FRAGMENT_MAIN, DISSOLVE_FRAGMENT_PARS, DUST_FRAGMENT } from './shaders.js';
import { stowHubRecord } from './stage.js';

// ---------------------------------------------------------------------------
// Disintegration ("snap") for modules unplugged from the hub
// ---------------------------------------------------------------------------

export const SNAP_DISSOLVE_S = 1.4;
export const SNAP_DUST_LIFE_S = 1.7;
const SNAP_REFORM_SPEED = 1.6;
// How long a reversed snap takes to blow the dust back in and re-form
export const SNAP_REFORM_S = (SNAP_DISSOLVE_S + SNAP_DUST_LIFE_S) / SNAP_REFORM_SPEED;
const SNAP_DUST_COUNT = 9000;
const SNAP_ASH = new THREE.Color(0.16, 0.15, 0.14);

const dissolvePatched = new WeakSet();

// Patch every material (and a shadow depth material) on a module so it can be
// dissolved by driving its shared uniforms. Done once at load so the snap itself
// never waits on a shader compile. `skip` leaves objects out (a hit box).
export function installDissolve(root, { skip = null, uniforms: shared = null } = {}) {
  const uniforms = shared || {
    uDissolve: { value: 0 },
    uDissolveOrigin: { value: new THREE.Vector3() },
    uDissolveDir: { value: new THREE.Vector3(1, 0, 0) },
    uDissolveSpan: { value: 1 },
  };
  const ash = `vec3( ${SNAP_ASH.r}, ${SNAP_ASH.g}, ${SNAP_ASH.b} )`;
  const patch = (material) => {
    if (!material || dissolvePatched.has(material)) return;
    dissolvePatched.add(material);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vDissolveWorld;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvDissolveWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${DISSOLVE_FRAGMENT_PARS}`)
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>\n${DISSOLVE_FRAGMENT_MAIN}`,
        )
        .replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>\ngl_FragColor.rgb = mix( gl_FragColor.rgb, ${ash}, dissolveEdge );`,
        );
    };
    material.needsUpdate = true;
  };

  root.traverse((object) => {
    if (!object.material || skip?.(object)) return;
    (Array.isArray(object.material) ? object.material : [object.material]).forEach(patch);
  });

  const depthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  patch(depthMaterial);
  return { uniforms, depthMaterial };
}

function isVisibleWithin(object, root) {
  for (let node = object; node && node !== root; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

// Dust grains spread over the surfaces under `root` by area, in root space.
// Colours are read when snapping so they follow the filament customiser.
function* sampleDustSteps(root, total, skip = null) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();

  const sources = [];
  const meshes = [];
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry?.attributes.position || skip?.(object)) return;
    if (!isVisibleWithin(object, root)) return;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!material || material.visible === false || material.opacity < 0.05) return;
    meshes.push({ object, material, matrix: object.matrixWorld.clone(), transform: toRoot.clone().multiply(object.matrixWorld) });
  });
  for (const source of meshes) {
    const sampler = new MeshSurfaceSampler(source.object).build();
    const { distribution } = sampler;
    const scale = source.matrix.getMaxScaleOnAxis();
    const area = distribution?.length ? distribution[distribution.length - 1] * scale * scale : 0;
    if (area > 0) sources.push({ ...source, sampler, area });
    yield;
  }
  const totalArea = sources.reduce((sum, source) => sum + source.area, 0);

  const positions = [];
  const normals = [];
  const sourceIndex = [];
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const toRootFromMesh = new THREE.Matrix4();
  for (const [index, source] of sources.entries()) {
    const count = Math.round((total * source.area) / totalArea);
    toRootFromMesh.copy(source.transform);
    for (let i = 0; i < count; i++) {
      source.sampler.sample(point, normal);
      point.applyMatrix4(toRootFromMesh);
      normal.transformDirection(toRootFromMesh);
      positions.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
      sourceIndex.push(index);
      if (i % 256 === 255) yield;
    }
  }

  return {
    count: sourceIndex.length,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    sourceIndex: new Uint16Array(sourceIndex),
    materials: sources.map((source) => source.material),
  };
}

// The same, all at once
export function sampleDust(root, total, skip = null) {
  const steps = sampleDustSteps(root, total, skip);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

// A module's grains, cached on its record
function* sampleRecordDustSteps(record) {
  record.dustSamples = yield* sampleDustSteps(record.root, SNAP_DUST_COUNT);
  return record.dustSamples;
}

function dustIterator(record) {
  return record.dustSamplingIterator ||= sampleRecordDustSteps(record);
}
function sampleRecordDust(record) {
  if (!record.dustSamples) {
    const iterator = dustIterator(record);
    while (!iterator.next().done) { /* Finish pending samples if used immediately. */ }
    record.dustSamplingIterator = null;
  }
  return record.dustSamples;
}

const dustQueue = new Set();
let dustWorkScheduled = false;
function scheduleDustWork() {
  if (dustWorkScheduled || !dustQueue.size) return;
  dustWorkScheduled = true;
  const idle = window.requestIdleCallback || ((callback) => setTimeout(() => callback({ timeRemaining: () => 4 }), 100));
  idle((deadline) => {
    dustWorkScheduled = false;
    const started = performance.now();
    for (const record of dustQueue) {
      if (record.dustSamples || dustIterator(record).next().done) {
        dustQueue.delete(record);
        record.dustSamplingIterator = null;
      }
      if (deadline.timeRemaining() < 1 || performance.now() - started > 4) break;
    }
    scheduleDustWork();
  }, { timeout: 1000 });
}

// Yield between sampler builds and grain batches instead of monopolizing idle.
export function prewarmHubDust(records) {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 100));
  idle(prewarmDustShader);
  records.forEach((record) => { if (!record.dustSamples) dustQueue.add(record); });
  scheduleDustWork();
}

const DUST_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uDuration;
uniform vec3 uWind;
uniform float uSize;
uniform float uPixelScale;
uniform vec2 uPointRange;
uniform vec3 uAsh;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute float aRelease;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;

void main() {
  // Each grain lets go as the dissolve front passes it, then rides the wind
  float age = uTime - aRelease * uDuration;
  float life = ${SNAP_DUST_LIFE_S.toFixed(2)} * ( 0.55 + aSeed.w * 0.45 );
  float t = clamp( age / life, 0.0, 1.0 );
  float a = max( age, 0.0 );
  vec3 jitter = aSeed.xyz * 2.0 - 1.0;

  vec3 p = position;
  p += aNormal * 0.004 * ( 1.0 - exp( -a * 6.0 ) );
  p += ( uWind * ( 0.35 + aSeed.x * 0.65 ) + jitter * 0.012 ) * a;
  p += uWind * ( 0.8 + aSeed.y ) * a * a * 0.9;
  p += vec3(
    sin( a * 4.1 + aSeed.z * 6.2832 ),
    sin( a * 3.3 + aSeed.x * 6.2832 ) * 0.6,
    cos( a * 3.7 + aSeed.y * 6.2832 )
  ) * 0.006 * a;

  vec4 mvPosition = modelViewMatrix * vec4( p, 1.0 );
  gl_Position = projectionMatrix * mvPosition;

  float alive = step( 0.0, age ) * ( 1.0 - step( 1.0, t ) );
  float depth = -mvPosition.z;
  float pointSize = uSize * ( 1.0 - t * 0.55 ) * uPixelScale / max( depth, 0.0001 );
  gl_PointSize = clamp( pointSize, uPointRange.x, uPointRange.y );
  if ( alive < 0.5 || depth <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
  vColor = mix( aColor, uAsh, smoothstep( 0.0, 0.5, t ) );
  vAlpha = alive * ( 1.0 - smoothstep( 0.35, 1.0, t ) );
}
`;

// `view`: the renderer and camera it is drawn with; `size`: a grain's size
// (m); `duration`: how long the dissolve front takes to cross
function createDustMaterial(wind, view = { renderer, camera }, { size = 0.001, duration = SNAP_DISSOLVE_S } = {}) {
  const gl = view.renderer.getContext();
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDuration: { value: duration },
      uWind: { value: wind },
      uSize: { value: size },
      uPointRange: { value: new THREE.Vector2().fromArray(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)) },
      uPixelScale: {
        value: view.renderer.domElement.height / (2 * Math.tan((view.camera.fov * DEG2RAD) / 2)),
      },
      uAsh: { value: SNAP_ASH },
    },
    vertexShader: DUST_VERTEX,
    fragmentShader: DUST_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
}

export function updateDustPixelScale() {
  const scale = renderer.domElement.height / (2 * Math.tan((camera.fov * DEG2RAD) / 2));
  scene.traverse((object) => {
    if (object.isPoints && object.material.uniforms?.uPixelScale) object.material.uniforms.uPixelScale.value = scale;
  });
  if (warmDust) warmDust.material.uniforms.uPixelScale.value = scale;
}

// Kept alive so its compiled program stays cached for every later dust cloud
let warmDust = null;

// Compile the dust shader ahead of time so the first snap does not stall on it
function prewarmDustShader() {
  if (warmDust) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  geometry.setAttribute('aNormal', new THREE.Float32BufferAttribute([0, 1, 0], 3));
  geometry.setAttribute('aColor', new THREE.Float32BufferAttribute([0, 0, 0], 3));
  geometry.setAttribute('aRelease', new THREE.Float32BufferAttribute([0], 1));
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute([0, 0, 0, 0], 4));
  warmDust = new THREE.Points(geometry, createDustMaterial(new THREE.Vector3()));
  renderer.compile(warmDust, camera, scene);
}

// Grains (sampled in the space `matrix` takes to the world) that let go as
// a front from `origin` along `sweep` crosses them and ride the wind; not
// added to any scene. `uTime` in its uniforms drives it.
export function createDustPoints(samples, matrix, origin, sweep, span, wind, view, options) {
  const { count } = samples;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const release = new Float32Array(count);
  const seeds = new Float32Array(count * 4);
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    point.fromArray(samples.positions, i * 3).applyMatrix4(matrix);
    normal.fromArray(samples.normals, i * 3).transformDirection(matrix);
    point.toArray(positions, i * 3);
    normal.toArray(normals, i * 3);
    const material = samples.materials[samples.sourceIndex[i]];
    color.copy(material.color || SNAP_ASH).multiplyScalar(0.9).toArray(colors, i * 3);
    // Same front as the dissolve shader, with random grain in place of its noise
    const front = THREE.MathUtils.clamp(point.sub(origin).dot(sweep) / span, 0, 1);
    release[i] = front * 0.72 + Math.random() * 0.28;
    seeds[i * 4] = Math.random();
    seeds[i * 4 + 1] = Math.random();
    seeds[i * 4 + 2] = Math.random();
    seeds[i * 4 + 3] = Math.random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aNormal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aRelease', new THREE.BufferAttribute(release, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

  const points = new THREE.Points(geometry, createDustMaterial(wind, view, options));
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.raycast = () => {};
  return points;
}

function createDustCloud(record, origin, sweep, span, wind) {
  const points = createDustPoints(sampleRecordDust(record), record.root.matrixWorld, origin, sweep, span, wind);
  scene.add(points);
  return points;
}

function setRecordShadowDissolve(record, enabled) {
  const { depthMaterial } = record.dissolve;
  record.root.traverse((object) => {
    if (!object.isMesh || !object.castShadow) return;
    if (enabled) object.customDepthMaterial = depthMaterial;
    else if (object.customDepthMaterial === depthMaterial) delete object.customDepthMaterial;
  });
  invalidateShadows();
}

export function cancelHubSnap(record) {
  const { snap } = record;
  if (!snap) return;
  record.snap = null;
  snap.timeline.kill();
  scene.remove(snap.points);
  snap.points.geometry.dispose();
  snap.points.material.dispose();
  record.dissolve.uniforms.uDissolve.value = 0;
  setRecordShadowDissolve(record, false);
}

// Thanos snap: the module crumbles away from its outer edge while its dust is
// carried off outward and upward. Returns how long until the module is gone.
// Reversed, the dust blows back in and the module re-forms (returns how long
// until it is whole).
export function snapHubModule(record, outward, { reverse = false } = {}) {
  cancelHubSnap(record);
  killHubTweens(record);
  const { uniforms } = record.dissolve;

  record.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(record.root);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  // The front starts on the outer side so the dust blows clear of what remains
  const sweep = outward.clone().negate();
  const span = Math.max(Math.abs(size.dot(sweep)), 1e-4);
  const origin = center.clone().addScaledVector(sweep, -span / 2);
  uniforms.uDissolveOrigin.value.copy(origin);
  uniforms.uDissolveDir.value.copy(sweep);
  uniforms.uDissolveSpan.value = span;
  uniforms.uDissolve.value = 0;
  setRecordShadowDissolve(record, true);

  const wind = outward.clone().multiplyScalar(0.045).add(new THREE.Vector3(0, 0.032, 0));
  const points = createDustCloud(record, origin, sweep, span, wind);
  const time = points.material.uniforms.uTime;

  const total = SNAP_DISSOLVE_S + SNAP_DUST_LIFE_S;
  const timeline = gsap.timeline({
    paused: reverse,
    onComplete: () => {
      cancelHubSnap(record);
      if (!hubAttachedIds.has(record.id)) stowHubRecord(record);
    },
    onReverseComplete: () => cancelHubSnap(record),
  });
  timeline.to(uniforms.uDissolve, { value: 1.01, duration: SNAP_DISSOLVE_S, ease: 'none' }, 0);
  timeline.to(time, { value: total, duration: total, ease: 'none' }, 0);
  if (record.hubShadowFade && !reverse) {
    gsap.killTweensOf(record.hubShadowFade);
    timeline.to(record.hubShadowFade, { value: 0, duration: SNAP_DISSOLVE_S, ease: 'power1.in' }, 0);
  }
  record.snap = { timeline, points };

  if (reverse) {
    timeline.progress(1, true).timeScale(SNAP_REFORM_SPEED).reverse();
    timeline.paused(false);
    playDustSound(SNAP_DISSOLVE_S, outward.x * 0.35);
    return SNAP_REFORM_S;
  }
  playDustSound(SNAP_DISSOLVE_S, outward.x * 0.35);
  return SNAP_DISSOLVE_S;
}
