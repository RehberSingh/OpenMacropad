import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gsap } from 'gsap';

const DEG2RAD = Math.PI / 180;

const MODELS = [
  { id: 'Macropad 1 Assembly', name: 'Macropad 1', detail: '16 keys', slug: 'module-1' },
  { id: 'Macropad 2 Assembly', name: 'Macropad 2', detail: '12 keys · 4 encoders', slug: 'module-2' },
  { id: 'Macropad 3 Assembly', name: 'Macropad 3', detail: '12 keys · 4 pots', slug: 'module-3' },
  { id: 'Macropad 5 Assembly', name: 'Macropad 5', detail: '4 encoders · 3 faders', slug: 'module-5' },
];

const DEBUG = new URLSearchParams(window.location.search).has('debug');

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const container = document.getElementById('canvas-container');
const modelSelector = document.getElementById('model-selector');
const prevModelBtn = document.getElementById('prev-model');
const explodeToggleBtn = document.getElementById('explode-toggle');
const nextModelBtn = document.getElementById('next-model');
const moduleDotBtns = Array.from(document.querySelectorAll('.module-dot'));
const cameraPresetBtns = Array.from(document.querySelectorAll('.preset-btn'));
const themeToggleBtn = document.getElementById('theme-toggle');
const highlightToggleBtn = document.getElementById('highlight-toggle');
const infoToggleBtn = document.getElementById('info-toggle');
const infoPaneEl = document.getElementById('info-pane');
const infoCloseBtn = document.getElementById('info-close-btn');
const infoHeaderMetaEl = document.querySelector('.info-header-meta');
const infoPaneScrollEl = document.getElementById('info-pane-scroll');
const infoModuleTag = document.getElementById('info-module-tag');
const infoModuleBadge = document.getElementById('info-module-badge');
const infoModuleTitle = document.getElementById('info-module-title');
const infoModuleSubtitle = document.getElementById('info-module-subtitle');
const infoStatsGrid = document.getElementById('info-stats-grid');
const infoSectionsList = document.getElementById('info-sections-list');
const infoHighlightsList = document.getElementById('info-highlights-list');
const infoTagsContainer = document.getElementById('info-tags-container');
const infoTabBtns = Array.from(document.querySelectorAll('.info-tab-btn'));
const layerCalloutsEl = document.getElementById('layer-callouts');
const loadingEl = document.getElementById('loading');
const loadingBar = document.getElementById('loading-bar');
const loadingText = document.getElementById('loading-text');
const debugToggle = document.getElementById('debug-toggle');
const debugPanel = document.getElementById('debug-panel');
const debugParts = document.getElementById('debug-parts');
const tooltip = document.getElementById('tooltip');
const errorDisplay = document.getElementById('error-display');

function setLoadingProgress(progress) {
  if (!loadingBar) return;
  const pct = Math.max(0, Math.min(100, Math.round(progress * 100)));
  loadingBar.style.width = `${pct}%`;
}

function setLoading(visible, text) {
  if (text && loadingText) loadingText.textContent = text;
  if (visible) {
    container.classList.remove('ready');
  } else {
    setLoadingProgress(1);
    container.classList.add('ready');
  }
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
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.environmentIntensity = 0.35;

const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.0005,
  20,
);
camera.position.set(-0.06, 0.08, 0.19);

const controls = new OrbitControls(camera, renderer.domElement);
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

const hemiLight = new THREE.HemisphereLight(0xfffdf8, 0x706b60, 0.48);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfffcf5, 2.35);
keyLight.position.set(-0.18, 0.32, 0.24);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.bias = -0.00015;
keyLight.shadow.normalBias = 0.00025;
scene.add(keyLight);
scene.add(keyLight.target);

const fillLight = new THREE.DirectionalLight(0xeef2f8, 0.55);
fillLight.position.set(0.24, 0.1, 0.12);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(0xffffff, 0.65);
rimLight.position.set(0.06, 0.26, -0.24);
scene.add(rimLight);

// Floating studio floor shadow receiver below the hovering macropad.
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.ShadowMaterial({
    color: 0x18181b,
    opacity: 0.1,
    transparent: true,
    depthWrite: false,
  }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.06;
ground.receiveShadow = true;
ground.renderOrder = 2;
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
contactShadow.position.y = -0.0598;
contactShadow.renderOrder = 1;
scene.add(contactShadow);

let isDarkMode = false;

function applyStudioTheme(dark, animate = true) {
  isDarkMode = Boolean(dark);
  document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
  if (themeToggleBtn) {
    themeToggleBtn.setAttribute(
      'aria-label',
      isDarkMode ? 'Switch to light studio' : 'Switch to obsidian stage',
    );
    themeToggleBtn.setAttribute(
      'title',
      isDarkMode ? 'Switch to light studio' : 'Switch to obsidian stage',
    );
  }

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', isDarkMode ? '#121215' : '#f4f3ef');
  }

  const hemiColor = isDarkMode ? 0xcbd5e1 : 0xfffdf8;
  const hemiGround = isDarkMode ? 0x0f172a : 0x706b60;
  const hemiIntensity = isDarkMode ? 0.34 : 0.48;

  const keyIntensity = isDarkMode ? 2.15 : 2.35;
  const fillIntensity = isDarkMode ? 0.38 : 0.55;

  const rimColor = isDarkMode ? 0x93c5fd : 0xffffff;
  const rimIntensity = isDarkMode ? 1.45 : 0.65;

  const groundColor = isDarkMode ? 0x000000 : 0x18181b;
  const groundOpacity = isDarkMode ? 0.35 : 0.1;

  if (animate) {
    gsap.to(hemiLight, { intensity: hemiIntensity, duration: 0.45 });
    gsap.to(keyLight, { intensity: keyIntensity, duration: 0.45 });
    gsap.to(fillLight, { intensity: fillIntensity, duration: 0.45 });
    gsap.to(rimLight, { intensity: rimIntensity, duration: 0.45 });
    gsap.to(ground.material, { opacity: groundOpacity, duration: 0.45 });
  } else {
    hemiLight.intensity = hemiIntensity;
    keyLight.intensity = keyIntensity;
    fillLight.intensity = fillIntensity;
    rimLight.intensity = rimIntensity;
    ground.material.opacity = groundOpacity;
  }

  hemiLight.color.setHex(hemiColor);
  hemiLight.groundColor.setHex(hemiGround);
  rimLight.color.setHex(rimColor);
  ground.material.color.setHex(groundColor);

  try {
    localStorage.setItem('macropad-theme', isDarkMode ? 'dark' : 'light');
  } catch {}
}

const savedTheme = localStorage.getItem('macropad-theme');
// Default is light mode unless user previously clicked dark mode
const isInitialDark = savedTheme === 'dark';
applyStudioTheme(isInitialDark, false);

let highlightsEnabled = false;
try {
  const savedHighlights = localStorage.getItem('macropad_highlights');
  if (savedHighlights !== null) {
    highlightsEnabled = savedHighlights === 'true';
  }
} catch {
  // Ignore
}

function updateHighlightToggleUI() {
  if (!highlightToggleBtn) return;
  highlightToggleBtn.classList.toggle('active', highlightsEnabled);
  highlightToggleBtn.setAttribute('aria-pressed', highlightsEnabled ? 'true' : 'false');
  highlightToggleBtn.setAttribute(
    'title',
    highlightsEnabled
      ? 'Highlights: On (click to remove)'
      : 'Highlights: Off (click to enable)',
  );
  highlightToggleBtn.setAttribute(
    'aria-label',
    highlightsEnabled
      ? 'Disable component highlights'
      : 'Enable component highlights',
  );
}

function setHighlightsEnabled(enabled) {
  highlightsEnabled = Boolean(enabled);
  try {
    localStorage.setItem('macropad_highlights', highlightsEnabled ? 'true' : 'false');
  } catch {
    // Ignore
  }
  updateHighlightToggleUI();

  if (!highlightsEnabled) {
    if (hoveredMesh) {
      const meta = meshMeta.get(hoveredMesh);
      if (meta?.node) {
        setNodeHighlight(meta.node, 0);
      }
    }
    partStates.forEach((_, node) => {
      setNodeHighlight(node, 0);
    });
    if (currentHighlightedLayerKey) {
      const record = loadedModels.get(currentModelId);
      const entries = record?.layerEntries?.[currentHighlightedLayerKey] || [];
      entries.forEach(({ materials, baseEmissive }) => {
        materials.forEach((mat, idx) => {
          if (!mat || !mat.emissive) return;
          const base = baseEmissive[idx];
          if (base?.color) mat.emissive.copy(base.color);
          mat.emissiveIntensity = base?.intensity ?? 1;
        });
      });
    }
  } else {
    if (hoveredMesh) {
      const meta = meshMeta.get(hoveredMesh);
      if (meta?.node) {
        const state = partStates.get(meta.node);
        setNodeHighlight(meta.node, state?.isPressed ? 0.42 : 0.24);
      }
    }
    if (currentHighlightedLayerKey) {
      const key = currentHighlightedLayerKey;
      currentHighlightedLayerKey = null;
      highlightExplodedLayer(key);
    }
  }
}

updateHighlightToggleUI();

// ---------------------------------------------------------------------------
// Module Specifications & Info Pane
// ---------------------------------------------------------------------------

