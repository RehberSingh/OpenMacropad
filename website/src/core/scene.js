// Renderer, scene, camera, orbit controls, studio lights and floor layers.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { container } from './dom.js';

// ---------------------------------------------------------------------------
// Renderer / scene / camera
// ---------------------------------------------------------------------------

export const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// The shadow pass is the most expensive part of a frame, so it only re-renders
// when a caster moved (see updateShadowsIfMoved).
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
// updateShadowsIfMoved() updates world matrices once before every render.
// Avoid the renderer traversing the same graph a second time. Animated shadow
// casters still invalidate shadows: retaining correct bobbing shadows matters.
scene.matrixWorldAutoUpdate = false;
scene.environmentIntensity = 0.35;

export const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.0005,
  20,
);
camera.position.set(-0.06, 0.08, 0.19);

export const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.zoomSpeed = 0.8;
controls.screenSpacePanning = true;
controls.minPolarAngle = 0.08;
controls.maxPolarAngle = Math.PI - 0.08;
controls.target.set(0, 0, 0);

// Studio environment (low intensity so directional lights sculpt the matte case).
let environmentTarget;
function rebuildEnvironment() {
  const generator = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const previous = environmentTarget;
  environmentTarget = generator.fromScene(room, 0.04);
  scene.environment = environmentTarget.texture;
  previous?.dispose();
  room.dispose();
  generator.dispose();
}
rebuildEnvironment();

// Three.js owns context restoration; rebuild our generated render-target texture.
const graphicsStatus = document.createElement('div');
graphicsStatus.className = 'graphics-status';
graphicsStatus.setAttribute('role', 'status');
graphicsStatus.hidden = true;
const graphicsMessage = document.createElement('p');
graphicsMessage.textContent = 'Graphics paused. Waiting for your browser to restore the scene.';
const graphicsRetry = document.createElement('button');
graphicsRetry.type = 'button';
graphicsRetry.textContent = 'Reload viewer';
graphicsRetry.addEventListener('click', () => window.location.reload());
graphicsStatus.append(graphicsMessage, graphicsRetry);
document.body.append(graphicsStatus);
renderer.domElement.addEventListener('webglcontextlost', () => {
  graphicsStatus.hidden = false;
  renderer.domElement.setAttribute('aria-busy', 'true');
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  rebuildEnvironment();
  invalidateShadows();
  graphicsStatus.hidden = true;
  renderer.domElement.removeAttribute('aria-busy');
});

export const hemiLight = new THREE.HemisphereLight(0xfffdf8, 0x706b60, 0.48);
scene.add(hemiLight);

export const keyLight = new THREE.DirectionalLight(0xfffcf5, 2.35);
keyLight.position.set(-0.18, 0.32, 0.24);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.00015;
keyLight.shadow.normalBias = 0.00025;
scene.add(keyLight);
scene.add(keyLight.target);

export const fillLight = new THREE.DirectionalLight(0xeef2f8, 0.55);
fillLight.position.set(0.24, 0.1, 0.12);
scene.add(fillLight);

export const rimLight = new THREE.DirectionalLight(0xffffff, 0.65);
rimLight.position.set(0.06, 0.26, -0.24);
scene.add(rimLight);

// Floor layers (table, shadows) blend like transparent materials but draw in the
// opaque pass ahead of the models (negative renderOrder), so a module that dips
// through the floor mid-transition is never washed over by them.
export function drawBeneathModels(material) {
  material.transparent = false;
  material.depthWrite = false;
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.SrcAlphaFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.OneFactor;
  material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return material;
}

// Floating studio floor shadow receiver below the hovering macropad.
export const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  drawBeneathModels(
    new THREE.ShadowMaterial({
      color: 0x18181b,
      opacity: 0.1,
    }),
  ),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.06;
ground.receiveShadow = true;
ground.renderOrder = -1;
scene.add(ground);

// Soft floating drop shadow underneath the hovering product.
function createContactTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(24, 24, 27, 0.24)');
  gradient.addColorStop(0.5, 'rgba(24, 24, 27, 0.1)');
  gradient.addColorStop(1, 'rgba(24, 24, 27, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export const contactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  drawBeneathModels(
    new THREE.MeshBasicMaterial({
      map: createContactTexture(),
      opacity: 0.85,
    }),
  ),
);
contactShadow.rotation.x = -Math.PI / 2;
contactShadow.position.y = -0.0598;
contactShadow.renderOrder = -2;
scene.add(contactShadow);

// ---------------------------------------------------------------------------
// Lighting / framing
// ---------------------------------------------------------------------------

const _lightDir = new THREE.Vector3();
const _lightRight = new THREE.Vector3();
const _lightUp = new THREE.Vector3();
const _corner = new THREE.Vector3();

