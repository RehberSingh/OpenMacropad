import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gsap } from 'gsap';

const DEG2RAD = Math.PI / 180;

const MODELS = [
  { id: 'Macropad 1 Assembly', name: 'Macropad 1', detail: '16 keys' },
  { id: 'Macropad 2 Assembly', name: 'Macropad 2', detail: '12 keys · 4 encoders' },
  { id: 'Macropad 3 Assembly', name: 'Macropad 3', detail: '12 keys · 4 pots' },
  { id: 'Macropad 5 Assembly', name: 'Macropad 5', detail: '4 encoders · 3 faders' },
];

const DEBUG = new URLSearchParams(window.location.search).has('debug');

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const container = document.getElementById('canvas-container');
const modelSelector = document.getElementById('model-selector');
const loadingEl = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const debugToggle = document.getElementById('debug-toggle');
const debugPanel = document.getElementById('debug-panel');
const debugParts = document.getElementById('debug-parts');
const tooltip = document.getElementById('tooltip');
const errorDisplay = document.getElementById('error-display');

function setLoading(visible, text) {
  if (text) loadingText.textContent = text;
  loadingEl.classList.toggle('hidden', !visible);
}

function showError(message) {
  const text = message instanceof Error ? message.message : String(message);
  console.error('[Macropad]', message);
  errorDisplay.textContent = text;
  errorDisplay.classList.add('visible');
}

function clearError() {
  errorDisplay.classList.remove('visible');
  errorDisplay.textContent = '';
}

window.addEventListener('error', (event) => {
  showError(event.error?.message || event.message || 'Unknown error');
});

window.addEventListener('unhandledrejection', (event) => {
  showError(event.reason instanceof Error ? event.reason : String(event.reason));
});

// ---------------------------------------------------------------------------
// Renderer / scene / camera
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.environmentIntensity = 1.0;

const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.0005,
  20,
);
camera.position.set(0.12, 0.14, 0.18);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.zoomSpeed = 0.8;
controls.screenSpacePanning = true;
controls.minPolarAngle = 0.12;
controls.maxPolarAngle = Math.PI / 2 - 0.02;
controls.target.set(0, 0.015, 0);

// Studio environment (no external HDRI needed).
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const roomEnvironment = new RoomEnvironment();
scene.environment = pmremGenerator.fromScene(roomEnvironment, 0.04).texture;
roomEnvironment.dispose();
pmremGenerator.dispose();

const hemiLight = new THREE.HemisphereLight(0xbfd4ff, 0x1a2030, 0.55);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xffffff, 2.6);
keyLight.position.set(0.2, 0.35, 0.22);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.0002;
keyLight.shadow.normalBias = 0.0003;
scene.add(keyLight);
scene.add(keyLight.target);

const fillLight = new THREE.DirectionalLight(0x8fb8ff, 1.0);
fillLight.position.set(-0.22, 0.18, -0.16);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 0.7);
rimLight.position.set(0.1, 0.12, -0.25);
scene.add(rimLight);

// Real shadow receiver.
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.ShadowMaterial({
    color: 0x000000,
    opacity: 0.3,
    transparent: true,
    depthWrite: false,
  }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = 0;
ground.receiveShadow = true;
ground.renderOrder = 2;
scene.add(ground);

// Soft contact shadow (works even when the light shadow is subtle).
function createContactTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 16, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  gradient.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const contactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({
    map: createContactTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  }),
);
contactShadow.rotation.x = -Math.PI / 2;
contactShadow.position.y = 0.0002;
contactShadow.renderOrder = 1;
scene.add(contactShadow);

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

let loader = null;
let currentModel = null;
let currentModelId = null;
let modelData = null;
let loadToken = 0;

let interactiveMeshes = [];
let meshMeta = new WeakMap();
let partStates = new WeakMap();
let interactiveNodes = new Map();

const gestures = new Map();
let hoveredMesh = null;
let debugHelpers = [];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function axisFromMotion(motion) {
  let axis = motion?.axis || '-y';
  if (axis === 'up') axis = 'y';
  if (axis === '-up') axis = '-y';
  const sign = axis.startsWith('-') ? -1 : 1;
  return { axis: axis.replace(/^[+-]/, '') || 'y', sign };
}

