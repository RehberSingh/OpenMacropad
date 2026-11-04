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
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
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
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const roomEnvironment = new RoomEnvironment();
scene.environment = pmremGenerator.fromScene(roomEnvironment, 0.04).texture;
roomEnvironment.dispose();
pmremGenerator.dispose();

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

  ground.scale.set(maxDim * 10, maxDim * 10, 1);
  ground.position.set(0, floorY, 0);
  contactShadow.scale.set(size.x * 1.85, size.z * 1.65, 1);
  contactShadow.position.set(0, floorY + 0.0002, 0);
}