// The floor only shows shadow inside the key light's shadow frustum, so cover
// exactly that footprint instead of shading a plane many times wider.
function fitGroundToShadowCamera(floorY) {
  const { left, right, top, bottom } = keyLight.shadow.camera;
  _lightDir.subVectors(keyLight.target.position, keyLight.position).normalize();
  _lightRight.crossVectors(_lightDir, THREE.Object3D.DEFAULT_UP).normalize();
  _lightUp.crossVectors(_lightRight, _lightDir);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  [[left, bottom], [left, top], [right, bottom], [right, top]].forEach(([x, y]) => {
    _corner
      .copy(keyLight.target.position)
      .addScaledVector(_lightRight, x)
      .addScaledVector(_lightUp, y);
    _corner.addScaledVector(_lightDir, (floorY - _corner.y) / _lightDir.y);
    minX = Math.min(minX, _corner.x);
    maxX = Math.max(maxX, _corner.x);
    minZ = Math.min(minZ, _corner.z);
    maxZ = Math.max(maxZ, _corner.z);
  });

  // The plane is rotated flat, so its local Y runs along world -Z
  ground.scale.set(maxX - minX, maxZ - minZ, 1);
  ground.position.set((minX + maxX) / 2, floorY, (minZ + maxZ) / 2);
}

export function invalidateShadows() {
  renderer.shadowMap.needsUpdate = true;
}

const casterMatrices = new WeakMap();
const casters = [];
let shadowFrame = 0;
let lastCasterCount = -1;
// Movement since the last shadow render that still counts as standing still:
// 0.1 mm, or a rotation/scale term this small (well under 0.1 mm across a module)
const SHADOW_MOVE_M = 0.0001;
const SHADOW_TURN = 0.001;

// Re-renders the shadow map only when a visible shadow caster moved, appeared or
// disappeared since the shadow map was last drawn. Comparing ~100 world matrices
// is far cheaper than a depth pass over every module's geometry. The idle float
// drifts a few millimetres a second, so it redraws every few frames, not every one.
export function updateShadowsIfMoved() {
  shadowFrame++;
  scene.updateMatrixWorld();
  let moved = false;
  casters.length = 0;
  scene.traverseVisible((object) => {
    if (!object.isMesh || !object.castShadow) return;
    casters.push(object);
    if (moved) return;
    const elements = object.matrixWorld.elements;
    const cached = casterMatrices.get(object);
    if (!cached || cached.frame !== shadowFrame - 1) {
      moved = true;
      return;
    }
    cached.frame = shadowFrame;
    for (let i = 0; i < 16; i++) {
      const limit = i >= 12 ? SHADOW_MOVE_M : SHADOW_TURN;
      if (Math.abs(cached.matrix[i] - elements[i]) > limit) {
        moved = true;
        break;
      }
    }
  });
  if (casters.length !== lastCasterCount) {
    lastCasterCount = casters.length;
    moved = true;
  }
  if (!moved) return;
  // The shadow map is about to show every caster where it is now
  renderer.shadowMap.needsUpdate = true;
  casters.forEach((object) => {
    const cached = casterMatrices.get(object);
    if (cached) cached.matrix.set(object.matrixWorld.elements);
    else casterMatrices.set(object, { matrix: Float64Array.from(object.matrixWorld.elements), frame: shadowFrame });
    casterMatrices.get(object).frame = shadowFrame;
  });
}

export function positionLightsAndShadows(size, maxDim, floorY = -maxDim * 0.58) {
  const shadowExtent = maxDim * 1.35;

  keyLight.position.set(-maxDim * 1.35, maxDim * 2.5, maxDim * 1.9);
  keyLight.target.position.set(0, 0, 0);
  keyLight.shadow.camera.left = -shadowExtent;
  keyLight.shadow.camera.right = shadowExtent;
  keyLight.shadow.camera.top = shadowExtent;
  keyLight.shadow.camera.bottom = -shadowExtent;
  keyLight.shadow.camera.near = maxDim * 0.01;
  keyLight.shadow.camera.far = maxDim * 12;
  keyLight.shadow.camera.updateProjectionMatrix();

  fillLight.position.set(maxDim * 1.6, maxDim * 0.9, maxDim * 0.9);
  rimLight.position.set(maxDim * 0.3, maxDim * 2.0, -maxDim * 1.8);
  keyLight.updateMatrixWorld();
  keyLight.target.updateMatrixWorld();
  invalidateShadows();

  fitGroundToShadowCamera(floorY);
  contactShadow.scale.set(size.x * 1.85, size.z * 1.65, 1);
  contactShadow.position.set(0, floorY + 0.0002, 0);
}