const MODULE_INFO_DATA = [
  {
    id: 'Macropad 1 Assembly',
    index: 0,
    moduleNum: 1,
    tag: 'MODULE 01 · 16-KEY MATRIX',
    title: 'Macropad 1',
    subtitle: 'High-density 4×4 mechanical grid for macro power users, shortcuts & streaming.',
    badge: 'Linear · Hot-Swap',
    stats: [
      { label: 'Controls', value: '16 Keys' },
      { label: 'Switches', value: 'Outemu Red' },
      { label: 'Travel', value: '3.5 mm' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Switch Architecture',
        description:
          'Equipped with 16 Outemu Red linear switches (45gf actuation force) featuring a silky smooth downstroke and low acoustic footprint. Integrated Kailh hot-swap sockets allow full key switch swapping without desoldering.',
      },
      {
        heading: 'Industrial Design',
        description:
          'Enclosed in a Bambu Matte Ivory White PLA chassis with a textured 0.16mm layer surface. Acoustic cavity ribbing minimizes case ping and resonant hollow frequencies.',
      },
      {
        heading: 'Controller & Interconnect',
        description:
          'Powered by a dual-core RP2040 microcontroller running QMK/VIAL firmware. Features 4 customizable memory layers, USB-C connectivity, and side docking bus pins.',
      },
    ],
    highlights: [
      '16 fully programmable MX mechanical keys',
      'Outemu Red linear switches (smooth 45g actuation)',
      'Kailh hot-swappable MX switch sockets',
      'Bambu Matte Ivory PLA acoustic-damped case',
      'QMK & VIAL real-time GUI macro remapping',
    ],
    tags: ['Blender', 'Photoshop', 'Unreal Engine', 'Dev Shortcuts', 'Streaming Deck'],
  },
  {
    id: 'Macropad 2 Assembly',
    index: 1,
    moduleNum: 2,
    tag: 'MODULE 02 · HYBRID NAVIGATION',
    title: 'Macropad 2',
    subtitle: 'Precision hybrid deck pairing 12 clicky keys with quad rotary encoders.',
    badge: 'Clicky · 4 Encoders',
    stats: [
      { label: 'Controls', value: '12 Keys + 4 Enc' },
      { label: 'Switches', value: 'Outemu Blue' },
      { label: 'Encoders', value: '24-Detent + Click' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Tactile Click Switches',
        description:
          'Custom fitted with 12 Outemu Blue clicky switches (50gf actuation force) engineered with audible tactile feedback jackets for positive confirmation during precision CAD work and shortcut execution.',
      },
      {
        heading: 'Quad Stepped Encoders',
        description:
          'Four 24-detent digital rotary encoders topped with knurled aluminum knobs and laser-etched index indicators. Each encoder features an integrated pushbutton switch for secondary modes.',
      },
      {
        heading: 'Docking & Hardware Bus',
        description:
          'Standardized 92.2 × 107.2 mm footprint with magnetic edge interlock. Gold-plated ENIG PCB pads ensure reliable power and signal distribution across modular assemblies.',
      },
    ],
    highlights: [
      '12 Outemu Blue clicky switches with audible jacket click',
      '4 precision rotary encoders with knurled aluminum knobs',
      'Pushbutton encoder switches for dual-mode navigation',
      'Dedicated timeline scrub, zoom, and volume rotation',
      'Full QMK/VIAL encoder layer mapping',
    ],
    tags: ['CAD / Fusion 360', 'DaVinci Resolve', 'Timeline Scrub', 'Audio Zoom', 'Figma'],
  },
  {
    id: 'Macropad 3 Assembly',
    index: 2,
    moduleNum: 3,
    tag: 'MODULE 03 · ANALOG PARAMETER',
    title: 'Macropad 3',
    subtitle: 'Tactile keypad featuring quad continuous 300° analog potentiometers.',
    badge: 'Tactile · 4 Pots',
    stats: [
      { label: 'Controls', value: '12 Keys + 4 Pots' },
      { label: 'Switches', value: 'Outemu Purple' },
      { label: 'Pot Angle', value: '300° Sweep' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Quiet Tactile Switches',
        description:
          'Configured with 12 Outemu Purple tactile switches (45gf actuation). Delivers a distinct, responsive bump without the loud acoustic click of blue switches, ideal for focused studio environments.',
      },
      {
        heading: 'Smooth Analog Potentiometers',
        description:
          'Four 300° continuous analog sweep potentiometers with low-friction rotational dampening. Ideal for synth filter sweeps, color balance grading, and continuous parameter tuning.',
      },
      {
        heading: 'Analog Filtering Subsystem',
        description:
          'Hardware RC filtering and 12-bit ADC oversampling on the RP2040 core guarantee noise-free, jitter-free analog control value transmission over USB-MIDI and HID.',
      },
    ],
    highlights: [
      '12 Outemu Purple switches with soft tactile bump',
      '4 smooth 300° continuous analog potentiometers',
      'Rotary position indicator mark with live drag feedback',
      '12-bit high-resolution analog ADC oversampling',
      'USB-MIDI CC & HID gamepad analog axis output',
    ],
    tags: ['Ableton Live', 'Color Grading', 'Analog Synth CC', 'Lightroom Sliders', 'MIDI'],
  },
  {
    id: 'Macropad 5 Assembly',
    index: 3,
    moduleNum: 4,
    tag: 'MODULE 04 · STUDIO MIXER',
    title: 'Macropad 5',
    subtitle: 'Broadcast audio mixing console with quad encoders & triple slide faders.',
    badge: '3 Faders · 4 Encoders',
    stats: [
      { label: 'Controls', value: '3 Faders + 4 Enc' },
      { label: 'Fader Stroke', value: '40 mm' },
      { label: 'Encoders', value: '4 Detented' },
      { label: 'Footprint', value: '92.2 × 107.2 mm' },
    ],
    sections: [
      {
        heading: 'Triple 40mm Slide Faders',
        description:
          'Three high-durability 40mm linear slide potentiometers with custom aluminum fader caps and center-guided travel slots, tuned for broadcast volume automation and crossfades.',
      },
      {
        heading: 'Quad Rotary Gallery',
        description:
          'Four top-mounted stepped rotary encoders provide immediate fingertip access to panning, EQ frequency bands, gain trims, or multi-track send levels.',
      },
      {
        heading: 'Studio Ergonomics',
        description:
          'Dual-tier ergonomic profile with 26° inclined faceplate and non-slip silicone base pads to withstand continuous slider manipulation during live broadcast sessions.',
      },
    ],
    highlights: [
      '3 precision 40mm linear slide potentiometers',
      '4 stepped rotary encoders with pushbutton click',
      'Dual-tier studio console faceplate angle',
      'Mackie Control & MIDI CC volume channel mapping',
      'OBS Studio / Premiere Pro / DaVinci mixer integration',
    ],
    tags: ['OBS Studio', 'Broadcast Audio', 'Premiere Pro', 'Mixer Faders', 'DAW Volume'],
  },
];

let infoPaneOpen = false;
let viewOffsetTween = null;
const viewOffsetState = { progress: 0 };

function updateCameraViewOffset() {
  const paneW = infoPaneEl ? infoPaneEl.offsetWidth : 520;
  // On desktop/tablet, shift model to the left by half the floating pane width + inset
  const maxOffset = window.innerWidth >= 861 ? (paneW + 24) / 2 : 0;
  const currentOffset = maxOffset * viewOffsetState.progress;

  if (currentOffset > 0.5) {
    camera.setViewOffset(
      window.innerWidth,
      window.innerHeight,
      currentOffset,
      0,
      window.innerWidth,
      window.innerHeight,
    );
  } else {
    camera.clearViewOffset();
  }
}

let activeInfoTextTween = null;

function applyInfoPaneData(index) {
  const info = MODULE_INFO_DATA[index];
  if (!info || !infoPaneEl) return;

  if (infoModuleTag) infoModuleTag.textContent = info.tag;
  if (infoModuleBadge) infoModuleBadge.textContent = info.badge || '';
  if (infoModuleTitle) infoModuleTitle.textContent = info.title;
  if (infoModuleSubtitle) infoModuleSubtitle.textContent = info.subtitle;

  if (infoStatsGrid) {
    infoStatsGrid.innerHTML = info.stats
      .map(
        (stat) => `
        <div class="info-stat-card">
          <span class="info-stat-label">${stat.label}</span>
          <span class="info-stat-value">${stat.value}</span>
        </div>`,
      )
      .join('');
  }

  if (infoSectionsList) {
    infoSectionsList.innerHTML = info.sections
      .map(
        (sec) => `
        <div class="info-section-item">
          <div class="info-section-title">${sec.heading}</div>
          <p class="info-section-desc">${sec.description}</p>
        </div>`,
      )
      .join('');
  }

  if (infoHighlightsList) {
    infoHighlightsList.innerHTML = info.highlights
      .map(
        (hl) => `
        <li class="info-highlight-item">
          <svg class="info-check-icon" viewBox="0 0 24 24" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span>${hl}</span>
        </li>`,
      )
      .join('');
  }

  if (infoTagsContainer) {
    infoTagsContainer.innerHTML = info.tags
      .map((t) => `<span class="info-tag-chip">${t}</span>`)
      .join('');
  }
}

