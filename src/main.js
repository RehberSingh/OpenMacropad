import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gsap } from 'gsap';

// Debug mode
const DEBUG = new URLSearchParams(window.location.search).has('debug');

console.log('=== Macropad Viewer Starting ===');
document.body.style.border = '4px solid lime'; // Visual indicator that JS ran

// Add a simple status indicator
const statusDiv = document.createElement('div');
statusDiv.id = 'js-status';
statusDiv.style.cssText = 'position:fixed;top:10px;left:10px;background:rgba(0,255,0,0.8);color:black;padding:8px;border-radius:4px;z-index:1000;font-family:monospace;';
statusDiv.textContent = 'JS Loaded ✓';
document.body.appendChild(statusDiv);

function updateStatus(msg) {
  console.log('[STATUS]', msg);
  statusDiv.textContent = msg;
}
updateStatus('JS Loaded ✓ - Starting loadModel...');

// Models configuration
const MODELS = [
  { id: 'Macropad 1 Assembly', name: 'Macropad 1 (12 Keys)' },
  { id: 'Macropad 2 Assembly', name: 'Macropad 2 (12 Keys + 4 Encoders)' },
  { id: 'Macropad 3 Assembly', name: 'Macropad 3 (12 Keys + 4 Pots)' },
  { id: 'Macropad 5 Assembly', name: 'Macropad 5 (4 Encoders + 3 Faders)' }
];

// State
let currentModel = null;
let modelData = null;
let interactiveMeshes = [];
let raycaster = new THREE.Raycaster();
let pointer = new THREE.Vector2();
let isDraggingKnob = false;
let draggedMesh = null;
let dragStartAngle = 0;
let dragStartPointer = new THREE.Vector2();

// Three.js setup
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
console.log('Renderer created:', renderer);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);
console.log('Canvas appended to container');

const scene = new THREE.Scene();
scene.background = null;
console.log('Scene created');

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0.25, 0.25);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 0.15;
controls.maxDistance = 0.8;
controls.target.set(0, 0.02, 0);
controls.maxPolarAngle = Math.PI / 2 - 0.05;

// Lighting
const roomEnv = new RoomEnvironment(renderer);
const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(roomEnv).texture;

const keyLight = new THREE.DirectionalLight(0xffffff, 2);
keyLight.position.set(0.3, 0.5, 0.3);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 0.1;
keyLight.shadow.camera.far = 1;
keyLight.shadow.camera.left = -0.3;
keyLight.shadow.camera.right = 0.3;
keyLight.shadow.camera.top = 0.3;
keyLight.shadow.camera.bottom = -0.3;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xffffff, 0.5);
fillLight.position.set(-0.3, 0.3, -0.3);
scene.add(fillLight);

// Contact shadow
const contactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(0.5, 0.5),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.15, depthWrite: false })
);
contactShadow.rotation.x = -Math.PI / 2;
contactShadow.position.y = -0.001;
scene.add(contactShadow);

// GLTFLoader setup - try to set meshopt decoder if available
let loader;
try {
  loader = new GLTFLoader();
  // Try to set meshopt decoder if the API exists
  if (typeof GLTFLoader.setMeshoptDecoder === 'function') {
    GLTFLoader.setMeshoptDecoder(MeshoptDecoder);
    console.log('MeshoptDecoder set successfully');
  } else if (loader.parser && loader.parser.setMeshoptDecoder) {
    loader.parser.setMeshoptDecoder(MeshoptDecoder);
    console.log('MeshoptDecoder set on parser');
  } else {
    console.log('MeshoptDecoder API not available, loading without meshopt support');
  }
} catch (e) {
  console.warn('GLTFLoader setup failed:', e);
  loader = new GLTFLoader();
}