function mmToMeters(value, fallback) {
  const mm = Number.isFinite(value) ? value : fallback;
  return mm / 1000;
}

function modelLabel(modelId) {
  const model = MODELS.find((entry) => entry.id === modelId);
  return model ? model.name : modelId;
}

function projectNodeToScreen(node) {
  const world = new THREE.Vector3();
  node.getWorldPosition(world);
  world.project(camera);
  const rect = renderer.domElement.getBoundingClientRect();
  return {
    x: rect.left + (world.x * 0.5 + 0.5) * rect.width,
    y: rect.top + (-world.y * 0.5 + 0.5) * rect.height,
  };
}

function screenDirection(node, localAxis) {
  const rect = renderer.domElement.getBoundingClientRect();
  const world = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  node.getWorldPosition(world);
  node.getWorldQuaternion(quaternion);

  const axisWorld = localAxis.clone().applyQuaternion(quaternion);
  const from = world.clone().project(camera);
  const to = world.clone().addScaledVector(axisWorld, 0.01).project(camera);
  const dir = new THREE.Vector2(
    ((to.x - from.x) * rect.width) / 2,
    (-(to.y - from.y) * rect.height) / 2,
  );

  if (dir.lengthSq() < 1e-9) dir.set(1, 0);
  dir.normalize();

  const distance = camera.position.distanceTo(world);
  const worldPerPixel =
    (2 * distance * Math.tan((camera.fov * DEG2RAD) / 2)) /
    Math.max(rect.height, 1);

  return { dir, axisWorld, world, worldPerPixel };
}

// ---------------------------------------------------------------------------
// Lighting / framing
// ---------------------------------------------------------------------------

function positionLightsAndShadows(size, maxDim) {
  const shadowExtent = maxDim * 1.25;

  keyLight.position.set(maxDim * 1.1, maxDim * 3.0, maxDim * 1.5);
  keyLight.target.position.set(0, 0, 0);
  keyLight.shadow.camera.left = -shadowExtent;
  keyLight.shadow.camera.right = shadowExtent;
  keyLight.shadow.camera.top = shadowExtent;
  keyLight.shadow.camera.bottom = -shadowExtent;
  keyLight.shadow.camera.near = maxDim * 0.01;
  keyLight.shadow.camera.far = maxDim * 12;
  keyLight.shadow.camera.updateProjectionMatrix();

  fillLight.position.set(-maxDim * 1.4, maxDim * 2.2, -maxDim * 1.1);
  rimLight.position.set(maxDim * 0.4, maxDim * 1.8, -maxDim * 1.8);

  ground.scale.set(maxDim * 10, maxDim * 10, 1);
  ground.position.set(0, 0, 0);
  contactShadow.scale.set(size.x * 1.7, size.z * 1.7, 1);
  contactShadow.position.set(0, 0.0002, 0);
}

function frameModel(size) {
  const maxDim = Math.max(size.x, size.y, size.z);
  const fitDistance =
    (maxDim * 0.5) / Math.tan((camera.fov * DEG2RAD) / 2);
  const distance = fitDistance * 1.65;
  const target = new THREE.Vector3(0, Math.max(size.y * 0.35, maxDim * 0.12), 0);
  const direction = new THREE.Vector3(0.72, 0.92, 1.0).normalize();

  camera.position.copy(target).addScaledVector(direction, distance);
  camera.near = Math.max(maxDim / 400, 0.0001);
  camera.far = Math.max(maxDim * 60, 5);
  camera.updateProjectionMatrix();

  controls.target.copy(target);
  controls.minDistance = distance * 0.32;
  controls.maxDistance = distance * 4.5;
  controls.update();
}

function centerModel(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());

  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
  root.updateMatrixWorld(true);

  return new THREE.Box3().setFromObject(root);
}

// ---------------------------------------------------------------------------
// Model lifecycle
// ---------------------------------------------------------------------------

function disposeModel(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();

  root.traverse((object) => {
    gsap.killTweensOf(object.position);
    gsap.killTweensOf(object.rotation);
    gsap.killTweensOf(object.scale);

    if (!object.isMesh) return;

    if (object.geometry) geometries.add(object.geometry);
    const objectMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    objectMaterials.forEach((material) => {
      if (!material) return;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value && value.isTexture) textures.add(value);
      }
    });
  });

  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  textures.forEach((texture) => texture.dispose());
}