function updateInfoPaneContent(index, direction = 0, duration = 0) {
  if (infoTabBtns.length) {
    infoTabBtns.forEach((btn, idx) => {
      const isSelected = idx === index;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
  }

  const animTargets = [
    infoHeaderMetaEl || document.querySelector('.info-header-meta'),
    infoPaneScrollEl || document.getElementById('info-pane-scroll'),
  ].filter(Boolean);

  if (activeInfoTextTween) {
    activeInfoTextTween.kill();
    activeInfoTextTween = null;
  }

  // If pane is closed or duration is 0, update instantly
  if (!infoPaneOpen || duration <= 0 || direction === 0 || !animTargets.length) {
    gsap.set(animTargets, { opacity: 1, x: 0 });
    applyInfoPaneData(index);
    if (infoPaneScrollEl) infoPaneScrollEl.scrollTop = 0;
    return;
  }

  const dirSign = direction > 0 ? 1 : -1;
  const slideDist = 24; // px to slide in sync with the 3D model arc
  const halfDuration = duration * 0.46;
  const secondHalfDuration = duration - halfDuration;

  activeInfoTextTween = gsap.timeline({
    onComplete: () => {
      gsap.set(animTargets, { opacity: 1, x: 0 });
      activeInfoTextTween = null;
    },
  });

  // Phase 1: Slide out in direction of transition and fade out
  activeInfoTextTween.to(animTargets, {
    opacity: 0,
    x: -dirSign * slideDist,
    duration: halfDuration,
    ease: 'power2.in',
    onComplete: () => {
      applyInfoPaneData(index);
      if (infoPaneScrollEl) infoPaneScrollEl.scrollTop = 0;
      gsap.set(animTargets, {
        opacity: 0,
        x: dirSign * slideDist,
      });
    },
  });

  // Phase 2: Slide in from opposite side and fade in over remaining time
  activeInfoTextTween.to(animTargets, {
    opacity: 1,
    x: 0,
    duration: secondHalfDuration,
    ease: 'power2.out',
  });
}

function setInfoPaneOpen(open) {
  infoPaneOpen = Boolean(open);
  document.body.classList.toggle('info-pane-open', infoPaneOpen);
  if (infoPaneEl) {
    infoPaneEl.classList.toggle('open', infoPaneOpen);
    infoPaneEl.setAttribute('aria-hidden', infoPaneOpen ? 'false' : 'true');
  }
  if (infoToggleBtn) {
    infoToggleBtn.classList.toggle('active', infoPaneOpen);
    infoToggleBtn.setAttribute('aria-expanded', infoPaneOpen ? 'true' : 'false');
  }

  if (infoPaneOpen) {
    // If currently exploded, smoothly collapse back to assembled
    const record = loadedModels.get(currentModelId);
    if (record?.isExploded) {
      setRecordExploded(record, false, true);
    }
    updateInfoPaneContent(currentModelIndex);
  }

  if (viewOffsetTween) viewOffsetTween.kill();
  viewOffsetTween = gsap.to(viewOffsetState, {
    progress: infoPaneOpen ? 1 : 0,
    duration: 0.45,
    ease: 'power3.out',
    onUpdate: updateCameraViewOffset,
    onComplete: () => {
      updateCameraViewOffset();
      viewOffsetTween = null;
    },
  });
}

updateInfoPaneContent(0);

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

let loader = null;
let currentModel = null;
let currentModelId = null;
let currentModelIndex = 0;
let modelData = null;
let hasFramedOnce = false;
let activeTransitionTween = null;
const loadedModels = new Map();

let interactiveMeshes = [];
const meshMeta = new WeakMap();
const partStates = new WeakMap();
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
  const shadowExtent = maxDim * 1.35;
  const floorY = -maxDim * 0.58;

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

let currentCameraPreset = 'hero';

function computeCameraPresetState(view = 'hero', size, isExploded = false) {
  const maxDim = Math.max(size.x, size.y, size.z);
  const fitDistance =
    (maxDim * 0.5) / Math.tan((camera.fov * DEG2RAD) / 2);
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  // Zoom out on portrait/mobile viewports so the full macropad has breathing room
  const mobileZoomOut =
    aspect < 1
      ? THREE.MathUtils.clamp(0.7 / Math.max(aspect, 0.42), 1.2, 1.5)
      : 1.0;
  const explodeZoom = isExploded ? (aspect < 1 ? 1.32 : 1.22) : 1.0;
  const baseDistance = fitDistance * 1.72 * mobileZoomOut;
  const distance = baseDistance * explodeZoom;
  const target = new THREE.Vector3(0, 0, 0);

  let direction;
  if (view === 'top') {
    // Face-on orthogonal view tilted 26 degrees matching the macropad body
    direction = new THREE.Vector3(0.0, 0.90, 0.44).normalize();
  } else if (view === 'side') {
    // Eye-level mechanical silhouette profile view
    direction = new THREE.Vector3(1.0, 0.12, 0.16).normalize();
  } else {
    // Sleek hardware-ad hero camera angle looking at the tilted hovering macropad
    direction = new THREE.Vector3(-0.32, 0.44, 1.0).normalize();
  }

  const position = target.clone().addScaledVector(direction, distance);
  return { maxDim, baseDistance, distance, target, position };
}

function computeDefaultCameraState(size, isExploded = false) {
  return computeCameraPresetState('hero', size, isExploded);
}

function updateCameraPresetUI(view) {
  currentCameraPreset = view;
  cameraPresetBtns.forEach((btn) => {
    const isActive = btn.dataset.view === view;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });
}

function setCameraPreset(view = 'hero', animate = true) {
  preExplodeCameraState = null;
  updateCameraPresetUI(view);
  const record = loadedModels.get(currentModelId);
  if (!record) return;
  const { target, position } = computeCameraPresetState(
    view,
    record.size,
    Boolean(record.isExploded),
  );
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(controls.target);
  if (animate) {
    gsap.to(camera.position, {
      x: position.x,
      y: position.y,
      z: position.z,
      duration: 0.68,
      ease: 'power3.inOut',
    });
    gsap.to(controls.target, {
      x: target.x,
      y: target.y,
      z: target.z,
      duration: 0.68,
      ease: 'power3.inOut',
    });
  } else {
    camera.position.copy(position);
    controls.target.copy(target);
    controls.update();
  }
}

function frameModel(size) {
  const { maxDim, baseDistance, target, position } = computeCameraPresetState(
    'hero',
    size,
    false,
  );

  camera.position.copy(position);
  camera.near = Math.max(maxDim / 400, 0.0001);
  camera.far = Math.max(maxDim * 60, 5);
  camera.updateProjectionMatrix();
  if (infoPaneOpen) {
    updateCameraViewOffset();
  }

  controls.target.copy(target);
  controls.minDistance = baseDistance * 0.32;
  controls.maxDistance = baseDistance * 4.5;
  controls.update();
}

function resetCameraView(animate = true) {
  setCameraPreset('hero', animate);
}

function centerModel(root) {
  // Hover in the middle, tilted up ~26 degrees toward the viewer like a phone/hardware ad
  root.position.set(0, 0, 0);
  root.rotation.set(26 * DEG2RAD, 0, 0);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());

  root.position.sub(center);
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

    if (!object.isMesh && !object.isLineSegments) return;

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

function buildInteractiveParts(root, data, faceplateMaterial = null) {
  const modelInteractiveMeshes = [];
  const modelInteractiveNodes = new Map();

  const definitions = new Map(
    (data.interactive || []).map((part) => {
      const cloned = { ...part };
      if ((data.id === 'macropad-2' || data.model?.includes('2')) && cloned.type === 'key') {
        cloned.switchVariant = 'blue';
        cloned.switchFeel = 'clicky';
        if (!cloned.switchLabel || cloned.switchLabel.includes('Red')) {
          cloned.switchLabel = 'Outemu Blue (Clicky)';
        }
      } else if ((data.id === 'macropad-3' || data.model?.includes('3')) && cloned.type === 'key') {
        cloned.switchVariant = 'purple';
        cloned.switchFeel = 'tactile';
        if (!cloned.switchLabel || cloned.switchLabel.includes('Red')) {
          cloned.switchLabel = 'Outemu Purple (Tactile)';
        }
      }
      return [cloned.name, cloned];
    }),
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
        meshes: [],
        isPressed: false,
        pressComplete: false,
        releaseQueued: false,
        activeTimeline: null,
      });
      modelInteractiveNodes.set(definition.name, node);
      if (definition.type === 'encoder' || definition.type === 'pot') {
        indicatorNodes.push(node);
      }
    }

    partStates.get(node).meshes.push(object);
    modelInteractiveMeshes.push(object);
  });

  // Add a short radial index line on the top face of each encoder/pot knob
  // extending from near the outer edge toward (but not reaching) the center,
  // using the exact same matte ivory material as the faceplate.
  if (indicatorNodes.length) {
    const indicatorMaterial = faceplateMaterial
      ? faceplateMaterial.clone()
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(0.84, 0.81, 0.75),
          metalness: 0.0,
          roughness: 0.95,
          envMapIntensity: 0.2,
        });

    indicatorNodes.forEach((node) => {
      const state = partStates.get(node);
      if (!state || !state.meshes.length) return;

      // Find the primary knob mesh with the highest top surface in local space
      let knobMesh = state.meshes[0];
      let bestMaxY = -Infinity;
      state.meshes.forEach((mesh) => {
        if (!mesh.geometry) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox;
        if (bb && bb.max.y > bestMaxY) {
          bestMaxY = bb.max.y;
          knobMesh = mesh;
        }
      });

      if (!knobMesh.geometry) return;
      if (!knobMesh.geometry.boundingBox) {
        knobMesh.geometry.computeBoundingBox();
      }
      const bbox = knobMesh.geometry.boundingBox;
      if (!bbox || bbox.isEmpty()) return;

      const sizeX = bbox.max.x - bbox.min.x;
      const sizeY = bbox.max.y - bbox.min.y;
      const sizeZ = bbox.max.z - bbox.min.z;
      const outerRadius = Math.min(sizeX, sizeZ) * 0.5;
      if (outerRadius <= 0) return;

      const cx = (bbox.min.x + bbox.max.x) * 0.5;
      const cz = (bbox.min.z + bbox.max.z) * 0.5;
      const topY = bbox.max.y;

      // Radial line from near the outer top rim (just inside the top chamfer)
      // partway toward the center, stopping well before the center
      const rOuter = outerRadius * 0.8;
      const rInner = outerRadius * 0.34;
      const lineLength = rOuter - rInner;
      const rMid = (rOuter + rInner) * 0.5;
      const lineWidth = outerRadius * 0.095;
      const lineHeight = Math.max(sizeY * 0.015, outerRadius * 0.025);

      const lineGeometry = new THREE.BoxGeometry(
        lineWidth,
        lineHeight,
        lineLength,
      );
      const marker = new THREE.Mesh(lineGeometry, indicatorMaterial);
      marker.name = `${node.name}_indicator`;
      marker.position.set(cx, topY + lineHeight * 0.35, cz - rMid);
      marker.castShadow = false;
      marker.receiveShadow = true;
      marker.raycast = () => {};
      knobMesh.add(marker);
    });
  }

  return {
    interactiveMeshes: modelInteractiveMeshes,
    interactiveNodes: modelInteractiveNodes,
  };
}