// DOM elements
const modelSelect = document.getElementById('model-selector');
const loadingEl = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const debugToggle = document.getElementById('debug-toggle');
const debugPanel = document.getElementById('debug-panel');
const debugModelName = document.getElementById('debug-model-name');
const debugParts = document.getElementById('debug-parts');
const tooltip = document.getElementById('tooltip');
const errorDisplay = document.getElementById('error-display');
const frameCounter = document.getElementById('frame-counter');

// Global error handler
function showError(msg) {
  console.error(msg);
  if (errorDisplay) {
    errorDisplay.textContent = msg;
    errorDisplay.style.display = 'block';
  }
  if (loadingText) {
    loadingText.textContent = `Error: ${msg}`;
    loadingEl.style.background = 'rgba(255,0,0,0.2)';
    loadingEl.classList.remove('hidden');
  }
}

window.addEventListener('unhandledrejection', (event) => {
  showError('Unhandled rejection: ' + (event.reason?.message || event.reason));
});

window.addEventListener('error', (event) => {
  showError('Error: ' + (event.error?.message || event.message));
});

// Populate model selector
MODELS.forEach(m => {
  const opt = document.createElement('option');
  opt.value = m.id;
  opt.textContent = m.name;
  modelSelect.appendChild(opt);
});

// Three.js setup
const container = document.getElementById('canvas-container');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
console.log('Renderer created:', renderer);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);
console.log('Canvas appended to container');

const scene = new THREE.Scene();
scene.background = null;
console.log('Scene created');

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 0.25, 0.25);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.minDistance = 0.15;
controls.maxDistance = 0.8;
controls.target.set(0, 0.02, 0);
controls.maxPolarAngle = Math.PI / 2 - 0.05;

// Lighting
const roomEnv = new RoomEnvironment(renderer);
const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(roomEnv).texture;

const keyLight = new THREE.DirectionalLight(0xffffff, 2);
keyLight.position.set(0.3, 0.5, 0.3);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 0.1;
keyLight.shadow.camera.far = 1;
keyLight.shadow.camera.left = -0.3;
keyLight.shadow.camera.right = 0.3;
keyLight.shadow.camera.top = 0.3;
keyLight.shadow.camera.bottom = -0.3;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0xffffff, 0.5);
fillLight.position.set(-0.3, 0.3, -0.3);
scene.add(fillLight);

// Contact shadow
const contactShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(0.5, 0.5),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.15, depthWrite: false })
);
contactShadow.rotation.x = -Math.PI / 2;
contactShadow.position.y = -0.001;
scene.add(contactShadow);

GLTFLoader.setMeshoptDecoder(MeshoptDecoder);

const loader = new GLTFLoader();
const modelSelect = document.getElementById('model-selector');
const loadingEl = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const debugToggle = document.getElementById('debug-toggle');
const debugPanel = document.getElementById('debug-panel');
const debugModelName = document.getElementById('debug-model-name');
const debugParts = document.getElementById('debug-parts');
const tooltip = document.getElementById('tooltip');

// Populate model selector
MODELS.forEach(m => {
  const opt = document.createElement('option');
  opt.value = m.id;
  opt.textContent = m.name;
  modelSelect.appendChild(opt);
});