function clearDebugHelpers() {
  debugHelpers.forEach((helper) => {
    scene.remove(helper);
    if (helper.geometry) helper.geometry.dispose();
    if (helper.material) helper.material.dispose();
  });
  debugHelpers = [];
}

function setupInteractiveParts(root, data) {
  interactiveMeshes = [];
  meshMeta = new WeakMap();
  partStates = new WeakMap();
  interactiveNodes = new Map();
  hoveredMesh = null;
  hideTooltip();
  renderer.domElement.style.cursor = '';

  const definitions = new Map(
    (data.interactive || []).map((part) => [part.name, part]),
  );
  const indicatorNodes = [];

  root.traverse((object) => {
    if (!object.isMesh) return;

    let node = object;
    let definition = null;
    while (node) {
      if (definitions.has(node.name)) {
        definition = definitions.get(node.name);
        break;
      }
      node = node.parent;
    }
    if (!definition) return;

    const wasArray = Array.isArray(object.material);
    const sourceMaterials = wasArray ? object.material : [object.material];
    const materials = sourceMaterials.map((material) => material.clone());
    object.material = wasArray ? materials : materials[0];

    const baseEmissive = materials.map((material) => ({
      color: material.emissive ? material.emissive.clone() : null,
      intensity: material.emissiveIntensity ?? 1,
    }));

    meshMeta.set(object, { node, definition, materials, baseEmissive });

    if (!partStates.has(node)) {
      partStates.set(node, {
        definition,
        basePosition: node.position.clone(),
        baseRotationY: node.rotation.y,
      });
      interactiveNodes.set(definition.name, node);
      if (definition.type === 'encoder' || definition.type === 'pot') {
        indicatorNodes.push(node);
      }
    }

    interactiveMeshes.push(object);
  });

  // A centred screw/dot on the knob gives no visual feedback while turning.
  // Add an off-centre indicator that spins with each encoder/pot.
  if (indicatorNodes.length) {
    const indicatorGeometry = new THREE.SphereGeometry(0.001, 16, 12);
    const indicatorMaterial = new THREE.MeshStandardMaterial({
      color: 0xffb020,
      emissive: 0x7a3a00,
      emissiveIntensity: 0.7,
      metalness: 0.05,
      roughness: 0.35,
    });

    indicatorNodes.forEach((node) => {
      node.updateWorldMatrix(true, false);
      const box = new THREE.Box3().setFromObject(node);
      if (box.isEmpty()) return;

      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const knobDiameter = Math.min(size.x, size.z);
      if (knobDiameter <= 0) return;

      const worldRadius = THREE.MathUtils.clamp(
        knobDiameter * 0.055,
        0.0005,
        0.00125,
      );
      const dotWorld = new THREE.Vector3(
        center.x + knobDiameter * 0.3,
        box.max.y + worldRadius * 0.2,
        center.z,
      );
      const dotLocal = node.worldToLocal(dotWorld.clone());
      const worldScale = node.getWorldScale(new THREE.Vector3());
      const averageScale = (worldScale.x + worldScale.y + worldScale.z) / 3;
      if (!Number.isFinite(averageScale) || averageScale <= 0) return;

      const marker = new THREE.Mesh(indicatorGeometry, indicatorMaterial);
      marker.name = `${node.name}_indicator`;
      marker.position.copy(dotLocal);
      marker.scale.setScalar(worldRadius / (0.001 * averageScale));
      marker.castShadow = false;
      marker.receiveShadow = false;
      marker.renderOrder = 5;
      node.add(marker);
    });
  }
}

function setupModel(root, data) {
  const box = centerModel(root);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);

  root.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    const objectMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    objectMaterials.forEach((material) => {
      if (!material) return;
      if ('envMapIntensity' in material) material.envMapIntensity = 1.0;
      material.needsUpdate = true;
    });
  });

  setupInteractiveParts(root, data);
  positionLightsAndShadows(size, maxDim);
  frameModel(size);
  updateDebugPanel();
  setupDebugHelpers(maxDim);

  console.info(
    `[Macropad] ${data.model}: ${interactiveMeshes.length} interactive mesh(es), ` +
      `bounds ${(size.x * 1000).toFixed(1)} × ${(size.y * 1000).toFixed(1)} × ` +
      `${(size.z * 1000).toFixed(1)} mm`,
  );
}