function prepareModelRecord(modelId, index, holder, root, data) {
  const box = centerModel(root);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const caseMeshes = [];
  let faceplateMaterial = null;

  root.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    const objectMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    objectMaterials.forEach((material) => {
      if (!material) return;
      if ('envMapIntensity' in material) material.envMapIntensity = 0.7;

      if (material.name === 'Bambu Matte Ivory White (PLA)') {
        material.color.setRGB(0.84, 0.81, 0.75);
        material.envMapIntensity = 0.2;
        material.roughness = 0.95;
        material.metalness = 0.0;
        if (material.map) {
          material.map.wrapS = THREE.RepeatWrapping;
          material.map.wrapT = THREE.RepeatWrapping;
          material.map.anisotropy = maxAniso;
          material.map.needsUpdate = true;
        }
        if (material.normalMap) {
          material.normalMap.wrapS = THREE.RepeatWrapping;
          material.normalMap.wrapT = THREE.RepeatWrapping;
          material.normalMap.anisotropy = maxAniso;
          material.normalScale.set(0.48, 0.48);
          material.normalMap.needsUpdate = true;
        }
        if (!faceplateMaterial) faceplateMaterial = material;
        if (object.geometry) caseMeshes.push(object);
      } else if (material.name === 'Resin Printer Black') {
        material.color.setRGB(0.024, 0.024, 0.027);
        material.roughness = 0.88;
        material.metalness = 0.0;
        material.envMapIntensity = 0.22;
      } else if (material.name === 'Switch Upper Housing Translucent') {
        material.transparent = true;
        material.opacity = 0.36;
        material.depthWrite = false;
        material.roughness = 0.12;
        material.envMapIntensity = 1.4;
        object.castShadow = false;
      } else if (material.name === 'PCB Soldermask Green') {
        material.color.setRGB(0.06, 0.24, 0.13);
        material.roughness = 0.42;
        material.metalness = 0.04;
        material.envMapIntensity = 0.55;
      } else if (material.name === 'Gold ENIG') {
        material.color.setRGB(0.94, 0.76, 0.26);
        material.roughness = 0.18;
        material.metalness = 1.0;
        material.envMapIntensity = 1.3;
      } else if (material.name === 'MX Stem Blue') {
        material.color.setRGB(0.01, 0.46, 0.92);
        material.roughness = 0.35;
        material.metalness = 0.0;
        material.envMapIntensity = 0.6;
      } else if (material.name === 'MX Stem Purple') {
        material.color.setRGB(0.48, 0.12, 0.78);
        material.roughness = 0.35;
        material.metalness = 0.0;
        material.envMapIntensity = 0.6;
      } else if (material.name === 'MX Stem Red') {
        material.color.setRGB(0.85, 0.14, 0.14);
        material.roughness = 0.35;
        material.metalness = 0.0;
        material.envMapIntensity = 0.6;
      }

      material.needsUpdate = true;
    });
  });

  // Add subtle architectural seam/crease definition to the matte ivory case
  if (caseMeshes.length) {
    const caseEdgeMaterial = new THREE.LineBasicMaterial({
      color: 0x827b6e,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    caseMeshes.forEach((mesh) => {
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 26);
      const lines = new THREE.LineSegments(edgesGeo, caseEdgeMaterial);
      lines.raycast = () => {};
      mesh.add(lines);
    });
  }

  const interactive = buildInteractiveParts(root, data, faceplateMaterial);

  let explodeGroups = null;
  let recordLayerEntries = null;
  const stemEntries = [];
  if (data.explodeLayers) {
    explodeGroups = {
      controls: new THREE.Group(),
      faceplate: new THREE.Group(),
      switches: new THREE.Group(),
      pcb: new THREE.Group(),
      baseCase: new THREE.Group(),
    };
    explodeGroups.controls.name = 'ExplodeGroup_Controls';
    explodeGroups.faceplate.name = 'ExplodeGroup_Faceplate';
    explodeGroups.switches.name = 'ExplodeGroup_Switches';
    explodeGroups.pcb.name = 'ExplodeGroup_PCB';
    explodeGroups.baseCase.name = 'ExplodeGroup_BaseCase';

    const interactiveNodeSet = new Set(interactive.interactiveNodes.values());
    const directChildren = [...root.children];
    directChildren.forEach((child) => {
      if (interactiveNodeSet.has(child) || /^(Key|Enc|Pot|Fader)_/.test(child.name)) {
        explodeGroups.controls.add(child);
        const scale = child.scale.clone();
        child.traverse((sub) => {
          if (!sub.isMesh) return;
          const mats = Array.isArray(sub.material) ? sub.material : [sub.material];
          if (
            mats.some(
              (m) =>
                m &&
                m.name &&
                (m.name.startsWith('MX Stem') ||
                  (child.name.startsWith('Fader_') &&
                    (m.name === 'Polished Silver' || m.name === 'Steel Satin'))),
            )
          ) {
            stemEntries.push({
              mesh: sub,
              basePos: sub.position.clone(),
              scale,
            });
          }
        });
      } else if (child.name.startsWith('Layer_Faceplate')) {
        explodeGroups.faceplate.add(child);
      } else if (child.name.startsWith('Layer_BaseCase')) {
        explodeGroups.baseCase.add(child);
      } else if (child.name.startsWith('Layer_PCB')) {
        explodeGroups.pcb.add(child);
      } else if (child.name.startsWith('Layer_Switches')) {
        explodeGroups.switches.add(child);
      }
    });

    root.add(
      explodeGroups.controls,
      explodeGroups.faceplate,
      explodeGroups.switches,
      explodeGroups.pcb,
      explodeGroups.baseCase,
    );

    const layerEntries = {
      controls: [],
      faceplate: [],
      switches: [],
      pcb: [],
      baseCase: [],
    };
    Object.entries(explodeGroups).forEach(([key, group]) => {
      group.traverse((obj) => {
        if (!obj.isMesh || obj.name.endsWith('_indicator')) return;
        const wasArray = Array.isArray(obj.material);
        const mats = (wasArray ? obj.material : [obj.material]).filter(Boolean);
        const clonedMats = mats.map((mat) => {
          if (meshMeta.has(obj)) return mat;
          return mat.clone();
        });
        if (!meshMeta.has(obj)) {
          obj.material = wasArray ? clonedMats : clonedMats[0];
        }
        const baseEmissive = clonedMats.map((m) => ({
          color: m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0),
          intensity: m.emissiveIntensity ?? 1,
        }));
        layerEntries[key].push({
          mesh: obj,
          materials: clonedMats,
          baseEmissive,
        });
      });
    });
    recordLayerEntries = layerEntries;
  }

  console.info(
    `[Macropad] Preloaded ${data.model}: ${interactive.interactiveMeshes.length} interactive mesh(es), ` +
      `bounds ${(size.x * 1000).toFixed(1)} × ${(size.y * 1000).toFixed(1)} × ` +
      `${(size.z * 1000).toFixed(1)} mm`,
  );

  return {
    id: modelId,
    index,
    holder,
    root,
    baseRootY: root.position.y,
    baseRootRotX: root.rotation.x,
    baseRootRotZ: root.rotation.z,
    data,
    size,
    maxDim,
    interactiveMeshes: interactive.interactiveMeshes,
    interactiveNodes: interactive.interactiveNodes,
    explodeGroups,
    layerEntries: recordLayerEntries,
    stemEntries,
    isExploded: false,
  };
}