async function loadModel(modelId) {
  loadingEl.classList.remove('hidden');
  loadingText.textContent = `Loading ${modelId}...`;
  updateStatus(`Loading model: ${modelId}...`);
  console.log('Loading model:', modelId);
  
  // Clear previous model
  if (currentModel) {
    scene.remove(currentModel);
    currentModel.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    });
    interactiveMeshes = [];
  }
  
  // Test fetch first
  try {
    updateStatus('Testing fetch...');
    const testFetch = await fetch(`/models/${encodeURIComponent(modelId)}.glb`, { method: 'HEAD' });
    console.log('HEAD request status:', testFetch.status);
    updateStatus(`Fetch OK: ${testFetch.status}`);
  } catch (e) {
    console.error('Fetch test failed:', e);
    updateStatus('Fetch test failed: ' + e.message);
  }
  
  try {
    // Load GLB - encode URL for spaces
    const encodedId = encodeURIComponent(modelId);
    console.log('Fetching GLB:', `/models/${encodedId}.glb`);
    loadingText.textContent = `Loading GLB...`;
    updateStatus('Fetching GLB...');
    // TEMP: Use no-meshopt version for testing
    const testModelId = modelId === 'Macropad 1 Assembly' ? 'Macropad 1 Assembly-nomeshopt' : modelId;
    const testEncodedId = encodeURIComponent(testModelId);
    
    const gltf = await Promise.race([
      new Promise((resolve, reject) => {
        try {
          loader.load(
            `/models/${testEncodedId}.glb`,
            (gltf) => {
              console.log('GLB load callback fired');
              resolve(gltf);
            },
            (xhr) => { console.log('Progress:', (xhr.loaded / xhr.total * 100).toFixed(1) + '%'); loadingText.textContent = `Loading GLB: ${(xhr.loaded / xhr.total * 100).toFixed(1)}%`; updateStatus(`Loading GLB: ${(xhr.loaded / xhr.total * 100).toFixed(1)}%`); },
            (err) => {
              console.error('GLB load error callback:', err);
              reject(err);
            }
          );
        } catch (syncErr) {
          console.error('Sync error in loader.load:', syncErr);
          reject(syncErr);
        }
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Load timeout after 30s')), 30000))
    ]);
    console.log('GLB loaded:', gltf);
    loadingText.textContent = `GLB loaded, parsing...`;
    updateStatus('GLB loaded, parsing scene...');
    currentModel = gltf.scene;
    scene.add(currentModel);
    console.log('Model added to scene');
    
    // Load parts JSON (use original model ID for parts)
    console.log('Fetching parts JSON:', `/models/${encodedId}.json`);
    loadingText.textContent = `Loading parts data...`;
    updateStatus('Loading parts data...');
    const partsResp = await fetch(`/models/${encodedId}.json`);
    modelData = await partsResp.json();
    console.log('Parts loaded:', modelData);
    updateStatus('Parts loaded, finding interactive meshes...');
    
    // Find interactive meshes by matching names
    interactiveMeshes = [];
    currentModel.traverse(obj => {
      if (obj.isMesh) {
        for (const partDef of modelData.parts) {
          const regex = new RegExp(partDef.match);
          if (regex.test(obj.name) || regex.test(getFullPath(obj))) {
            obj.userData.interactive = true;
            obj.userData.partType = partDef.type;
            obj.userData.motion = partDef.motion;
            obj.userData.pivot = partDef.pivot;
            obj.userData.originalPosition = obj.position.clone();
            obj.userData.originalRotation = obj.rotation.clone();
            obj.userData.originalScale = obj.scale.clone();
            
            // Store original material for highlight
            obj.userData.originalMaterial = obj.material;
            
            interactiveMeshes.push(obj);
            break;
          }
        }
      }
    });
    
    // Center model
    const box3 = new THREE.Box3().setFromObject(currentModel);
    const center = box3.getCenter(new THREE.Vector3());
    const size = box3.getSize(new THREE.Vector3());
    console.log('Model bounds:', box3.min, box3.max, 'size:', size);
    updateStatus('Model bounds calculated, centering...');
    currentModel.position.sub(center);
    controls.target.set(0, size.y * 0.1, 0);
    
    // Adjust camera distance based on model size
    const maxDim = Math.max(size.x, size.y, size.z);
    controls.minDistance = maxDim * 0.6;
    controls.maxDistance = maxDim * 3;
    camera.position.set(0, maxDim * 0.8, maxDim * 0.8);
    
    loadingEl.classList.add('hidden');
    updateStatus('Model loaded successfully! ✓');
    updateDebugPanel();
    
  } catch (err) {
    console.error('Failed to load model:', err);
    loadingText.textContent = `Failed to load model: ${err.message}`;
    loadingEl.style.background = 'rgba(255,0,0,0.2)';
    throw err;
  }
}

function getFullPath(obj) {
  let path = obj.name;
  let parent = obj.parent;
  while (parent) {
    path = parent.name + '/' + path;
    parent = parent.parent;
  }
  return path;
}

// Interaction handling
function getIntersects(clientX, clientY) {
  pointer.x = (clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObjects(interactiveMeshes, true);
}

function onPointerDown(event) {
  const intersects = getIntersects(event.clientX, event.clientY);
  if (intersects.length === 0) return;
  
  const mesh = intersects[0].object;
  const partType = mesh.userData.partType;
  const motion = mesh.userData.motion;
  
  if (!motion) return;
  
  if (partType === 'key' || partType === 'button') {
    pressKey(mesh, motion);
  } else if (partType === 'encoder' || partType === 'pot') {
    startDragKnob(mesh, motion, event);
  } else if (partType === 'fader') {
    startDragFader(mesh, motion, event);
  }
}

function onPointerMove(event) {
  if (isDraggingKnob && draggedMesh) {
    dragKnob(draggedMesh, event);
  }
  updateTooltip(event);
}

function onPointerUp(event) {
  if (isDraggingKnob) {
    endDragKnob();
  }
}

function pressKey(mesh, motion) {
  const travel = (motion.travel_mm || 3.5) / 1000; // mm to meters
  const duration = motion.duration || 0.08;
  
  gsap.to(mesh.position, {
    y: mesh.userData.originalPosition.y - travel,
    duration: duration,
    ease: 'power2.out',
    onComplete: () => {
      gsap.to(mesh.position, {
        y: mesh.userData.originalPosition.y,
        duration: duration * 1.5,
        ease: 'elastic.out(1, 0.5)'
      });
    }
  });
}

function startDragKnob(mesh, motion, event) {
  isDraggingKnob = true;
  draggedMesh = mesh;
  controls.enabled = false;
  
  // Calculate initial angle from pointer to mesh center
  const rect = renderer.domElement.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  
  // Project mesh world position to screen
  const worldPos = new THREE.Vector3();
  mesh.getWorldPosition(worldPos);
  const screenPos = worldPos.clone().project(camera);
  const meshScreenX = (screenPos.x * 0.5 + 0.5) * rect.width + rect.left;
  const meshScreenY = (-screenPos.y * 0.5 + 0.5) * rect.height + rect.top;
  
  dragStartAngle = Math.atan2(event.clientY - meshScreenY, event.clientX - meshScreenX);
  dragStartPointer.set(event.clientX, event.clientY);
  
  // Visual feedback
  highlightMesh(mesh, true);
}

function dragKnob(mesh, event) {
  const rect = renderer.domElement.getBoundingClientRect();
  const worldPos = new THREE.Vector3();
  mesh.getWorldPosition(worldPos);
  const screenPos = worldPos.clone().project(camera);
  const meshScreenX = (screenPos.x * 0.5 + 0.5) * rect.width + rect.left;
  const meshScreenY = (-screenPos.y * 0.5 + 0.5) * rect.height + rect.top;
  
  const currentAngle = Math.atan2(event.clientY - meshScreenY, event.clientX - meshScreenX);
  let deltaAngle = currentAngle - dragStartAngle;
  
  // Apply limits for pots
  const motion = mesh.userData.motion;
  if (motion.limit_deg) {
    const [minDeg, maxDeg] = motion.limit_deg;
    const currentRot = mesh.rotation.y;
    const newRot = currentRot + deltaAngle;
    const minRad = THREE.MathUtils.degToRad(minDeg);
    const maxRad = THREE.MathUtils.degToRad(maxDeg);
    // Clamp (simplified - just limit total rotation from original)
    mesh.rotation.y = THREE.MathUtils.clamp(newRot, minRad, maxRad);
  } else {
    // Free rotation for encoders
    mesh.rotation.y += deltaAngle;
    
    // Add detents for encoders
    if (motion.detents) {
      const detentAngle = Math.PI / 12; // 15 degrees
      mesh.rotation.y = Math.round(mesh.rotation.y / detentAngle) * detentAngle;
    }
  }
  
  dragStartAngle = currentAngle;
}

function endDragKnob() {
  isDraggingKnob = false;
  controls.enabled = true;
  if (draggedMesh) {
    highlightMesh(draggedMesh, false);
    draggedMesh = null;
  }
}

function startDragFader(mesh, motion, event) {
  isDraggingKnob = true;
  draggedMesh = mesh;
  controls.enabled = false;
  highlightMesh(mesh, true);
}

function dragFader(mesh, event) {
  // Simplified: just move along Y based on pointer delta
  const deltaY = event.clientY - dragStartPointer.y;
  const travel = (mesh.userData.motion.travel_mm || 60) / 1000;
  const newY = mesh.userData.originalPosition.y - THREE.MathUtils.clamp(deltaY * 0.001, 0, travel);
  mesh.position.y = newY;
}

function highlightMesh(mesh, on) {
  if (on) {
    mesh.userData.highlightMaterial = mesh.userData.highlightMaterial || 
      new THREE.MeshStandardMaterial({
        color: 0x4ade80,
        emissive: 0x4ade80,
        emissiveIntensity: 0.5,
        metalness: 0,
        roughness: 0.5,
        transparent: true,
        opacity: 0.8
      });
    mesh.material = mesh.userData.highlightMaterial;
  } else {
    mesh.material = mesh.userData.originalMaterial;
  }
}

function updateTooltip(event) {
  const intersects = getIntersects(event.clientX, event.clientY);
  if (intersects.length > 0) {
    const mesh = intersects[0].object;
    tooltip.textContent = `${mesh.userData.partType}: ${mesh.name}`;
    tooltip.style.left = event.clientX + 16 + 'px';
    tooltip.style.top = event.clientY + 16 + 'px';
    tooltip.classList.add('visible');
  } else {
    tooltip.classList.remove('visible');
  }
}

// Event listeners
renderer.domElement.addEventListener('pointerdown', onPointerDown);
renderer.domElement.addEventListener('pointermove', onPointerMove);
renderer.domElement.addEventListener('pointerup', onPointerUp);
renderer.domElement.addEventListener('pointerleave', onPointerUp);
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());

modelSelect.addEventListener('change', () => loadModel(modelSelect.value));

debugToggle.addEventListener('click', () => {
  debugPanel.classList.toggle('visible');
  debugToggle.classList.toggle('active');
});

function updateDebugPanel() {
  if (!modelData || !currentModel) return;
  debugModelName.textContent = modelData.model;
  debugParts.innerHTML = '';
  
  interactiveMeshes.forEach(mesh => {
    const div = document.createElement('div');
    div.className = 'part interactive';
    div.textContent = `${mesh.userData.partType} | ${mesh.name} | pos: ${mesh.position.y.toFixed(4)} rot: ${mesh.rotation.y.toFixed(4)}`;
    div.onclick = () => {
      if (mesh.userData.partType === 'key') pressKey(mesh, mesh.userData.motion);
    };
    debugParts.appendChild(div);
  });
}

// Resize
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let frameCount = 0;
const frameCounter = document.getElementById('frame-counter');

// Animation loop
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
  frameCount++;
  if (frameCounter) frameCounter.textContent = `Frame: ${frameCount}`;
  if (frameCount % 60 === 0) {
    console.log('Frame:', frameCount, 'Camera:', camera.position);
  }
}

// Start
loadModel(MODELS[0].id).catch(err => {
  console.error('Initial model load failed:', err);
  updateStatus('Initial load failed, but continuing...');
});
modelSelect.value = MODELS[0].id;
animate();