async function loadModel(modelId) {
  if (!loader) throw new Error('GLTFLoader is not ready yet');
  if (!MODELS.some((entry) => entry.id === modelId)) {
    throw new Error(`Unknown model: ${modelId}`);
  }

  const token = ++loadToken;
  const label = modelLabel(modelId);
  clearError();
  setLoading(true, `Loading ${label}…`);

  try {
    const encoded = encodeURIComponent(modelId);
    const [gltf, data] = await Promise.all([
      loader.loadAsync(`/models/${encoded}.glb`, (event) => {
        if (token !== loadToken) return;
        const percent =
          event.total > 0
            ? Math.min(100, Math.round((event.loaded / event.total) * 100))
            : null;
        setLoading(
          true,
          percent === null ? `Loading ${label}…` : `Loading ${label}… ${percent}%`,
        );
      }),
      fetch(`/models/${encoded}.json`).then((response) => {
        if (!response.ok) {
          throw new Error(`Parts data missing (${response.status})`);
        }
        return response.json();
      }),
    ]);

    if (token !== loadToken) {
      disposeModel(gltf.scene);
      return;
    }

    if (currentModel) {
      cancelAllGestures();
      scene.remove(currentModel);
      disposeModel(currentModel);
    }

    currentModel = gltf.scene;
    currentModelId = modelId;
    modelData = data;
    scene.add(currentModel);

    setupModel(currentModel, data);
    setLoading(false);
  } catch (error) {
    if (token !== loadToken) return;
    setLoading(false);
    showError(`Could not load ${label}: ${error.message || error}`);
  }
}

// ---------------------------------------------------------------------------
// Hover / highlight / tooltip
// ---------------------------------------------------------------------------

function setHovered(mesh) {
  if (hoveredMesh === mesh) return;

  if (hoveredMesh) {
    const previous = meshMeta.get(hoveredMesh);
    if (previous) {
      previous.materials.forEach((material, index) => {
        if (!material.emissive) return;
        const base = previous.baseEmissive[index];
        if (base.color) material.emissive.copy(base.color);
        material.emissiveIntensity = base.intensity;
      });
    }
  }

  hoveredMesh = mesh;

  if (mesh) {
    const meta = meshMeta.get(mesh);
    if (meta) {
      meta.materials.forEach((material) => {
        if (!material.emissive) return;
        material.emissive.setHex(0x4ade80);
        material.emissiveIntensity = 0.28;
      });
      renderer.domElement.style.cursor = 'pointer';
      return;
    }
  }

  renderer.domElement.style.cursor = '';
}

function hideTooltip() {
  tooltip.classList.remove('visible');
}

function showTooltip(mesh, event) {
  const meta = meshMeta.get(mesh);
  if (!meta) return;

  const definition = meta.definition;
  tooltip.innerHTML =
    `<div class="type">${definition.type}</div>` +
    `<div>${definition.name}</div>` +
    `<div class="name">${definition.originalName || ''}</div>`;
  tooltip.classList.add('visible');

  const margin = 14;
  const width = 180;
  const left = Math.min(event.clientX + 16, window.innerWidth - width - margin);
  const top = Math.min(event.clientY + 16, window.innerHeight - 80);
  tooltip.style.left = `${Math.max(margin, left)}px`;
  tooltip.style.top = `${Math.max(margin, top)}px`;
}

function pickAt(clientX, clientY) {
  if (!interactiveMeshes.length) return null;

  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  const hits = raycaster.intersectObjects(interactiveMeshes, false);
  if (!hits.length) return null;
  return { mesh: hits[0].object, meta: meshMeta.get(hits[0].object) };
}

function updateHover(event) {
  if (gestures.size) return;

  const hit = pickAt(event.clientX, event.clientY);
  if (hit) {
    setHovered(hit.mesh);
    showTooltip(hit.mesh, event);
  } else {
    setHovered(null);
    hideTooltip();
  }
}

// ---------------------------------------------------------------------------
// Interaction
// ---------------------------------------------------------------------------

