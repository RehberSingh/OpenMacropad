import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { gsap } from 'gsap';

// Debug mode
const DEBUG = new URLSearchParams(window.location.search).has('debug');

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
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = null;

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
  
  try {
    // Load GLB - encode URL for spaces
    const encodedId = encodeURIComponent(modelId);
    const gltf = await loader.loadAsync(`/models/${encodedId}.glb`);
    currentModel = gltf.scene;
    scene.add(currentModel);
    
    // Load parts JSON
    const partsResp = await fetch(`/models/${encodedId}.json`);
    modelData = await partsResp.json();
    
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
    const box = new THREE.Box3().setFromObject(currentModel);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    currentModel.position.sub(center);
    controls.target.set(0, size.y * 0.1, 0);
    
    // Adjust camera distance based on model size
    const maxDim = Math.max(size.x, size.y, size.z);
    controls.minDistance = maxDim * 0.6;
    controls.maxDistance = maxDim * 3;
    camera.position.set(0, maxDim * 0.8, maxDim * 0.8);
    
    loadingEl.classList.add('hidden');
    updateDebugPanel();
    
  } catch (err) {
    console.error('Failed to load model:', err);
    loadingText.textContent = 'Failed to load model';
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

// Animation loop
function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

// Start
loadModel(MODELS[0].id);
modelSelect.value = MODELS[0].id;
animate();