function parseUrlState() {
  const hash = (window.location.hash || '').toLowerCase().replace(/^#\/?/, '');
  let modelIndex = 0;
  let isExploded = false;

  if (hash.includes('explode')) {
    isExploded = true;
  }

  if (hash.includes('module-2') || hash.includes('macropad-2') || hash.startsWith('2')) {
    modelIndex = 1;
  } else if (hash.includes('module-3') || hash.includes('macropad-3') || hash.startsWith('3')) {
    modelIndex = 2;
  } else if (
    hash.includes('module-5') ||
    hash.includes('macropad-5') ||
    hash.includes('module-4') ||
    hash.startsWith('4') ||
    hash.startsWith('5')
  ) {
    modelIndex = 3;
  } else if (hash.includes('module-1') || hash.includes('macropad-1') || hash.startsWith('1')) {
    modelIndex = 0;
  }

  return { modelIndex, isExploded };
}

let isApplyingUrlHash = false;

function syncUrlHash() {
  if (isApplyingUrlHash) return;
  const record = loadedModels.get(currentModelId);
  if (!record) return;
  const modelEntry = MODELS[record.index] || MODELS[0];
  const slug = modelEntry.slug || `module-${record.index + 1}`;
  const explodePart = record.isExploded ? '-exploded' : '';
  const newHash = `#${slug}${explodePart}`;

  if (window.location.hash !== newHash) {
    history.replaceState(null, '', newHash);
  }
}

async function preloadAllModels() {
  setLoadingProgress(0.04);
  setLoading(true);

  const modelProgress = new Array(MODELS.length).fill(0);
  const updateCombinedProgress = () => {
    const sum = modelProgress.reduce((acc, val) => acc + val, 0);
    setLoadingProgress(0.04 + (sum / MODELS.length) * 0.9);
  };

  const entries = await Promise.all(
    MODELS.map(async (entry, index) => {
      const encoded = encodeURIComponent(entry.id);
      const [gltf, data] = await Promise.all([
        loader.loadAsync(`/models/${encoded}.glb`, (event) => {
          if (event.total > 0) {
            modelProgress[index] = Math.min(0.95, event.loaded / event.total);
            updateCombinedProgress();
          }
        }),
        fetch(`/models/${encoded}.json`).then((response) => {
          if (!response.ok) {
            throw new Error(`Parts data missing for ${entry.id} (${response.status})`);
          }
          return response.json();
        }),
      ]);
      const holder = new THREE.Group();
      holder.name = `${entry.id}_holder`;
      holder.visible = false;
      holder.add(gltf.scene);
      scene.add(holder);
      const record = prepareModelRecord(entry.id, index, holder, gltf.scene, data);
      loadedModels.set(entry.id, record);
      modelProgress[index] = 1;
      updateCombinedProgress();
      return record;
    }),
  );

  const { modelIndex: initialIndex, isExploded: initialExploded } = parseUrlState();
  const initialRecord = entries[initialIndex] || entries[0];
  positionLightsAndShadows(initialRecord.size, initialRecord.maxDim);
  frameModel(initialRecord.size);
  hasFramedOnce = true;

  // Pre-compile shaders and upload all 4 models' geometry/textures to WebGL
  // one by one while the canvas is still hidden behind the progress screen.
  for (const record of entries) {
    record.holder.visible = true;
    scene.updateMatrixWorld(true);
    renderer.compile(scene, camera);
    renderer.render(scene, camera);
    record.holder.visible = false;
  }

  entries.forEach((record) => {
    record.holder.visible = record.index === initialRecord.index;
    record.holder.position.set(0, 0, 0);
    record.holder.rotation.set(0, 0, 0);
  });

  activateModelRecord(initialRecord);
  if (initialExploded && initialRecord.explodeGroups) {
    setRecordExploded(initialRecord, true, false);
  }
  syncUrlHash();
  renderer.render(scene, camera);
  setLoadingProgress(1);
  setLoading(false);
}

const EXPLODE_OFFSETS_M = {
  baseCase: { x: -0.026, y: -0.044, z: -0.005 },
  pcb: { x: -0.013, y: -0.020, z: -0.003 },
  switches: { x: 0.0, y: 0.006, z: 0.0 },
  faceplate: { x: 0.013, y: 0.034, z: 0.003 },
  controls: { x: 0.026, y: 0.062, z: 0.005 },
};

const EXPLODED_CAMERA_DIR = new THREE.Vector3(0.88, 0.16, 0.44).normalize();
let preExplodeCameraState = null;

const LAYER_CALLOUT_DEFS = [
  {
    key: 'controls',
    label: 'Keycaps',
    side: 'right',
    anchorLocal: new THREE.Vector3(0.076, 0.024, -0.068),
    elbowX: 72,
    elbowY: -24,
  },
  {
    key: 'faceplate',
    label: 'Faceplate',
    side: 'left',
    anchorLocal: new THREE.Vector3(0.000, 0.0165, -0.015),
    elbowX: -74,
    elbowY: -22,
  },
  {
    key: 'switches',
    label: 'Outemu Switches',
    side: 'right',
    anchorLocal: new THREE.Vector3(0.082, 0.015, -0.070),
    elbowX: 74,
    elbowY: -22,
  },
  {
    key: 'pcb',
    label: 'Internal PCB',
    side: 'left',
    anchorLocal: new THREE.Vector3(0.002, 0.0078, -0.018),
    elbowX: -74,
    elbowY: -20,
  },
  {
    key: 'baseCase',
    label: 'Base Case',
    side: 'right',
    anchorLocal: new THREE.Vector3(0.088, 0.0085, -0.065),
    elbowX: 74,
    elbowY: -20,
  },
];

const calloutDomItems = [];

const MODEL_LAYER_LABELS = {
  'Macropad 1 Assembly': {
    controls: 'Keycaps',
    faceplate: 'Faceplate',
    switches: 'Outemu Switches',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 2 Assembly': {
    controls: 'Keycaps & Knobs',
    faceplate: 'Faceplate',
    switches: 'Switches & Encoders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 3 Assembly': {
    controls: 'Keycaps & Knobs',
    faceplate: 'Faceplate',
    switches: 'Switches & Pots',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
  'Macropad 5 Assembly': {
    controls: 'Knobs & Fader Caps',
    faceplate: 'Faceplate',
    switches: 'Encoders & Faders',
    pcb: 'Internal PCB',
    baseCase: 'Base Case',
  },
};

let currentHighlightedLayerKey = null;

const LAYER_HIGHLIGHT_THEMES = {
  controls: {
    color: 0x60a5fa,
    intensity: 0.45,
    liftY: 0.007,
  },
  faceplate: {
    color: 0xe2d9c8,
    intensity: 0.55,
    liftY: 0.006,
  },
  switches: {
    color: 0x38bdf8,
    intensity: 0.65,
    liftY: 0.005,
  },
  pcb: {
    color: 0x22c55e,
    intensity: 0.72,
    liftY: 0.005,
  },
  baseCase: {
    color: 0xe2d9c8,
    intensity: 0.55,
    liftY: -0.006,
  },
};

function highlightExplodedLayer(layerKey) {
  const record = loadedModels.get(currentModelId);
  if (!record?.explodeGroups || !record.isExploded) {
    currentHighlightedLayerKey = null;
    calloutDomItems.forEach(({ el }) => el.classList.remove('highlighted'));
    return;
  }

  if (currentHighlightedLayerKey === layerKey) return;
  currentHighlightedLayerKey = layerKey;

  calloutDomItems.forEach(({ def, el }) => {
    el.classList.toggle('highlighted', def.key === layerKey);
  });

  Object.entries(record.explodeGroups).forEach(([key, group]) => {
    const isTarget = key === layerKey;
    const baseOffset = EXPLODE_OFFSETS_M[key];
    if (!baseOffset) return;

    const theme = LAYER_HIGHLIGHT_THEMES[key];
    const targetY = isTarget && theme
      ? baseOffset.y + theme.liftY
      : baseOffset.y;

    gsap.killTweensOf(group.position);
    gsap.to(group.position, {
      y: targetY,
      duration: 0.22,
      ease: 'power2.out',
    });

    const entries = record.layerEntries?.[key] || [];
    entries.forEach(({ materials, baseEmissive }) => {
      materials.forEach((mat, idx) => {
        if (!mat || !mat.emissive) return;
        if (isTarget && theme && highlightsEnabled) {
          mat.emissive.setHex(theme.color);
          mat.emissiveIntensity = theme.intensity;
        } else {
          const base = baseEmissive[idx];
          if (base?.color) mat.emissive.copy(base.color);
          mat.emissiveIntensity = base?.intensity ?? 1;
        }
      });
    });
  });
}

function initLayerCalloutsDom() {
  if (!layerCalloutsEl || calloutDomItems.length) return;
  const total = LAYER_CALLOUT_DEFS.length;
  LAYER_CALLOUT_DEFS.forEach((def, index) => {
    const item = document.createElement('div');
    item.className = `layer-callout ${def.side}`;
    // Stagger from bottom layer (baseCase) to top layer (controls)
    const staggerMs = (total - 1 - index) * 65;
    item.style.setProperty('--stagger', `${staggerMs}ms`);

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'callout-leader');
    const path = document.createElementNS(svgNS, 'path');
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '0');
    circle.setAttribute('cy', '0');
    circle.setAttribute('r', '2.2');
    svg.append(path, circle);

    const shelf = document.createElement('div');
    shelf.className = 'callout-shelf';
    const textSpan = document.createElement('span');
    textSpan.className = 'callout-text';
    textSpan.textContent = def.label;
    shelf.appendChild(textSpan);

    shelf.addEventListener('pointerenter', () => {
      highlightExplodedLayer(def.key);
    });
    shelf.addEventListener('pointerleave', () => {
      if (currentHighlightedLayerKey === def.key) {
        highlightExplodedLayer(null);
      }
    });
    shelf.addEventListener('click', (event) => {
      event.stopPropagation();
      triggerHaptic(6);
      if (currentHighlightedLayerKey === def.key) {
        highlightExplodedLayer(null);
      } else {
        highlightExplodedLayer(def.key);
      }
    });

    item.append(svg, shelf);
    layerCalloutsEl.appendChild(item);
    calloutDomItems.push({ def, el: item, path, shelf: textSpan });
  });
}

function updateLayerCalloutsPositions() {
  if (!layerCalloutsEl) return;
  const record = loadedModels.get(currentModelId);
  if (!record?.explodeGroups || !record.isExploded) return;

  initLayerCalloutsDom();
  const labels = MODEL_LAYER_LABELS[record.id] || {};
  const rect = renderer.domElement.getBoundingClientRect();
  const isMobile = window.innerWidth <= 720;
  const mobileScale = isMobile ? 0.65 : 1.0;
  const worldPt = new THREE.Vector3();

  calloutDomItems.forEach(({ def, el, path, shelf }) => {
    const group = record.explodeGroups[def.key];
    if (!group) return;
    const text = labels[def.key] || def.label;
    if (shelf.textContent !== text) shelf.textContent = text;

    worldPt.copy(def.anchorLocal).applyMatrix4(group.matrixWorld);
    worldPt.project(camera);

    const sx = rect.left + (worldPt.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (-worldPt.y * 0.5 + 0.5) * rect.height;

    const ex = Math.round(def.elbowX * mobileScale);
    const ey = Math.round(def.elbowY * mobileScale);
    const shelfOffsetX = Math.abs(ex);

    el.style.setProperty('--shelf-offset-x', `${shelfOffsetX}px`);
    el.style.setProperty('--shelf-offset-y', `${ey}px`);

    path.setAttribute('d', `M 0 0 L ${ex} ${ey}`);
    el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
  });
}

function updateExplodeButtonUI(record) {
  if (!explodeToggleBtn) return;
  const supported = Boolean(record?.explodeGroups);
  explodeToggleBtn.classList.toggle('hidden', !supported);
  const active = Boolean(supported && record.isExploded);
  explodeToggleBtn.classList.toggle('active', active);
  explodeToggleBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  if (layerCalloutsEl) {
    if (active) {
      initLayerCalloutsDom();
      updateLayerCalloutsPositions();
    }
    layerCalloutsEl.classList.toggle('visible', active);
  }
}

function setRecordExploded(record, exploded, animate = true) {
  if (!record?.explodeGroups) return;
  const nextExploded = Boolean(exploded);
  if (!nextExploded) {
    highlightExplodedLayer(null);
  }
  const changed = record.isExploded !== nextExploded;
  record.isExploded = nextExploded;
  if (record.id === currentModelId) {
    updateExplodeButtonUI(record);
  }

  Object.entries(EXPLODE_OFFSETS_M).forEach(([key, offset]) => {
    const group = record.explodeGroups[key];
    if (!group) return;
    const targetX = record.isExploded ? offset.x : 0;
    const targetY = record.isExploded ? offset.y : 0;
    const targetZ = record.isExploded ? offset.z : 0;
    gsap.killTweensOf(group.position);
    if (animate) {
      gsap.to(group.position, {
        x: targetX,
        y: targetY,
        z: targetZ,
        duration: 0.76,
        ease: 'power3.inOut',
      });
    } else {
      group.position.set(targetX, targetY, targetZ);
    }
  });

  // Keep switch stems seated inside the switch housings when exploding keycaps
  const stemDelta = {
    x: EXPLODE_OFFSETS_M.switches.x - EXPLODE_OFFSETS_M.controls.x,
    y: EXPLODE_OFFSETS_M.switches.y - EXPLODE_OFFSETS_M.controls.y,
    z: EXPLODE_OFFSETS_M.switches.z - EXPLODE_OFFSETS_M.controls.z,
  };
  (record.stemEntries || []).forEach(({ mesh, basePos, scale }) => {
    const targetX = record.isExploded
      ? basePos.x + stemDelta.x / (scale.x || 1)
      : basePos.x;
    const targetY = record.isExploded
      ? basePos.y + stemDelta.y / (scale.y || 1)
      : basePos.y;
    const targetZ = record.isExploded
      ? basePos.z + stemDelta.z / (scale.z || 1)
      : basePos.z;
    gsap.killTweensOf(mesh.position);
    if (animate) {
      gsap.to(mesh.position, {
        x: targetX,
        y: targetY,
        z: targetZ,
        duration: 0.76,
        ease: 'power3.inOut',
      });
    } else {
      mesh.position.set(targetX, targetY, targetZ);
    }
  });

  if (changed && record.id === currentModelId) {
    syncUrlHash();

    if (record.isExploded) {
      if (!preExplodeCameraState) {
        preExplodeCameraState = {
          position: camera.position.clone(),
          target: controls.target.clone(),
          preset: currentCameraPreset,
        };
      }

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

      updateCameraPresetUI('');

      gsap.killTweensOf(camera.position);
      gsap.killTweensOf(controls.target);
      if (animate) {
        gsap.to(camera.position, {
          x: targetCamPos.x,
          y: targetCamPos.y,
          z: targetCamPos.z,
          duration: 0.76,
          ease: 'power3.inOut',
          onUpdate: () => controls.update(),
        });
        gsap.to(controls.target, {
          x: targetControlsTarget.x,
          y: targetControlsTarget.y,
          z: targetControlsTarget.z,
          duration: 0.76,
          ease: 'power3.inOut',
        });
      } else {
        camera.position.copy(targetCamPos);
        controls.target.copy(targetControlsTarget);
        controls.update();
      }
    } else {
      const returnPos =
        preExplodeCameraState?.position ||
        computeCameraPresetState('hero', record.size, false).position;
      const returnTarget =
        preExplodeCameraState?.target ||
        computeCameraPresetState('hero', record.size, false).target;
      const returnPreset = preExplodeCameraState?.preset || 'hero';

      gsap.killTweensOf(camera.position);
      gsap.killTweensOf(controls.target);
      if (animate) {
        gsap.to(camera.position, {
          x: returnPos.x,
          y: returnPos.y,
          z: returnPos.z,
          duration: 0.76,
          ease: 'power3.inOut',
          onUpdate: () => controls.update(),
        });
        gsap.to(controls.target, {
          x: returnTarget.x,
          y: returnTarget.y,
          z: returnTarget.z,
          duration: 0.76,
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
      preExplodeCameraState = null;
    }

    const baseShadowW = record.size.x * 1.85;
    const targetShadowW = record.isExploded ? baseShadowW * 1.4 : baseShadowW;
    gsap.killTweensOf(contactShadow.scale);
    if (animate) {
      gsap.to(contactShadow.scale, {
        x: targetShadowW,
        duration: 0.76,
        ease: 'power3.inOut',
      });
    } else {
      contactShadow.scale.x = targetShadowW;
    }
  }
}

function activateModelRecord(record, direction = 0, duration = 0) {
  hoveredMesh = null;
  hideTooltip();
  renderer.domElement.style.cursor = '';

  currentModel = record.holder;
  currentModelId = record.id;
  currentModelIndex = record.index;
  modelData = record.data;
  interactiveMeshes = record.interactiveMeshes;
  interactiveNodes = record.interactiveNodes;
  if (modelSelector) modelSelector.value = record.id;

  moduleDotBtns.forEach((btn, idx) => {
    const isActive = idx === record.index;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  updateExplodeButtonUI(record);
  positionLightsAndShadows(record.size, record.maxDim);
  updateDebugPanel();
  setupDebugHelpers(record.maxDim);
  syncUrlHash();
  updateInfoPaneContent(record.index, direction, duration);
}

function computeArcMetrics(maxDim) {
  const camDist = Math.max(camera.position.distanceTo(controls.target), maxDim * 2);
  const halfH = camDist * Math.tan((camera.fov * DEG2RAD) / 2);
  const halfW = halfH * camera.aspect;

  const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  rightVec.y = 0;
  if (rightVec.lengthSq() < 1e-6) rightVec.set(1, 0, 0);
  else rightVec.normalize();

  const forwardVec = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  forwardVec.y = 0;
  if (forwardVec.lengthSq() < 1e-6) forwardVec.set(0, 0, -1);
  else forwardVec.normalize();

  return {
    rightVec,
    forwardVec,
    // Guarantee the model travels well past the left/right edges of the viewport
    spanX: halfW * 2.45 + maxDim * 1.9,
    arcY: halfH * 0.55 + maxDim * 0.45,
    arcZ: maxDim * 1.15,
  };
}

function applyArcTransform(holder, u, metrics) {
  const curve = u * u;
  const offsetRight = u * metrics.spanX;
  const offsetY = -curve * metrics.arcY;
  const offsetDepth = -curve * metrics.arcZ;

  holder.position.set(0, offsetY, 0);
  holder.position.addScaledVector(metrics.rightVec, offsetRight);
  holder.position.addScaledVector(metrics.forwardVec, offsetDepth);
  holder.rotation.set(0, u * 0.52, -u * 0.2);
}

function snapRecordToAssembled(record) {
  if (!record?.explodeGroups) return;
  record.isExploded = false;
  Object.values(record.explodeGroups).forEach((group) => {
    gsap.killTweensOf(group.position);
    group.position.set(0, 0, 0);
  });
  (record.stemEntries || []).forEach(({ mesh, basePos }) => {
    gsap.killTweensOf(mesh.position);
    mesh.position.copy(basePos);
  });
}

async function loadModel(modelId, direction = 0) {
  const nextRecord = loadedModels.get(modelId);
  if (!nextRecord) {
    throw new Error(`Unknown or unloaded model: ${modelId}`);
  }
  if (nextRecord.id === currentModelId && !activeTransitionTween) {
    return;
  }

  if (activeTransitionTween) {
    activeTransitionTween.kill();
    activeTransitionTween = null;
  }

  cancelAllGestures();

  const previousRecord = loadedModels.get(currentModelId);
  const wasExploded = Boolean(previousRecord?.isExploded);

  if (wasExploded) {
    // 1. Immediately hide callout HUD to prevent frozen floating labels
    if (layerCalloutsEl) layerCalloutsEl.classList.remove('visible');
    highlightExplodedLayer(null);

    // 2. Smoothly collapse previous record in place before sliding
    const returnPos =
      preExplodeCameraState?.position ||
      computeCameraPresetState('hero', previousRecord.size, false).position;
    const returnTarget =
      preExplodeCameraState?.target ||
      computeCameraPresetState('hero', previousRecord.size, false).target;
    const returnPreset = preExplodeCameraState?.preset || 'hero';
    preExplodeCameraState = null;

    previousRecord.isExploded = false;
    updateExplodeButtonUI(previousRecord);

    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(controls.target);
    gsap.to(camera.position, {
      x: returnPos.x,
      y: returnPos.y,
      z: returnPos.z,
      duration: 0.28,
      ease: 'power2.inOut',
      onUpdate: () => controls.update(),
    });
    gsap.to(controls.target, {
      x: returnTarget.x,
      y: returnTarget.y,
      z: returnTarget.z,
      duration: 0.28,
      ease: 'power2.inOut',
      onComplete: () => {
        updateCameraPresetUI(returnPreset);
      },
    });

    const baseShadowW = previousRecord.size.x * 1.85;
    gsap.killTweensOf(contactShadow.scale);
    gsap.to(contactShadow.scale, {
      x: baseShadowW,
      duration: 0.28,
      ease: 'power2.inOut',
    });

    Object.values(previousRecord.explodeGroups || {}).forEach((group) => {
      gsap.killTweensOf(group.position);
      gsap.to(group.position, {
        x: 0,
        y: 0,
        z: 0,
        duration: 0.28,
        ease: 'power2.inOut',
      });
    });

    (previousRecord.stemEntries || []).forEach(({ mesh, basePos }) => {
      gsap.killTweensOf(mesh.position);
      gsap.to(mesh.position, {
        x: basePos.x,
        y: basePos.y,
        z: basePos.z,
        duration: 0.28,
        ease: 'power2.inOut',
      });
    });

    // Wait for the collapse animation to finish so the macropad is solidly assembled
    await new Promise((resolve) => setTimeout(resolve, 280));

    // Ensure layers are cleanly at zero
    snapRecordToAssembled(previousRecord);
  }

  const previousHolder = currentModel;
  const incomingHolder = nextRecord.holder;

  // Hide any other preloaded models that might have been mid-transition
  loadedModels.forEach((record) => {
    if (record.holder !== previousHolder && record.holder !== incomingHolder) {
      record.holder.visible = false;
      record.holder.position.set(0, 0, 0);
      record.holder.rotation.set(0, 0, 0);
      snapRecordToAssembled(record);
    }
  });

  const autoDir =
    direction !== 0 ? direction : nextRecord.index >= currentModelIndex ? 1 : -1;
  const isTransitioning = previousHolder && previousHolder !== incomingHolder && autoDir !== 0;
  const transitionDuration = wasExploded ? 0.62 : 0.78;

  activateModelRecord(
    nextRecord,
    isTransitioning ? autoDir : 0,
    isTransitioning ? transitionDuration : 0,
  );
  incomingHolder.visible = true;

  if (isTransitioning) {
    previousHolder.visible = true;
    previousHolder.position.set(0, 0, 0);
    previousHolder.rotation.set(0, 0, 0);

    const dirSign = autoDir > 0 ? 1 : -1;
    const metrics = computeArcMetrics(nextRecord.maxDim);
    const transitionState = { progress: 0 };

    applyArcTransform(incomingHolder, dirSign, metrics);

    activeTransitionTween = gsap.to(transitionState, {
      progress: 1,
      duration: transitionDuration,
      ease: 'power2.inOut',
      onUpdate: () => {
        const p = transitionState.progress;
        const uOut = -dirSign * p;
        const uIn = dirSign * (1 - p);
        applyArcTransform(previousHolder, uOut, metrics);
        applyArcTransform(incomingHolder, uIn, metrics);
      },
      onComplete: () => {
        incomingHolder.position.set(0, 0, 0);
        incomingHolder.rotation.set(0, 0, 0);
        incomingHolder.updateMatrixWorld(true);

        previousHolder.visible = false;
        previousHolder.position.set(0, 0, 0);
        previousHolder.rotation.set(0, 0, 0);
        snapRecordToAssembled(previousRecord);
        activeTransitionTween = null;
      },
    });
  } else {
    if (previousHolder && previousHolder !== incomingHolder) {
      previousHolder.visible = false;
      snapRecordToAssembled(previousRecord);
    }
    incomingHolder.position.set(0, 0, 0);
    incomingHolder.rotation.set(0, 0, 0);
  }
}

// ---------------------------------------------------------------------------
// Hover / highlight / tooltip
// ---------------------------------------------------------------------------

function accentColorForDefinition(definition) {
  if (definition?.switchVariant === 'blue' || definition?.switchFeel === 'clicky') {
    return 0x38bdf8; // Outemu Blue (Clicky)
  }
  if (definition?.switchVariant === 'purple' || definition?.switchFeel === 'tactile') {
    return 0xa855f7; // Outemu Purple (Tactile)
  }
  return 0x4ade80;
}

function setNodeHighlight(node, intensity = 0) {
  const state = node ? partStates.get(node) : null;
  if (!state) return;
  const hex = accentColorForDefinition(state.definition);
  state.meshes.forEach((meshObj) => {
    const meta = meshMeta.get(meshObj);
    if (!meta) return;
    meta.materials.forEach((material, index) => {
      if (!material.emissive) return;
      if (highlightsEnabled && intensity > 0) {
        material.emissive.setHex(hex);
        material.emissiveIntensity = intensity;
      } else {
        const base = meta.baseEmissive[index];
        if (base?.color) material.emissive.copy(base.color);
        material.emissiveIntensity = base?.intensity ?? 1;
      }
    });
  });
}

function setHovered(mesh, allowPointerCursor = true) {
  if (hoveredMesh === mesh) return;

  if (hoveredMesh) {
    const previous = meshMeta.get(hoveredMesh);
    if (previous) {
      const prevState = partStates.get(previous.node);
      setNodeHighlight(previous.node, prevState?.isPressed ? 0.36 : 0);
    }
  }

  hoveredMesh = mesh;

  if (mesh) {
    const meta = meshMeta.get(mesh);
    if (meta) {
      const state = partStates.get(meta.node);
      setNodeHighlight(meta.node, state?.isPressed ? 0.42 : 0.24);
      if (allowPointerCursor) {
        renderer.domElement.style.cursor = 'pointer';
      }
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
  const switchInfo = definition.switchLabel
    ? `<div class="name">${definition.switchLabel}</div>`
    : `<div class="name">${definition.originalName || ''}</div>`;
  tooltip.innerHTML =
    `<div class="type">${definition.switchFeel ? `${definition.type} · ${definition.switchFeel}` : definition.type}</div>` +
    `<div>${definition.name}</div>` +
    switchInfo;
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
// Mechanical Switch Acoustic Synthesizer (Outemu Blue Clicky vs Purple Tactile)
// ---------------------------------------------------------------------------

let audioCtx = null;
let switchNoiseBuffer = null;

function ensureAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  if (!switchNoiseBuffer && audioCtx) {
    const sampleRate = audioCtx.sampleRate;
    const length = Math.floor(sampleRate * 0.15);
    switchNoiseBuffer = audioCtx.createBuffer(1, length, sampleRate);
    const data = switchNoiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  return audioCtx;
}

function triggerFilteredNoise(ctx, startTime, duration, freq, q, peakGain) {
  if (!switchNoiseBuffer) return;
  const src = ctx.createBufferSource();
  src.buffer = switchNoiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, startTime);
  filter.Q.setValueAtTime(q, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.0008);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  src.start(startTime);
  src.stop(startTime + duration + 0.002);
}

function triggerToneDrop(ctx, startTime, duration, type, startFreq, endFreq, peakGain) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, startTime);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.002);
}

function playSwitchSound(definition, phase) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const keyMatch = definition?.name?.match(/(\d+)$/);
  const keyIdx = keyMatch ? Number.parseInt(keyMatch[1], 10) : 1;
  // Subtle natural per-key + per-press pitch variation
  const pitchFactor =
    (1 + ((keyIdx % 4) - 1.5) * 0.018) * (0.98 + Math.random() * 0.04);

  const isClicky =
    definition?.switchVariant === 'blue' || definition?.switchFeel === 'clicky';

  if (isClicky) {
    // Outemu Blue (Clicky): sharp high-frequency click-jacket snap + bottom-out
    if (phase === 'down') {
      const clickTime = now + 0.018;
      triggerFilteredNoise(ctx, clickTime, 0.0055, 3600 * pitchFactor, 5.5, 0.48);
      triggerFilteredNoise(ctx, clickTime, 0.0038, 5600 * pitchFactor, 7.0, 0.35);
      triggerToneDrop(
        ctx,
        clickTime,
        0.007,
        'triangle',
        3100 * pitchFactor,
        1420 * pitchFactor,
        0.24,
      );

      const bottomTime = now + 0.042;
      triggerToneDrop(
        ctx,
        bottomTime,
        0.026,
        'sine',
        195 * pitchFactor,
        82 * pitchFactor,
        0.26,
      );
      triggerFilteredNoise(ctx, bottomTime, 0.011, 1150 * pitchFactor, 2.2, 0.22);
    } else {
      // Upstroke reset click + top-out
      const resetClickTime = now + 0.01;
      triggerFilteredNoise(ctx, resetClickTime, 0.004, 4100 * pitchFactor, 6.0, 0.25);
      triggerToneDrop(
        ctx,
        resetClickTime,
        0.005,
        'sine',
        2700 * pitchFactor,
        1550 * pitchFactor,
        0.13,
      );

      const topOutTime = now + 0.032;
      triggerToneDrop(
        ctx,
        topOutTime,
        0.018,
        'sine',
        235 * pitchFactor,
        105 * pitchFactor,
        0.16,
      );
      triggerFilteredNoise(ctx, topOutTime, 0.008, 1280 * pitchFactor, 2.5, 0.14);
    }
  } else {
    // Outemu Purple (Tactile): early rounded tactile leaf bump + deep muted thock (no click jacket)
    if (phase === 'down') {
      const bumpTime = now + 0.006;
      triggerToneDrop(
        ctx,
        bumpTime,
        0.012,
        'sine',
        520 * pitchFactor,
        240 * pitchFactor,
        0.14,
      );
      triggerFilteredNoise(ctx, bumpTime, 0.008, 780 * pitchFactor, 2.0, 0.12);

      const bottomTime = now + 0.036;
      triggerToneDrop(
        ctx,
        bottomTime,
        0.034,
        'sine',
        148 * pitchFactor,
        60 * pitchFactor,
        0.34,
      );
      triggerToneDrop(
        ctx,
        bottomTime,
        0.019,
        'triangle',
        280 * pitchFactor,
        110 * pitchFactor,
        0.16,
      );
      triggerFilteredNoise(ctx, bottomTime, 0.013, 640 * pitchFactor, 1.8, 0.2);
    } else {
      const topOutTime = now + 0.018;
      triggerToneDrop(
        ctx,
        topOutTime,
        0.022,
        'sine',
        175 * pitchFactor,
        82 * pitchFactor,
        0.18,
      );
      triggerFilteredNoise(ctx, topOutTime, 0.009, 720 * pitchFactor, 2.0, 0.12);
    }
  }
}

let lastDetentSoundTime = 0;

function triggerHaptic(durationMs = 6) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(durationMs);
    } catch {
      // Ignore on unsupported browsers / policies
    }
  }
}

function playEncoderDetentSound(definition, stepDir = 1) {
  const perfNow = performance.now();
  if (perfNow - lastDetentSoundTime < 16) return;
  lastDetentSoundTime = perfNow;

  triggerHaptic(5);

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const encMatch = definition?.name?.match(/(\d+)$/);
  const encIdx = encMatch ? Number.parseInt(encMatch[1], 10) : 1;
  const dirFactor = stepDir >= 0 ? 1.015 : 0.985;
  const pitchFactor =
    (1 + ((encIdx % 4) - 1.5) * 0.022) *
    dirFactor *
    (0.985 + Math.random() * 0.03);

  // Crisp EC11 mechanical rotary detent click + damped resin knob body tick
  const tickTime = now + 0.001;
  triggerFilteredNoise(ctx, tickTime, 0.0045, 2450 * pitchFactor, 4.5, 0.26);
  triggerToneDrop(
    ctx,
    tickTime,
    0.0085,
    'triangle',
    820 * pitchFactor,
    220 * pitchFactor,
    0.19,
  );
  triggerToneDrop(
    ctx,
    tickTime + 0.0015,
    0.012,
    'sine',
    195 * pitchFactor,
    92 * pitchFactor,
    0.15,
  );
}

let lastEndStopSoundTime = 0;

function playEndStopSound() {
  const perfNow = performance.now();
  if (perfNow - lastEndStopSoundTime < 90) return;
  lastEndStopSoundTime = perfNow;

  triggerHaptic(7);

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.001;
  triggerToneDrop(ctx, now, 0.018, 'sine', 180, 66, 0.24);
  triggerFilteredNoise(ctx, now, 0.007, 640, 2.0, 0.14);
}

let lastFaderGrainTime = 0;

function playFaderSlideGrain(speedNorm) {
  const perfNow = performance.now();
  if (perfNow - lastFaderGrainTime < 22) return;
  lastFaderGrainTime = perfNow;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const clamped = THREE.MathUtils.clamp(speedNorm, 0.1, 1.0);
  const now = ctx.currentTime + 0.001;
  const freq = 980 + clamped * 540;
  const gain = 0.018 + clamped * 0.055;
  triggerFilteredNoise(ctx, now, 0.024, freq, 2.8, gain);
}

// ---------------------------------------------------------------------------
// Interaction
// ---------------------------------------------------------------------------

function executeKeyReturn(node, state) {
  const { axis } = axisFromMotion(state.definition.motion);
  const isClicky =
    state.definition?.switchVariant === 'blue' ||
    state.definition?.switchFeel === 'clicky';

  if (state.activeTimeline) {
    state.activeTimeline.kill();
    state.activeTimeline = null;
  }
  gsap.killTweensOf(node.position);

  triggerHaptic(4);
  playSwitchSound(state.definition, 'up');

  const hoveredNode = hoveredMesh ? meshMeta.get(hoveredMesh)?.node : null;
  setNodeHighlight(node, hoveredNode === node ? 0.24 : 0);

  gsap.to(node.position, {
    [axis]: state.basePosition[axis],
    duration: isClicky ? 0.11 : 0.14,
    ease: isClicky ? 'back.out(2.6)' : 'power3.out',
  });
}

function pressKey(node, state) {
  const { axis, sign } = axisFromMotion(state.definition.motion);
  const travel = mmToMeters(state.definition.motion?.travel_mm, 3.5);
  const isClicky =
    state.definition?.switchVariant === 'blue' ||
    state.definition?.switchFeel === 'clicky';

  if (state.activeTimeline) {
    state.activeTimeline.kill();
    state.activeTimeline = null;
  }
  gsap.killTweensOf(node.position);

  state.isPressed = true;
  state.pressComplete = false;
  state.releaseQueued = false;

  setNodeHighlight(node, 0.42);
  triggerHaptic(isClicky ? 8 : 6);
  playSwitchSound(state.definition, 'down');

  const tl = gsap.timeline({
    onComplete: () => {
      state.pressComplete = true;
      state.activeTimeline = null;
      if (state.releaseQueued || !state.isPressed) {
        state.releaseQueued = false;
        executeKeyReturn(node, state);
      }
    },
  });

  if (isClicky) {
    // Outemu Blue (Clicky): build up to actuation barrier (1.7mm), then snap sharply to 3.5mm
    tl.to(node.position, {
      [axis]: state.basePosition[axis] + sign * (travel * 0.48),
      duration: 0.024,
      ease: 'power1.in',
    }).to(node.position, {
      [axis]: state.basePosition[axis] + sign * travel,
      duration: 0.022,
      ease: 'power4.out',
    });
  } else {
    // Outemu Purple (Tactile): immediate rounded tactile bump at top, then smooth bottom-out
    tl.to(node.position, {
      [axis]: state.basePosition[axis] + sign * (travel * 0.36),
      duration: 0.018,
      ease: 'sine.inOut',
    }).to(node.position, {
      [axis]: state.basePosition[axis] + sign * travel,
      duration: 0.038,
      ease: 'power2.out',
    });
  }

  state.activeTimeline = tl;
}

function releaseKey(node, state) {
  state.isPressed = false;
  if (state.pressComplete) {
    executeKeyReturn(node, state);
  } else {
    // Quick click/tap: let the key complete its full 3.5mm stroke before returning
    state.releaseQueued = true;
  }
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
    ensureAudioContext();
    const center = projectNodeToScreen(meta.node);
    const angle = Math.atan2(event.clientY - center.y, event.clientX - center.x);
    gestures.set(event.pointerId, {
      ...common,
      kind: 'knob',
      center,
      lastAngle: angle,
      offset: 0,
      lastDetentIndex: 0,
      atLimit: 0,
    });
    return;
  }

  if (type === 'fader') {
    ensureAudioContext();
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
      lastOffset: 0,
      atLimit: 0,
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
      const halfRange = range / 2;
      const hitLimit =
        offset <= -halfRange ? -1 : offset >= halfRange ? 1 : 0;
      if (hitLimit !== 0 && hitLimit !== gesture.atLimit) {
        playEndStopSound();
      }
      gesture.atLimit = hitLimit;
      offset = THREE.MathUtils.clamp(offset, -halfRange, halfRange);
      gesture.offset = offset;
    }

    if (gesture.type === 'encoder') {
      const detentStep = 12 * DEG2RAD;
      const detentIndex = Math.round(offset / detentStep);
      if (detentIndex !== gesture.lastDetentIndex) {
        const stepDir = detentIndex > gesture.lastDetentIndex ? 1 : -1;
        gesture.lastDetentIndex = detentIndex;
        playEncoderDetentSound(state.definition, stepDir);
      }
    }

    node.rotation.y = state.baseRotationY + offset;
    return;
  }

  if (gesture.kind === 'fader') {
    const { axis, sign } = axisFromMotion(state.definition.motion);
    const along =
      (event.clientX - gesture.startX) * gesture.dir.x +
      (event.clientY - gesture.startY) * gesture.dir.y;
    const rawOffset = along * gesture.worldPerPixel;
    const hitLimit =
      rawOffset <= -gesture.maxOffset
        ? -1
        : rawOffset >= gesture.maxOffset
          ? 1
          : 0;
    if (hitLimit !== 0 && hitLimit !== gesture.atLimit) {
      playEndStopSound();
    }
    gesture.atLimit = hitLimit;

    const offset = THREE.MathUtils.clamp(
      rawOffset,
      -gesture.maxOffset,
      gesture.maxOffset,
    );
    const stepDelta = Math.abs(offset - (gesture.lastOffset || 0));
    gesture.lastOffset = offset;
    if (stepDelta > 0.00018) {
      playFaderSlideGrain(stepDelta / 0.004);
    }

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
    if (event.pointerType === 'mouse') {
      const hit = pickAt(event.clientX, event.clientY);
      setHovered(hit ? hit.mesh : null, true);
      if (hit) showTooltip(hit.mesh, event);
      else hideTooltip();
    } else {
      setHovered(null, false);
      hideTooltip();
    }
  }
}