function pressKey(node, state) {
  const { axis, sign } = axisFromMotion(state.definition.motion);
  const travel = mmToMeters(state.definition.motion?.travel_mm, 3.5);
  const duration = state.definition.motion?.duration ?? 0.08;

  gsap.killTweensOf(node.position);
  gsap.to(node.position, {
    [axis]: state.basePosition[axis] + sign * travel,
    duration,
    ease: 'power3.out',
  });
}

function releaseKey(node, state) {
  const { axis } = axisFromMotion(state.definition.motion);

  gsap.killTweensOf(node.position);
  gsap.to(node.position, {
    [axis]: state.basePosition[axis],
    duration: 0.16,
    ease: 'back.out(2.2)',
  });
}

function startGesture(mesh, meta, event) {
  const state = partStates.get(meta.node);
  if (!state) return;

  const type = meta.definition.type;
  const common = {
    pointerId: event.pointerId,
    node: meta.node,
    state,
    type,
  };

  if (type === 'key' || type === 'button') {
    pressKey(meta.node, state);
    gestures.set(event.pointerId, { ...common, kind: 'key' });
    return;
  }

  if (type === 'encoder' || type === 'pot') {
    const center = projectNodeToScreen(meta.node);
    const angle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
    gestures.set(event.pointerId, {
      ...common,
      kind: 'knob',
      center,
      lastAngle: angle,
      offset: 0,
    });
    return;
  }

  if (type === 'fader') {
    const { axis } = axisFromMotion(meta.definition.motion);
    const localAxis = new THREE.Vector3(
      axis === 'x' ? 1 : 0,
      axis === 'y' ? 1 : 0,
      axis === 'z' ? 1 : 0,
    );
    const { dir, worldPerPixel } = screenDirection(meta.node, localAxis);
    gestures.set(event.pointerId, {
      ...common,
      kind: 'fader',
      startX: event.clientX,
      startY: event.clientY,
      dir,
      worldPerPixel,
      maxOffset: mmToMeters(meta.definition.motion?.travel_mm, 60) / 2,
    });
  }
}

function updateGesture(event) {
  const gesture = gestures.get(event.pointerId);
  if (!gesture) return;

  const { node, state } = gesture;

  if (gesture.kind === 'knob') {
    const angle = Math.atan2(
      event.clientY - gesture.center.y,
      event.clientX - gesture.center.x,
    );
    let delta = angle - gesture.lastAngle;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    gesture.lastAngle = angle;

    // Screen-space angle grows clockwise; three.js +Y rotation is CCW seen
    // from above, so subtract to make the knob follow the pointer.
    gesture.offset -= delta;

    let offset = gesture.offset;
    const motion = gesture.state.definition.motion || {};
    const limits = motion.limit_deg;

    // Encoders and pots share the same direct, smooth pointer tracking.
    // Pots clamp at their mechanical range; encoders keep turning forever.
    if (gesture.type === 'pot' && Array.isArray(limits)) {
      const range = (limits[1] - limits[0]) * DEG2RAD;
      offset = THREE.MathUtils.clamp(offset, -range / 2, range / 2);
      gesture.offset = offset;
    }

    node.rotation.y = state.baseRotationY + offset;
    return;
  }

  if (gesture.kind === 'fader') {
    const { axis, sign } = axisFromMotion(state.definition.motion);
    const along =
      (event.clientX - gesture.startX) * gesture.dir.x +
      (event.clientY - gesture.startY) * gesture.dir.y;
    const offset = THREE.MathUtils.clamp(
      along * gesture.worldPerPixel,
      -gesture.maxOffset,
      gesture.maxOffset,
    );

    node.position[axis] = state.basePosition[axis] + sign * offset;
  }
}

function finishGesture(event) {
  const gesture = gestures.get(event.pointerId);
  if (!gesture) return;

  if (gesture.kind === 'key') {
    releaseKey(gesture.node, gesture.state);
  }

  gestures.delete(event.pointerId);
  if (!gestures.size) controls.enabled = true;

  try {
    renderer.domElement.releasePointerCapture(event.pointerId);
  } catch {
    // Pointer capture may already have been released.
  }

  if (!gestures.size) {
    const hit = pickAt(event.clientX, event.clientY);
    setHovered(hit ? hit.mesh : null);
    if (hit) showTooltip(hit.mesh, event);
    else hideTooltip();
  }
}

function cancelAllGestures() {
  gestures.forEach((gesture) => {
    if (gesture.kind === 'key') releaseKey(gesture.node, gesture.state);
  });
  gestures.clear();
  controls.enabled = true;
  setHovered(null);
  hideTooltip();
}

function onPointerDown(event) {
  if (event.target !== renderer.domElement) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  const hit = pickAt(event.clientX, event.clientY);
  if (!hit) return;

  event.preventDefault();
  event.stopPropagation();

  controls.enabled = false;
  try {
    renderer.domElement.setPointerCapture(event.pointerId);
  } catch {
    // Ignore browsers that do not allow capture here.
  }

  hideTooltip();
  setHovered(hit.mesh);
  startGesture(hit.mesh, hit.meta, event);
}

function onPointerMove(event) {
  if (gestures.has(event.pointerId)) {
    updateGesture(event);
    return;
  }

  if (event.target === renderer.domElement) {
    updateHover(event);
  }
}

function onPointerUp(event) {
  finishGesture(event);
}

window.addEventListener('pointerdown', onPointerDown, true);
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerup', onPointerUp);
window.addEventListener('pointercancel', onPointerUp);
window.addEventListener('blur', cancelAllGestures);

// ---------------------------------------------------------------------------
// Debug panel / helpers
// ---------------------------------------------------------------------------

function updateDebugPanel() {
  if (!debugParts) return;
  debugParts.innerHTML = '';
  if (!modelData) return;

  (modelData.interactive || []).forEach((definition) => {
    const row = document.createElement('div');
    row.className = `part${definition.type === 'key' ? ' key' : ''}`;

    const name = document.createElement('span');
    name.textContent = definition.name;
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = definition.type;

    row.append(name, badge);
    if (definition.type === 'key') {
      row.addEventListener('click', () => {
        const node = interactiveNodes.get(definition.name);
        const state = node ? partStates.get(node) : null;
        if (!node || !state) return;
        pressKey(node, state);
        window.setTimeout(() => releaseKey(node, state), 140);
      });
    }
    debugParts.appendChild(row);
  });
}

function setupDebugHelpers(maxDim) {
  clearDebugHelpers();
  if (!DEBUG) return;

  debugPanel.classList.add('visible');
  debugToggle.classList.add('active');

  const axes = new THREE.AxesHelper(maxDim * 0.7);
  scene.add(axes);
  debugHelpers.push(axes);

  const markerGeometry = new THREE.SphereGeometry(maxDim * 0.007, 10, 10);
  const markerMaterial = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  });

  interactiveNodes.forEach((node) => {
    const marker = new THREE.Mesh(markerGeometry, markerMaterial);
    const world = new THREE.Vector3();
    node.getWorldPosition(world);
    marker.position.copy(world);
    marker.renderOrder = 10;
    scene.add(marker);
    debugHelpers.push(marker);
  });
}

debugToggle.addEventListener('click', () => {
  debugPanel.classList.toggle('visible');
  debugToggle.classList.toggle('active');
});

// ---------------------------------------------------------------------------
// UI wiring / resize / loop
// ---------------------------------------------------------------------------

MODELS.forEach((model) => {
  const option = document.createElement('option');
  option.value = model.id;
  option.textContent = `${model.name} — ${model.detail}`;
  modelSelector.appendChild(option);
});
modelSelector.value = MODELS[0].id;

modelSelector.addEventListener('change', () => {
  loadModel(modelSelector.value).catch((error) => showError(error));
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function animate() {
  controls.update();
  renderer.render(scene, camera);
}

renderer.setAnimationLoop(animate);

async function init() {
  if (!MeshoptDecoder || MeshoptDecoder.supported === false) {
    showError(
      'Meshopt decoder is not supported in this browser. WebAssembly is required.',
    );
    return;
  }

  try {
    await MeshoptDecoder.ready;
  } catch (error) {
    showError(`Could not initialise the Meshopt decoder: ${error}`);
    return;
  }

  loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  try {
    await loadModel(MODELS[0].id);
  } catch (error) {
    showError(error);
  }

  if (DEBUG) {
    window.__macropad = {
      scene,
      camera,
      controls,
      renderer,
      loadModel,
      get model() {
        return currentModel;
      },
      get modelId() {
        return currentModelId;
      },
      get interactiveMeshes() {
        return interactiveMeshes;
      },
    };
  }
}

init();