function cancelAllGestures() {
  gestures.forEach((gesture) => {
    if (gesture.kind === 'key') releaseKey(gesture.node, gesture.state);
  });
  gestures.clear();
  bgTouchStart = null;
  controls.enabled = true;
  setHovered(null, false);
  hideTooltip();
}

let lastBgTapTime = 0;
let lastBgTapX = 0;
let lastBgTapY = 0;
let bgTouchStart = null;

function onPointerDown(event) {
  if (event.target !== renderer.domElement) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;

  const hit = pickAt(event.clientX, event.clientY);
  if (!hit) {
    highlightExplodedLayer(null);
    bgTouchStart = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };

    const now = performance.now();
    const dx = event.clientX - lastBgTapX;
    const dy = event.clientY - lastBgTapY;
    if (now - lastBgTapTime < 320 && dx * dx + dy * dy < 576) {
      lastBgTapTime = 0;
      bgTouchStart = null;
      resetCameraView(true);
    } else {
      lastBgTapTime = now;
      lastBgTapX = event.clientX;
      lastBgTapY = event.clientY;
    }
    return;
  }

  bgTouchStart = null;
  lastBgTapTime = 0;

  event.preventDefault();
  event.stopPropagation();

  controls.enabled = false;
  try {
    renderer.domElement.setPointerCapture(event.pointerId);
  } catch {
    // Ignore browsers that do not allow capture here.
  }

  hideTooltip();
  if (event.pointerType === 'mouse') {
    setHovered(hit.mesh, true);
  }
  startGesture(hit.mesh, hit.meta, event);
}

function onPointerMove(event) {
  if (gestures.has(event.pointerId)) {
    updateGesture(event);
    return;
  }

  if (event.pointerType === 'mouse' && event.target === renderer.domElement) {
    updateHover(event);
  }
}

function onPointerUp(event) {
  if (bgTouchStart && bgTouchStart.pointerId === event.pointerId) {
    const dx = event.clientX - bgTouchStart.x;
    const dy = event.clientY - bgTouchStart.y;
    const dt = performance.now() - bgTouchStart.time;
    bgTouchStart = null;

    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    // Fast horizontal flick/swipe on empty background
    if (dt < 420 && absX > 44 && absX > absY * 1.5) {
      const dir = dx > 0 ? -1 : 1;
      triggerHaptic(6);
      stepModel(dir);
    }
  }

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
    badge.textContent = definition.switchFeel
      ? `${definition.type} · ${definition.switchFeel}`
      : definition.type;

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

function stepModel(direction) {
  const nextIndex = (currentModelIndex + direction + MODELS.length) % MODELS.length;
  loadModel(MODELS[nextIndex].id, direction).catch((error) => showError(error));
}

if (prevModelBtn) {
  prevModelBtn.addEventListener('click', () => stepModel(-1));
}
if (explodeToggleBtn) {
  explodeToggleBtn.addEventListener('click', () => {
    const record = loadedModels.get(currentModelId);
    if (!record?.explodeGroups) return;
    setRecordExploded(record, !record.isExploded, true);
  });
}
if (nextModelBtn) {
  nextModelBtn.addEventListener('click', () => stepModel(1));
}
moduleDotBtns.forEach((btn, idx) => {
  btn.addEventListener('click', () => {
    const model = MODELS[idx];
    if (!model || idx === currentModelIndex) return;
    const dir = idx > currentModelIndex ? 1 : -1;
    loadModel(model.id, dir).catch((error) => showError(error));
  });
});

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    triggerHaptic(6);
    applyStudioTheme(!isDarkMode, true);
  });
}

if (highlightToggleBtn) {
  highlightToggleBtn.addEventListener('click', () => {
    triggerHaptic(6);
    setHighlightsEnabled(!highlightsEnabled);
  });
}

if (infoToggleBtn) {
  infoToggleBtn.addEventListener('click', () => {
    triggerHaptic(6);
    setInfoPaneOpen(!infoPaneOpen);
  });
}

if (infoCloseBtn) {
  infoCloseBtn.addEventListener('click', () => {
    triggerHaptic(5);
    setInfoPaneOpen(false);
  });
}

infoTabBtns.forEach((btn, idx) => {
  btn.addEventListener('click', () => {
    triggerHaptic(5);
    const model = MODELS[idx];
    if (!model || idx === currentModelIndex) return;
    const dir = idx > currentModelIndex ? 1 : -1;
    loadModel(model.id, dir).catch((error) => showError(error));
  });
});

cameraPresetBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    triggerHaptic(5);
    setCameraPreset(btn.dataset.view, true);
  });
});

controls.addEventListener('start', () => {
  if (currentCameraPreset !== 'custom') {
    updateCameraPresetUI('custom');
  }
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') {
    stepModel(1);
  } else if (event.key === 'ArrowLeft') {
    stepModel(-1);
  } else if (event.key === 'r' || event.key === 'R') {
    resetCameraView(true);
  } else if (event.key === 'd' || event.key === 'D') {
    triggerHaptic(6);
    applyStudioTheme(!isDarkMode, true);
  } else if (event.key === 'h' || event.key === 'H') {
    triggerHaptic(6);
    setHighlightsEnabled(!highlightsEnabled);
  } else if (event.key === 'i' || event.key === 'I') {
    triggerHaptic(6);
    setInfoPaneOpen(!infoPaneOpen);
  } else if (event.key === 'Escape' && infoPaneOpen) {
    triggerHaptic(5);
    setInfoPaneOpen(false);
  } else if (event.key === 'v' || event.key === 'V') {
    const views = ['hero', 'top', 'side'];
    const curIdx = views.indexOf(currentCameraPreset);
    const nextView = views[(curIdx + 1) % views.length];
    setCameraPreset(nextView, true);
  }
});

window.addEventListener('hashchange', () => {
  const { modelIndex, isExploded } = parseUrlState();
  const targetModel = MODELS[modelIndex];
  if (!targetModel) return;

  isApplyingUrlHash = true;
  const curIdx = currentModelIndex;
  const dir = modelIndex >= curIdx ? 1 : -1;

  const afterLoad = () => {
    const record = loadedModels.get(targetModel.id);
    if (record && Boolean(record.isExploded) !== isExploded) {
      setRecordExploded(record, isExploded, true);
    }
    isApplyingUrlHash = false;
  };

  if (targetModel.id !== currentModelId) {
    loadModel(targetModel.id, dir).then(afterLoad).catch(() => {
      isApplyingUrlHash = false;
    });
  } else {
    afterLoad();
  }
});

MODELS.forEach((model) => {
  const option = document.createElement('option');
  option.value = model.id;
  option.textContent = `${model.name} — ${model.detail}`;
  modelSelector.appendChild(option);
});
modelSelector.value = MODELS[0].id;

modelSelector.addEventListener('change', () => {
  const idx = MODELS.findIndex((entry) => entry.id === modelSelector.value);
  const dir = idx >= currentModelIndex ? 1 : -1;
  loadModel(modelSelector.value, dir).catch((error) => showError(error));
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (infoPaneOpen) {
    updateCameraViewOffset();
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let hoverFactor = 1;

function animate(timeMs) {
  const t = (timeMs || performance.now()) * 0.001;
  const record = loadedModels.get(currentModelId);
  if (record) {
    // Pause floating motion while dragging a control so pointer tracking stays exact
    const targetHover = gestures.size ? 0 : 1;
    hoverFactor += (targetHover - hoverFactor) * 0.08;
    const wave = Math.sin(t * 1.45);
    const sway = Math.cos(t * 1.05);
    record.root.position.y = record.baseRootY + wave * 0.0016 * hoverFactor;
    record.root.rotation.z = record.baseRootRotZ + sway * 0.0045 * hoverFactor;
    if (contactShadow.material) {
      contactShadow.material.opacity = 0.94 - wave * 0.06 * hoverFactor;
    }
  }

  controls.update();
  renderer.render(scene, camera);
  updateLayerCalloutsPositions();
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
    await preloadAllModels();
  } catch (error) {
    setLoading(false);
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
