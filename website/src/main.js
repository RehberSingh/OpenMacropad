import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { gsap } from 'gsap';

const DEG2RAD = Math.PI / 180;

let MODELS = [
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
const colorTriggerBtns = Array.from(document.querySelectorAll('.color-trigger'));
const colorArcEls = Array.from(document.querySelectorAll('.color-arc'));
const colorToggleBtn = document.getElementById('color-toggle');
const colorDropdownEl = document.getElementById('color-dropdown');
const leftNavEl = document.getElementById('left-nav');
const rightNavEl = document.getElementById('right-nav');
let moduleDotBtns = [];
const cameraPresetBtns = Array.from(document.querySelectorAll('.preset-btn'));
const themeToggleBtn = document.getElementById('theme-toggle');
const highlightToggleBtn = document.getElementById('highlight-toggle');
const infoToggleBtn = document.getElementById('info-toggle');
const explodeScrubberEl = document.getElementById('explode-scrubber');
const explodeFillEl = document.getElementById('explode-fill');
const explodeThumbEl = document.getElementById('explode-thumb');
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
let infoTabBtns = [];
const layerCalloutsEl = document.getElementById('layer-callouts');
const hubToggleBtn = document.getElementById('hub-toggle');
const hubToggleStatusEl = document.getElementById('hub-toggle-status');
const hubToggleActionEl = document.getElementById('hub-toggle-action');
const hubLabelsEl = document.getElementById('hub-labels');
const hubTrayEl = document.getElementById('hub-tray');
const hubEmptyEl = document.getElementById('hub-empty');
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

// Floor layers (table, shadows) blend like transparent materials but draw in the
// opaque pass ahead of the models (negative renderOrder), so a module that dips
// through the floor mid-transition is never washed over by them.
function drawBeneathModels(material) {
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
const ground = new THREE.Mesh(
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

const contactShadow = new THREE.Mesh(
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

let currentModel = null;
let currentModelId = null;
let currentModelIndex = 0;
let modelData = null;
let hasFramedOnce = false;
let activeTransitionTween = null;
const loadedModels = new Map();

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
    // partStates is a WeakMap (not iterable), so walk each module's nodes instead
    loadedModels.forEach((record) => {
      record.interactiveNodes.forEach((node) => setNodeHighlight(node, 0));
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

let MODULE_INFO_DATA = [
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

  const downloadsGrid = document.getElementById('info-downloads-grid');
  if (downloadsGrid) {
    if (info.downloads && info.downloads.length > 0) {
      const baseUrl = import.meta.env.BASE_URL || './';
      const cleanBase = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
      downloadsGrid.innerHTML = info.downloads
        .map(
          (dl, i) => `
          <div class="info-download-card ${i === 0 ? 'featured' : ''}">
            <div class="info-download-info">
              <div class="info-download-title-row">
                <span class="info-download-title">${dl.title}</span>
                <span class="info-download-tag">${dl.badge}</span>
              </div>
              <p class="info-download-desc">${dl.description}</p>
            </div>
            <button class="info-download-btn disabled" type="button" aria-label="Download files coming soon" style="opacity: 0.65; cursor: default;" onclick="event.preventDefault();">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>${dl.format || 'STL'}</span>
            </button>
          </div>`,
        )
        .join('');
    } else {
      downloadsGrid.innerHTML = '<p class="info-download-desc" style="padding: 8px 0;">Hardware files coming soon for this module.</p>';
    }
  }

  if (infoTagsContainer) {
    infoTagsContainer.innerHTML = (info.tags || [])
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
  if (infoPaneOpen) {
    setColorArcOpen(colorArcs.find((arc) => arc.part === 'faceplate'), false);
    setColorDropdownOpen(false);
  }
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
    if ((record?.explodeProgress || 0) > 0.005 || record?.isExploded) {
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

function positionLightsAndShadows(size, maxDim, floorY = -maxDim * 0.58) {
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
  const { target, position } = hubConnected
    ? computeHubCameraState(view)
    : computeCameraPresetState(view, record.size, Boolean(record.isExploded));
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

function measureFlatFootprint(root, explodeGroups) {
  // Lay the model flat (untilted) to find where its case sits on a tabletop
  const tiltedPosition = root.position.clone();
  const tiltedRotation = root.rotation.clone();
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const full = new THREE.Box3().setFromObject(root);
  const footprint = new THREE.Box3();
  [explodeGroups?.baseCase, explodeGroups?.faceplate].forEach((group) => {
    if (group) footprint.union(new THREE.Box3().setFromObject(group, true));
  });
  const box = footprint.isEmpty() ? full : footprint;

  root.position.copy(tiltedPosition);
  root.rotation.copy(tiltedRotation);
  root.updateMatrixWorld(true);

  const center = box.getCenter(new THREE.Vector3());
  return {
    // Root offset that centres the case on its holder with the bottom at y = 0
    rootPosition: new THREE.Vector3(-center.x, -box.min.y, -center.z),
    size: box.getSize(new THREE.Vector3()),
    height: full.max.y - box.min.y,
  };
}

// ---------------------------------------------------------------------------
// Bambu Lab PLA Matte Filament Colors
// ---------------------------------------------------------------------------

export const BAMBU_PLA_MATTE_COLORS = [
  { name: 'Ivory White', hex: '#FFFFFF', dark: false },
  { name: 'Bone White', hex: '#CBC6B8', dark: false },
  { name: 'Desert Tan', hex: '#E8DBB7', dark: false },
  { name: 'Latte Brown', hex: '#D3B7A7', dark: false },
  { name: 'Caramel', hex: '#AE835B', dark: true },
  { name: 'Terracotta', hex: '#B15533', dark: true },
  { name: 'Dark Brown', hex: '#7D6556', dark: true },
  { name: 'Dark Chocolate', hex: '#4D3324', dark: true },
  { name: 'Lilac Purple', hex: '#AE96D4', dark: true },
  { name: 'Sakura Pink', hex: '#E8AFCF', dark: false },
  { name: 'Mandarin Orange', hex: '#F99963', dark: false },
  { name: 'Lemon Yellow', hex: '#F7D959', dark: false },
  { name: 'Plum', hex: '#950051', dark: true },
  { name: 'Scarlet Red', hex: '#DE4343', dark: true },
  { name: 'Dark Red', hex: '#BB3D43', dark: true },
  { name: 'Dark Green', hex: '#68724D', dark: true },
  { name: 'Grass Green', hex: '#61C680', dark: false },
  { name: 'Apple Green', hex: '#C2E189', dark: false },
  { name: 'Ice Blue', hex: '#A3D8E1', dark: false },
  { name: 'Sky Blue', hex: '#56B7E6', dark: false },
  { name: 'Marine Blue', hex: '#0078BF', dark: true },
  { name: 'Dark Blue', hex: '#042F56', dark: true },
  { name: 'Ash Gray', hex: '#9B9EA0', dark: false },
  { name: 'Nardo Gray', hex: '#757575', dark: true },
  { name: 'Charcoal', hex: '#000000', dark: true },
];

export const DEFAULT_FILAMENT_COLORS = {
  faceplate: 'Ivory White',
  baseCase: 'Ivory White',
};

const FILAMENT_STORAGE_KEY = 'macropad_custom_filament_v4';
function loadSavedFilamentColors() {
  const createFreshMap = () => ({
    0: { ...DEFAULT_FILAMENT_COLORS },
    1: { ...DEFAULT_FILAMENT_COLORS },
    2: { ...DEFAULT_FILAMENT_COLORS },
    3: { ...DEFAULT_FILAMENT_COLORS },
  });

  try {
    const raw = localStorage.getItem(FILAMENT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const map = createFreshMap();
        if (parsed[0] || parsed['0']) {
          for (let i = 0; i < 4; i++) {
            if (parsed[i]) {
              map[i] = {
                faceplate: parsed[i].faceplate || 'Ivory White',
                baseCase: parsed[i].baseCase || 'Ivory White',
              };
            }
          }
          return map;
        } else if (parsed.faceplate) {
          for (let i = 0; i < 4; i++) {
            map[i] = {
              faceplate: parsed.faceplate || 'Ivory White',
              baseCase: parsed.baseCase || 'Ivory White',
            };
          }
          return map;
        }
      }
    }
  } catch (_) {}
  return createFreshMap();
}

let customFilamentColors = loadSavedFilamentColors();

function getColorByName(name) {
  return (
    BAMBU_PLA_MATTE_COLORS.find((c) => c.name === name) ||
    BAMBU_PLA_MATTE_COLORS[0]
  );
}

function applyRecordFilamentColor(
  record,
  partKey,
  colorObj,
  animate = true,
  duration = 0.32,
  ease = 'power2.out',
) {
  if (!record) return;
  const targetColor = new THREE.Color(colorObj.hex);
  const creaseColor = targetColor.clone().multiplyScalar(0.72);
  const targetRoughness = 0.95;

  if (partKey === 'faceplate' || partKey === 'baseCase') {
    const entries = record.layerEntries?.[partKey];
    if (entries) {
      entries.forEach(({ mesh, materials }) => {
        materials.forEach((mat) => {
          if (!mat || !mat.isMeshStandardMaterial) return;
          mat.roughness = targetRoughness;
          if (animate) {
            gsap.to(mat.color, {
              r: targetColor.r,
              g: targetColor.g,
              b: targetColor.b,
              duration,
              ease,
              overwrite: 'auto',
            });
          } else {
            gsap.killTweensOf(mat.color);
            mat.color.copy(targetColor);
          }
        });

        if (mesh.__edgeMaterial) {
          if (animate) {
            gsap.to(mesh.__edgeMaterial.color, {
              r: creaseColor.r,
              g: creaseColor.g,
              b: creaseColor.b,
              duration,
              ease,
              overwrite: 'auto',
            });
          } else {
            gsap.killTweensOf(mesh.__edgeMaterial.color);
            mesh.__edgeMaterial.color.copy(creaseColor);
          }
        }
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Arc color picker
// ---------------------------------------------------------------------------
// Each side has a trigger button (base case on the left, faceplate on the
// right). Clicking it fans a flat, screen-space arc of swatches up and down
// out from under the button, which turns into the X that folds them back in.
// The swatches travel along the arc itself rather than cutting straight
// across. Hovering a swatch previews it on the model and clicking commits it.

const ARC_PART_LABELS = { baseCase: 'Base', faceplate: 'Faceplate' };
const ARC_PREFERRED_RADIUS = 440;
const ARC_MAX_PITCH = 38;
const ARC_MIN_PITCH = 24;
const ARC_SWATCH_GAP = 8;
const ARC_MIN_SWATCH_SIZE = 20;
const ARC_SCREEN_PAD = 16;
// Clearance for the top controls and the bottom module navigation.
const ARC_TOP_RESERVE = 72;
const ARC_BOTTOM_RESERVE = 100;
// Keep the arc from curling past this angle so the ends never hook back.
const ARC_MAX_ANGLE = 80 * DEG2RAD;
const ARC_OPEN_DURATION = 0.34;
const ARC_CLOSE_DURATION = 0.22;

const colorArcs = colorArcEls.map((el) => {
  const part = el.dataset.part;
  const side = el.dataset.side === 'right' ? 'right' : 'left';
  const trigger = colorTriggerBtns.find((btn) => btn.dataset.part === part) || null;

  const swatches = BAMBU_PLA_MATTE_COLORS.map((color) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'arc-item arc-swatch';
    btn.dataset.color = color.name;
    btn.style.setProperty('--swatch', color.hex);
    btn.setAttribute('aria-label', `${ARC_PART_LABELS[part]}: ${color.name}`);
    const dot = document.createElement('span');
    dot.className = 'arc-dot';
    dot.setAttribute('aria-hidden', 'true');
    btn.appendChild(dot);
    el.appendChild(btn);
    return btn;
  });

  const label = document.createElement('div');
  label.className = 'arc-label';
  label.setAttribute('aria-hidden', 'true');
  el.appendChild(label);

  return {
    el,
    part,
    side,
    trigger,
    swatches,
    label,
    isOpen: false,
    isPreviewing: false,
    revertTimer: null,
    layout: null,
    // 0 = folded under the button, 1 = fully fanned out along the arc.
    motion: { progress: 0 },
    tween: null,
  };
});

function getCommittedColorName(part) {
  const colors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;
  return colors[part];
}

function computeArcLayout(arc) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const swatchEl = arc.trigger?.querySelector('.color-trigger-swatch');
  const rect = swatchEl?.getBoundingClientRect();
  const bx = rect ? rect.left + rect.width / 2 : arc.side === 'left' ? 48 : w - 48;
  const by = rect ? rect.top + rect.height / 2 : h / 2;
  const buttonRadius = rect ? rect.width / 2 : 21;
  const dir = arc.side === 'left' ? 1 : -1;

  // The arc is a circle segment whose midpoint is the button; it bows away
  // from the screen center, so its ends curve inward by `bulge`.
  const halfCount = Math.ceil(arc.swatches.length / 2);
  const availHalfHeight = Math.max(80, Math.min(by - ARC_TOP_RESERVE, h - ARC_BOTTOM_RESERVE - by));
  const maxBulge = Math.max(40, dir * (w / 2 - bx) - 12);

  let chosen = null;
  for (let pitch = ARC_MAX_PITCH; pitch >= ARC_MIN_PITCH && !chosen; pitch--) {
    const size = Math.max(ARC_MIN_SWATCH_SIZE, pitch - ARC_SWATCH_GAP);
    const firstOffset = buttonRadius + ARC_SWATCH_GAP + size / 2;
    const reach = firstOffset + (halfCount - 1) * pitch;
    let best = null;
    for (let radius = 220; radius <= 4000; radius += 10) {
      const angle = reach / radius;
      if (angle > ARC_MAX_ANGLE) continue;
      const height = radius * Math.sin(angle);
      const bulge = radius * (1 - Math.cos(angle));
      if (height > availHalfHeight || bulge > maxBulge) continue;
      if (!best || Math.abs(radius - ARC_PREFERRED_RADIUS) < Math.abs(best - ARC_PREFERRED_RADIUS)) {
        best = radius;
      }
    }
    if (best) chosen = { pitch, size, firstOffset, radius: best };
  }
  if (!chosen) {
    const size = ARC_MIN_SWATCH_SIZE;
    chosen = {
      pitch: ARC_MIN_PITCH,
      size,
      firstOffset: buttonRadius + ARC_SWATCH_GAP + size / 2,
      radius: ARC_PREFERRED_RADIUS,
    };
  }

  const { pitch, size, firstOffset, radius } = chosen;
  const pointAt = (s) => {
    const angle = s / radius;
    return {
      x: bx + dir * radius * (1 - Math.cos(angle)),
      y: by + radius * Math.sin(angle),
    };
  };

  // Colors run top to bottom: the first half above the button, the rest below.
  const aboveCount = Math.floor(arc.swatches.length / 2);
  const offsets = arc.swatches.map((_, i) =>
    i < aboveCount
      ? -(firstOffset + (aboveCount - 1 - i) * pitch)
      : firstOffset + (i - aboveCount) * pitch,
  );
  return {
    offsets,
    positions: offsets.map(pointAt),
    pointAt,
    size,
    buttonRadius,
    center: { x: bx + dir * radius, y: by },
  };
}

// Places every swatch for the current fan-out progress. Each one slides along
// the circle to its slot (travel distance proportional to its offset), so the
// whole palette unrolls from the button as one piece; swatches fade and grow
// in as they clear the button's edge.
function renderArc(arc) {
  const layout = arc.layout;
  if (!layout) return;
  const P = arc.motion.progress;
  const { size, buttonRadius } = layout;
  const aboveCount = Math.floor(arc.swatches.length / 2);
  const maxStep = Math.max(aboveCount, arc.swatches.length - aboveCount) - 1;
  const staggerWindow = arc.isOpen ? 0.22 : 0.16;
  const itemSpan = 1 - staggerWindow;

  arc.swatches.forEach((item, i) => {
    const step = i < aboveCount ? aboveCount - 1 - i : i - aboveCount;
    const normDist = maxStep > 0 ? step / maxStep : 0;
    const start = normDist * staggerWindow;
    const p = THREE.MathUtils.clamp((P - start) / itemSpan, 0, 1);

    const travel = layout.offsets[i] * p;
    const pos = layout.pointAt(travel);
    const emerged = Math.min(
      1,
      Math.max(0, (Math.abs(travel) - buttonRadius + size * 0.3) / (size * 0.9)),
    );
    const scale = 0.55 + 0.45 * emerged;
    item.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
    item.style.opacity = (emerged * p).toFixed(3);
  });
}

function applyArcLayout(arc, layout) {
  arc.layout = layout;
  arc.el.style.setProperty('--arc-size', `${layout.size}px`);
  renderArc(arc);
}

function relayoutOpenArcs() {
  colorArcs.forEach((arc) => {
    if (arc.isOpen || arc.tween) applyArcLayout(arc, computeArcLayout(arc));
  });
}

function animateArc(arc, open) {
  arc.tween?.kill();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  arc.el.classList.add('animating');
  // Keep the trigger's caption hidden until the swatches are tucked away.
  arc.trigger?.classList.toggle('closing', !open);
  arc.tween = gsap.to(arc.motion, {
    progress: open ? 1 : 0,
    duration: reduceMotion ? 0 : open ? ARC_OPEN_DURATION : ARC_CLOSE_DURATION,
    ease: open ? 'power3.out' : 'power2.inOut',
    onUpdate: () => renderArc(arc),
    onComplete: () => {
      arc.tween = null;
      arc.el.classList.remove('animating');
      arc.trigger?.classList.remove('closing');
    },
  });

  // Tactile mechanical recoil on the trigger button
  const triggerSwatch = arc.trigger?.querySelector('.color-trigger-swatch');
  if (triggerSwatch && !reduceMotion) {
    gsap.fromTo(
      triggerSwatch,
      { scale: 0.88 },
      { scale: 1, duration: 0.3, ease: 'back.out(1.2)', clearProps: 'transform', overwrite: true },
    );
  }
}

function updateColorPickerUI() {
  colorArcs.forEach((arc) => {
    const committed = getColorByName(getCommittedColorName(arc.part));
    if (arc.trigger) {
      arc.trigger
        .querySelector('.color-trigger-swatch')
        ?.style.setProperty('--swatch', committed.hex);
      const partName = ARC_PART_LABELS[arc.part].toLowerCase();
      const text = arc.isOpen
        ? `Close ${partName} colors`
        : `Choose ${partName} color (current: ${committed.name})`;
      arc.trigger.title = arc.isOpen ? 'Close (Esc)' : `${ARC_PART_LABELS[arc.part]} color: ${committed.name}`;
      arc.trigger.setAttribute('aria-label', text);
    }
    arc.swatches.forEach((btn) => {
      const isSelected = btn.dataset.color === committed.name;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    });
  });

  colorFields.forEach((field) => {
    const committed = getColorByName(getCommittedColorName(field.part));
    field.dot?.style.setProperty('--swatch', committed.hex);
    if (field.name) field.name.textContent = committed.name;
    field.swatches.forEach((btn) => {
      const isSelected = btn.dataset.color === committed.name;
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
  });
}

function showArcLabel(arc, btn) {
  if (!arc.layout) return;
  const pos = arc.layout.positions[arc.swatches.indexOf(btn)];
  if (!pos) return;
  arc.label.innerHTML = '';
  const tag = document.createElement('small');
  tag.textContent = ARC_PART_LABELS[arc.part];
  arc.label.append(tag, document.createTextNode(btn.dataset.color));

  // Push the label outward from the arc's circle center so it never sits on
  // the neighbouring swatches, then keep it on screen.
  const labelW = arc.label.offsetWidth;
  const labelH = arc.label.offsetHeight;
  const dx = pos.x - arc.layout.center.x;
  const dy = pos.y - arc.layout.center.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;
  const reach = arc.layout.size * 0.64 + 10 + Math.abs(nx) * (labelW / 2) + Math.abs(ny) * (labelH / 2);
  const x = Math.min(window.innerWidth - labelW - 8, Math.max(8, pos.x + nx * reach - labelW / 2));
  const y = Math.min(window.innerHeight - labelH - 8, Math.max(8, pos.y + ny * reach - labelH / 2));
  arc.label.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  arc.label.classList.add('visible');
}

function previewArcColor(arc, colorName) {
  clearTimeout(arc.revertTimer);
  const record = loadedModels.get(currentModelId);
  if (!record) return;
  arc.isPreviewing = true;
  applyRecordFilamentColor(record, arc.part, getColorByName(colorName), true, 0.09, 'power1.out');
}

function revertArcPreview(arc, animate = true) {
  clearTimeout(arc.revertTimer);
  arc.label.classList.remove('visible');
  if (!arc.isPreviewing) return;
  arc.isPreviewing = false;
  const record = loadedModels.get(currentModelId);
  if (!record) return;
  applyRecordFilamentColor(
    record,
    arc.part,
    getColorByName(getCommittedColorName(arc.part)),
    animate,
    0.16,
    'power2.out',
  );
}

function setColorArcOpen(arc, open) {
  if (!arc || arc.isOpen === open) return;
  arc.isOpen = open;

  if (open) {
    applyArcLayout(arc, computeArcLayout(arc));
  } else {
    revertArcPreview(arc);
    if (arc.el.contains(document.activeElement)) {
      arc.trigger?.focus({ preventScroll: true });
    }
  }

  arc.el.classList.toggle('open', open);
  arc.el.setAttribute('aria-hidden', open ? 'false' : 'true');
  animateArc(arc, open);
  if (arc.trigger) {
    arc.trigger.classList.toggle('open', open);
    arc.trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  updateColorPickerUI();
}

function closeAllColorArcs() {
  colorArcs.forEach((arc) => setColorArcOpen(arc, false));
}

colorArcs.forEach((arc) => {
  arc.trigger?.addEventListener('click', (event) => {
    const open = !arc.isOpen;
    triggerHaptic(5);
    playUiClickSound('drawer', open);
    setColorArcOpen(arc, open);
    // Keyboard activation (detail 0) moves focus into the arc.
    if (open && event.detail === 0) {
      arc.swatches.find((btn) => btn.classList.contains('selected'))?.focus({ preventScroll: true });
    }
  });

  arc.swatches.forEach((btn) => {
    const enter = () => {
      if (!arc.isOpen) return;
      previewArcColor(arc, btn.dataset.color);
      showArcLabel(arc, btn);
    };
    const leave = () => {
      clearTimeout(arc.revertTimer);
      // Short grace period so sliding between neighbouring swatches does not
      // flash the committed color in between.
      arc.revertTimer = setTimeout(() => revertArcPreview(arc), 140);
    };
    btn.addEventListener('pointerenter', enter);
    btn.addEventListener('pointerleave', leave);
    btn.addEventListener('focus', () => {
      if (btn.matches(':focus-visible')) enter();
    });
    btn.addEventListener('blur', leave);
    btn.addEventListener('click', () => {
      triggerHaptic(5);
      playUiClickSound('toggle', true);
      clearTimeout(arc.revertTimer);
      arc.isPreviewing = false;
      applyFilamentColor(arc.part, btn.dataset.color, true);
      btn.classList.add('selected-pulse');
      setTimeout(() => {
        btn.classList.remove('selected-pulse');
        setColorArcOpen(arc, false);
      }, 70);
    });
  });

  // Arrow keys walk along the arc while it has focus.
  arc.el.addEventListener('keydown', (event) => {
    const keys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const index = arc.swatches.indexOf(document.activeElement);
    if (index === -1) return;
    event.preventDefault();
    event.stopPropagation();
    const last = arc.swatches.length - 1;
    let next = index;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = Math.min(last, index + 1);
    else next = Math.max(0, index - 1);
    arc.swatches[next].focus({ preventScroll: true });
  });
});

window.addEventListener('resize', relayoutOpenArcs);

// ---------------------------------------------------------------------------
// Phone color dropdown
// ---------------------------------------------------------------------------
// On narrow screens the arcs would sit on top of the model, so a palette
// button in the toolbar opens a dropdown with one field per part instead.
// Each field expands to its swatch grid; picking a swatch applies it and
// folds the field back up.

const COLOR_DROPDOWN_QUERY = window.matchMedia('(max-width: 699px)');
let colorDropdownOpen = false;

const colorFields = Array.from(colorDropdownEl?.querySelectorAll('.color-field') || []).map((el) => {
  const part = el.dataset.part;
  const toggle = el.querySelector('.color-field-toggle');
  const grid = el.querySelector('.color-field-grid');
  const swatches = BAMBU_PLA_MATTE_COLORS.map((color) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'color-field-swatch';
    btn.dataset.color = color.name;
    btn.style.setProperty('--swatch', color.hex);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-label', color.name);
    btn.title = color.name;
    btn.tabIndex = -1;
    grid?.appendChild(btn);
    return btn;
  });
  return {
    el,
    part,
    toggle,
    swatches,
    dot: el.querySelector('.color-field-dot'),
    name: el.querySelector('.color-field-name'),
  };
});

function setColorFieldOpen(field, open) {
  field.el.classList.toggle('open', open);
  field.toggle?.setAttribute('aria-expanded', open ? 'true' : 'false');
  // Collapsed grids stay out of the tab order.
  field.swatches.forEach((btn) => {
    btn.tabIndex = open ? 0 : -1;
  });
}

function setColorDropdownOpen(open) {
  if (!colorDropdownEl || colorDropdownOpen === open) return;
  colorDropdownOpen = open;
  colorDropdownEl.classList.toggle('open', open);
  colorDropdownEl.setAttribute('aria-hidden', open ? 'false' : 'true');
  if (colorToggleBtn) {
    colorToggleBtn.classList.toggle('active', open);
    colorToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  if (open) {
    updateColorPickerUI();
  } else {
    colorFields.forEach((field) => setColorFieldOpen(field, false));
    if (colorDropdownEl.contains(document.activeElement)) {
      colorToggleBtn?.focus({ preventScroll: true });
    }
  }
}

colorToggleBtn?.addEventListener('click', () => {
  triggerHaptic(5);
  playUiClickSound('drawer', !colorDropdownOpen);
  setColorDropdownOpen(!colorDropdownOpen);
});

colorFields.forEach((field) => {
  field.toggle?.addEventListener('click', () => {
    const open = !field.el.classList.contains('open');
    triggerHaptic(4);
    playUiClickSound('toggle', open);
    colorFields.forEach((other) => setColorFieldOpen(other, other === field && open));
  });

  field.swatches.forEach((btn) => {
    btn.addEventListener('click', () => {
      triggerHaptic(5);
      playUiClickSound('toggle', true);
      applyFilamentColor(field.part, btn.dataset.color, true);
      setColorFieldOpen(field, false);
      field.toggle?.focus({ preventScroll: true });
    });
  });
});

// Tapping anywhere outside the dropdown (including the model) dismisses it.
// Registered on window in the capture phase ahead of the model's pointer
// handler, which stops propagation when a tap lands on a control.
window.addEventListener(
  'pointerdown',
  (event) => {
    if (!colorDropdownOpen) return;
    if (colorDropdownEl.contains(event.target) || colorToggleBtn?.contains(event.target)) return;
    setColorDropdownOpen(false);
  },
  true,
);

// Switching between the phone and desktop layouts closes whichever picker
// was open, since the other one replaces it.
COLOR_DROPDOWN_QUERY.addEventListener('change', () => {
  closeAllColorArcs();
  setColorDropdownOpen(false);
});

function applyFilamentColor(partKey, colorName, animate = true) {
  const colorObj = getColorByName(colorName);

  const activeModuleColors = customFilamentColors[currentModelIndex];
  if (activeModuleColors) {
    activeModuleColors[partKey] = colorObj.name;
  }
  const record = loadedModels.get(MODELS[currentModelIndex].id);
  if (record) {
    applyRecordFilamentColor(record, partKey, colorObj, animate);
  }

  try {
    localStorage.setItem(
      FILAMENT_STORAGE_KEY,
      JSON.stringify(customFilamentColors),
    );
  } catch (_) {}

  updateColorPickerUI();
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
  const knobMaterials = [];
  const faderMaterials = [];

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

    // Collect materials for custom color styling
    if (definition.type === 'encoder' || definition.type === 'pot') {
      materials.forEach((m) => {
        if (m && m.name === 'Resin Printer Black') {
          knobMaterials.push(m);
        }
      });
    } else if (definition.type === 'fader') {
      materials.forEach((m) => {
        if (m && m.name === 'Resin Printer Black') {
          faderMaterials.push(m);
        }
      });
    }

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
  let indicatorMaterial = null;
  if (indicatorNodes.length) {
    indicatorMaterial = faceplateMaterial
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
    knobMaterials,
    faderMaterials,
    indicatorMaterials: indicatorMaterial ? [indicatorMaterial] : [],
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

  // Add subtle architectural seam/crease definition to the matte case
  if (caseMeshes.length) {
    caseMeshes.forEach((mesh) => {
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x827b6e,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 26);
      const lines = new THREE.LineSegments(edgesGeo, edgeMat);
      lines.raycast = () => {};
      mesh.add(lines);
      mesh.__edgeMaterial = edgeMat;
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
    baseRootPosition: root.position.clone(),
    baseRootY: root.position.y,
    baseRootRotX: root.rotation.x,
    baseRootRotZ: root.rotation.z,
    data,
    size,
    maxDim,
    interactiveMeshes: interactive.interactiveMeshes,
    interactiveNodes: interactive.interactiveNodes,
    knobMaterials: interactive.knobMaterials || [],
    faderMaterials: interactive.faderMaterials || [],
    explodeGroups,
    flat: measureFlatFootprint(root, explodeGroups),
    layerEntries: recordLayerEntries,
    stemEntries,
    indicatorMaterials: interactive.indicatorMaterials || [],
    isExploded: false,
    explodeProgress: 0,
    dissolve: installDissolve(root),
  };
}

function parseUrlState() {
  const hash = (window.location.hash || '').toLowerCase().replace(/^#\/?/, '');
  let modelIndex = 0;
  const isExploded = hash.includes('explode');
  const cleanHash = hash.replace(/-?exploded?/, '').trim();

  if (cleanHash && MODELS && MODELS.length > 0) {
    const matchedIdx = MODELS.findIndex((m, idx) => {
      const slug = (m.slug || `module-${idx + 1}`).toLowerCase();
      const id = (m.id || '').toLowerCase();
      const name = (m.name || '').toLowerCase();
      if (cleanHash === slug || cleanHash.includes(slug)) return true;
      if (cleanHash === `module-${idx + 1}` || cleanHash === `macropad-${idx + 1}` || cleanHash === `${idx + 1}`) return true;
      if (id && cleanHash.includes(id)) return true;
      if (name && cleanHash.includes(name)) return true;
      return false;
    });
    if (matchedIdx !== -1) {
      modelIndex = matchedIdx;
    }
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


async function loadManifest() {
  const baseUrl = import.meta.env.BASE_URL || './';
  const cleanBase = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  try {
    const res = await fetch(`${cleanBase}manifest.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && Array.isArray(data.modules) && data.modules.length > 0) {
      MODELS = data.modules.map((m) => ({
        id: m.id,
        name: m.name,
        detail: m.detail || '',
        slug: m.slug,
        assets: m.assets,
      }));
      MODULE_INFO_DATA = data.modules.map((m, idx) => ({
        ...m,
        index: idx,
      }));
      for (let i = 0; i < MODELS.length; i++) {
        if (!customFilamentColors[i]) {
          customFilamentColors[i] = { ...DEFAULT_FILAMENT_COLORS };
        }
      }
      console.log(`[OpenMacropad] Loaded ${MODELS.length} module(s) dynamically from manifest.json`);
    }
  } catch (err) {
    console.warn('[OpenMacropad] Could not load manifest.json, continuing with fallback:', err);
  }
}

function renderModuleDots() {
  const container = document.getElementById('module-dots');
  if (!container) return;
  container.innerHTML = MODELS.map((m, idx) => `
    <button class="module-dot ${idx === currentModelIndex ? 'active' : ''}" type="button" data-index="${idx}" aria-label="${m.name}" aria-selected="${idx === currentModelIndex ? 'true' : 'false'}"></button>
  `).join('');
  moduleDotBtns = Array.from(container.querySelectorAll('.module-dot'));
  moduleDotBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const model = MODELS[idx];
      if (!model || idx === currentModelIndex) return;
      const dir = idx > currentModelIndex ? 1 : -1;
      loadModel(model.id, dir).catch((error) => showError(error));
    });
  });
}

function renderInfoTabBtns() {
  const container = document.querySelector('.info-pane-tabs');
  if (!container) return;
  container.innerHTML = MODULE_INFO_DATA.map((info, idx) => `
    <button class="info-tab-btn ${idx === currentModelIndex ? 'active' : ''}" type="button" data-index="${idx}" role="tab" aria-selected="${idx === currentModelIndex ? 'true' : 'false'}">${info.name || 'Module ' + (idx + 1)}</button>
  `).join('');
  infoTabBtns = Array.from(container.querySelectorAll('.info-tab-btn'));
  infoTabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      triggerHaptic(5);
      const model = MODELS[idx];
      if (!model || idx === currentModelIndex) return;
      const dir = idx > currentModelIndex ? 1 : -1;
      loadModel(model.id, dir).catch((error) => showError(error));
    });
  });
}


function renderModelSelector() {
  if (!modelSelector) return;
  modelSelector.innerHTML = '';
  MODELS.forEach((model) => {
    const option = document.createElement('option');
    option.value = model.id;
    option.textContent = `${model.name} — ${model.detail}`;
    modelSelector.appendChild(option);
  });
  if (MODELS[currentModelIndex]) {
    modelSelector.value = MODELS[currentModelIndex].id;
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

  const baseUrl = import.meta.env.BASE_URL || './';
  const cleanBase = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';

  const entries = await Promise.all(
    MODELS.map(async (entry, index) => {
      const encoded = encodeURIComponent(entry.id);
      const glbPath = entry.assets?.glb || `models/${encoded}.glb`;
      const partsPath = entry.assets?.parts || `models/${encoded}.json`;
      const [gltf, data] = await Promise.all([
        loader.loadAsync(`${cleanBase}${glbPath}`, (event) => {
          if (event.total > 0) {
            modelProgress[index] = Math.min(0.95, event.loaded / event.total);
            updateCombinedProgress();
          }
        }),
        fetch(`${cleanBase}${partsPath}`).then((response) => {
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

  MODELS.forEach((model, idx) => {
    const record = loadedModels.get(model.id);
    if (record) {
      const colors = customFilamentColors[idx] || DEFAULT_FILAMENT_COLORS;
      applyRecordFilamentColor(record, 'faceplate', getColorByName(colors.faceplate), false);
      applyRecordFilamentColor(record, 'baseCase', getColorByName(colors.baseCase), false);
    }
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
      if (currentHighlightedLayerKey !== def.key) {
        playLayerFocusSound(true);
      }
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
        playLayerFocusSound(false);
        highlightExplodedLayer(null);
      } else {
        playLayerFocusSound(true);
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
  const progress = record?.explodeProgress ?? (record?.isExploded ? 1 : 0);
  if (!record?.explodeGroups || progress < 0.04) return;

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

let activeExplodeTween = null;
let lastScrubberSoundDetent = -1;

function updateSideNavVisibility() {
  const record = loadedModels.get(currentModelId);
  const isExploded = Boolean(record?.isExploded || (record?.explodeProgress || 0) > 0.05);
  document.body.classList.toggle('exploded-mode', isExploded);
  if (isExploded) {
    closeAllColorArcs();
    setColorDropdownOpen(false);
  }
  if (leftNavEl) {
    leftNavEl.classList.toggle('hidden-exploded', isExploded);
    leftNavEl.setAttribute('aria-hidden', isExploded ? 'true' : 'false');
  }
  if (rightNavEl) {
    rightNavEl.classList.toggle('hidden-exploded', isExploded);
    rightNavEl.setAttribute('aria-hidden', isExploded ? 'true' : 'false');
  }
}

function updateExplodeButtonUI(record) {
  if (!explodeToggleBtn) return;
  const supported = Boolean(record?.explodeGroups);
  explodeToggleBtn.classList.toggle('hidden', !supported);
  const isExplodedMode = Boolean(supported && record?.isExploded);
  explodeToggleBtn.classList.toggle('active', isExplodedMode);
  explodeToggleBtn.setAttribute('aria-pressed', isExplodedMode ? 'true' : 'false');
  updateExplodeScrubberUI(record?.explodeProgress ?? (isExplodedMode ? 1 : 0), isExplodedMode);
  updateSideNavVisibility();
}

function updateExplodeScrubberUI(progress, isExplodedMode) {
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  const pct = Math.round(p * 100);

  if (explodeFillEl) {
    explodeFillEl.style.height = `${pct}%`;
  }
  if (explodeThumbEl) {
    explodeThumbEl.style.bottom = `${pct}%`;
  }

  if (explodeScrubberEl) {
    const record = loadedModels.get(currentModelId);
    const supported = Boolean(record?.explodeGroups);
    const visible = supported && (isExplodedMode ?? Boolean(record?.isExploded));
    explodeScrubberEl.classList.toggle('visible', visible);
    explodeScrubberEl.setAttribute('aria-valuenow', pct);
  }
}

function applyRecordExplodeProgress(record, progress) {
  if (!record?.explodeGroups) return;
  const p = THREE.MathUtils.clamp(progress, 0, 1);
  record.explodeProgress = p;

  Object.entries(EXPLODE_OFFSETS_M).forEach(([key, offset]) => {
    const group = record.explodeGroups[key];
    if (!group) return;
    group.position.set(offset.x * p, offset.y * p, offset.z * p);
  });

  // Keep switch stems seated inside the switch housings when exploding keycaps
  const stemDelta = {
    x: EXPLODE_OFFSETS_M.switches.x - EXPLODE_OFFSETS_M.controls.x,
    y: EXPLODE_OFFSETS_M.switches.y - EXPLODE_OFFSETS_M.controls.y,
    z: EXPLODE_OFFSETS_M.switches.z - EXPLODE_OFFSETS_M.controls.z,
  };
  (record.stemEntries || []).forEach(({ mesh, basePos, scale }) => {
    mesh.position.set(
      basePos.x + (stemDelta.x / (scale.x || 1)) * p,
      basePos.y + (stemDelta.y / (scale.y || 1)) * p,
      basePos.z + (stemDelta.z / (scale.z || 1)) * p,
    );
  });

  const baseShadowW = record.size.x * 1.85;
  contactShadow.scale.x = baseShadowW * (1 + 0.4 * p);

  if (record.id === currentModelId) {
    updateExplodeButtonUI(record);

    if (layerCalloutsEl) {
      const showCallouts = p > 0.08;
      layerCalloutsEl.classList.toggle('visible', showCallouts);
      const calloutAlpha = THREE.MathUtils.clamp((p - 0.08) / 0.32, 0, 1);
      layerCalloutsEl.style.opacity = calloutAlpha.toFixed(3);
      if (showCallouts) {
        initLayerCalloutsDom();
        updateLayerCalloutsPositions();
      }
    }

    // Physical detent audio ticks when scrubbing through 5 discrete assembly layers
    const detentStep = Math.round(p * 4);
    if (detentStep !== lastScrubberSoundDetent) {
      lastScrubberSoundDetent = detentStep;
      if (p > 0.04 && p < 0.96) {
        playLayerFocusSound(true);
        triggerHaptic(4);
      }
    }
  }
}

function computeExplodedCameraPosition(record) {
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
  return { targetCamPos, targetControlsTarget };
}

function animateExplodeTo(record, targetProgress, duration = 0.76) {
  if (!record?.explodeGroups) return;
  if (activeExplodeTween) {
    activeExplodeTween.kill();
    activeExplodeTween = null;
  }

  const p = THREE.MathUtils.clamp(targetProgress, 0, 1);
  const isOpening = p > 0.5;
  record.isExploded = isOpening;

  if (record.id === currentModelId) {
    syncUrlHash();
    if (duration > 0) {
      playExplodeSound(isOpening);
    }

    if (isOpening) {
      if (!preExplodeCameraState) {
        preExplodeCameraState = {
          position: camera.position.clone(),
          target: controls.target.clone(),
          preset: currentCameraPreset,
        };
      }
      const { targetCamPos, targetControlsTarget } = computeExplodedCameraPosition(record);
      updateCameraPresetUI('');

      gsap.killTweensOf(camera.position);
      gsap.killTweensOf(controls.target);
      if (duration > 0) {
        gsap.to(camera.position, {
          x: targetCamPos.x,
          y: targetCamPos.y,
          z: targetCamPos.z,
          duration,
          ease: 'power3.inOut',
          onUpdate: () => controls.update(),
        });
        gsap.to(controls.target, {
          x: targetControlsTarget.x,
          y: targetControlsTarget.y,
          z: targetControlsTarget.z,
          duration,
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
      if (duration > 0) {
        gsap.to(camera.position, {
          x: returnPos.x,
          y: returnPos.y,
          z: returnPos.z,
          duration,
          ease: 'power3.inOut',
          onUpdate: () => controls.update(),
        });
        gsap.to(controls.target, {
          x: returnTarget.x,
          y: returnTarget.y,
          z: returnTarget.z,
          duration,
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
  }

  if (duration > 0) {
    const animObj = { progress: record.explodeProgress || 0 };
    activeExplodeTween = gsap.to(animObj, {
      progress: p,
      duration,
      ease: 'power3.inOut',
      onUpdate: () => {
        applyRecordExplodeProgress(record, animObj.progress);
      },
      onComplete: () => {
        activeExplodeTween = null;
        applyRecordExplodeProgress(record, p);
      },
    });
  } else {
    applyRecordExplodeProgress(record, p);
  }
}

function setRecordExploded(record, exploded, animate = true) {
  record.isExploded = Boolean(exploded);
  const target = exploded ? 1.0 : 0.0;
  animateExplodeTo(record, target, animate ? 0.76 : 0);
  updateExplodeButtonUI(record);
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
  colorArcs.forEach((arc) => revertArcPreview(arc, false));
  updateColorPickerUI();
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

function disposeGhostHolder(holder) {
  if (!holder) return;
  holder.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((m) => {
      if (m && typeof m.dispose === 'function') {
        m.dispose();
      }
    });
  });
}

function stepBaseColor(direction = 1) {
  if (hubConnected) return;
  const currentRecord = loadedModels.get(MODELS[currentModelIndex].id);
  if (!currentRecord) return;

  const currentColors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;
  let currentIndex = BAMBU_PLA_MATTE_COLORS.findIndex((c) => c.name === currentColors.baseCase);
  if (currentIndex === -1) currentIndex = 0;

  const targetIndex =
    direction > 0
      ? (currentIndex + 1) % BAMBU_PLA_MATTE_COLORS.length
      : (currentIndex - 1 + BAMBU_PLA_MATTE_COLORS.length) % BAMBU_PLA_MATTE_COLORS.length;

  const nextColor = BAMBU_PLA_MATTE_COLORS[targetIndex];

  triggerHaptic(5);
  playUiClickSound('toggle', true);
  applyFilamentColor('baseCase', nextColor.name, true);
}

function stepFaceplateColor(direction = 1) {
  if (hubConnected) return;
  const currentRecord = loadedModels.get(MODELS[currentModelIndex].id);
  if (!currentRecord) return;

  const currentColors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;
  let currentIndex = BAMBU_PLA_MATTE_COLORS.findIndex((c) => c.name === currentColors.faceplate);
  if (currentIndex === -1) currentIndex = 0;

  const targetIndex =
    direction > 0
      ? (currentIndex + 1) % BAMBU_PLA_MATTE_COLORS.length
      : (currentIndex - 1 + BAMBU_PLA_MATTE_COLORS.length) % BAMBU_PLA_MATTE_COLORS.length;

  const nextColor = BAMBU_PLA_MATTE_COLORS[targetIndex];

  triggerHaptic(5);
  playUiClickSound('toggle', true);
  applyFilamentColor('faceplate', nextColor.name, true);
}

const stepColor = stepBaseColor;

function snapRecordToAssembled(record) {
  if (!record?.explodeGroups) return;
  record.isExploded = false;
  record.explodeProgress = 0;
  if (record.id === currentModelId) {
    updateExplodeButtonUI(record);
    updateExplodeScrubberUI(0);
  }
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
  if (hubConnected) return;
  const nextRecord = loadedModels.get(modelId);
  if (!nextRecord) {
    throw new Error(`Unknown or unloaded model: ${modelId}`);
  }
  if (nextRecord.snap) {
    // Still crumbling from a hub unplug: rebuild it before showing it again
    cancelHubSnap(nextRecord);
    stowHubRecord(nextRecord);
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
  const wasExploded = Boolean(previousRecord?.isExploded || (previousRecord?.explodeProgress || 0) > 0.05);

  if (wasExploded) {
    // 1. Immediately hide callout HUD to prevent frozen floating labels
    if (layerCalloutsEl) layerCalloutsEl.classList.remove('visible');
    highlightExplodedLayer(null);
    playExplodeSound(false);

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
    previousRecord.explodeProgress = 0;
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
    playModuleTransitionSound(autoDir, transitionDuration);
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
// Raspberry Pi hub overview (connected modules snapped together on a tabletop)
// ---------------------------------------------------------------------------

// Hairline seam between magnetically joined cases so the joints still read
const HUB_SEAM_M = 0.0004;
const HUB_SLIDE_M = 0.06;
const HUB_JOIN_DURATION = 0.5;
const HUB_JOIN_STAGGER = 0.2;
// Back edge of each module rests this far off the table, like keyboard feet
const HUB_TILT_RISE_M = 0.02;
const X_AXIS = new THREE.Vector3(1, 0, 0);

// Resting pose for a module on the table: tilted about its front bottom edge so
// the back edge is raised by HUB_TILT_RISE_M
function hubRestPose(record) {
  if (record.hubRestPose) return record.hubRestPose;
  const { size, rootPosition } = record.flat;
  const angle = Math.asin(Math.min(HUB_TILT_RISE_M / size.z, 1));
  const pivot = new THREE.Vector3(0, 0, size.z * 0.5);
  const position = rootPosition.clone().sub(pivot).applyAxisAngle(X_AXIS, angle).add(pivot);
  record.hubRestPose = { angle, position };
  return record.hubRestPose;
}

let hubConnected = false;
let hubLayout = null;
let hubTimeline = null;
let hubSavedMaxDistance = null;
const hubLabelEls = new Map();
const hubChipEls = new Map();
// Modules the hub reports as plugged in. On real hardware the Raspberry Pi sends
// these attach / detach events over USB CDC; for now the tray simulates them.
const hubAttachedIds = new Set();
const hubLabelAnchor = new THREE.Vector3();
const singleShadowFade = { value: 1 };

// Soft rounded-rect shadow for a case resting flat on the table. The rect is
// drawn off-canvas so only its blurred shadow lands in the texture.
const RESTING_SHADOW_INSET = 40;
function createRestingShadowTexture() {
  const size = 256;
  const inset = RESTING_SHADOW_INSET;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.shadowColor = 'rgba(24, 24, 27, 0.55)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = size * 2;
  ctx.fillStyle = '#000';
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(inset - size * 2, inset, size - inset * 2, size - inset * 2, 20);
  } else {
    ctx.rect(inset - size * 2, inset, size - inset * 2, size - inset * 2);
  }
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTableFadeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.5, '#e0e0e0');
  gradient.addColorStop(1, '#000000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

const restingShadowTexture = createRestingShadowTexture();
const restingShadowScale = 1 / (1 - (2 * RESTING_SHADOW_INSET) / 256);

// Faint tabletop surface under the joined modules
const hubTable = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  drawBeneathModels(
    new THREE.MeshBasicMaterial({
      color: 0xdcd8ce,
      alphaMap: createTableFadeTexture(),
      opacity: 0,
    }),
  ),
);
hubTable.rotation.x = -Math.PI / 2;
hubTable.position.y = -0.0001;
hubTable.renderOrder = -3;
hubTable.visible = false;
scene.add(hubTable);

function hubRecords() {
  return MODELS.map((model) => loadedModels.get(model.id)).filter(
    (record) => record && hubAttachedIds.has(record.id),
  );
}

function computeHubLayout() {
  const records = hubRecords();
  // With nothing plugged in the hub still frames one module-sized bay
  const cells = records.length
    ? records
    : [loadedModels.get(currentModelId)].filter(Boolean);
  const count = Math.max(records.length, 1);
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  // One row on landscape screens; two rows (back and front) on portrait phones
  const cols = aspect < 1 && count > 2 ? Math.ceil(count / 2) : count;
  const rows = Math.ceil(count / cols);
  const cellW = Math.max(...cells.map((record) => record.flat.size.x));
  const cellD = Math.max(...cells.map((record) => record.flat.size.z));
  const height = Math.max(...cells.map((record) => record.flat.height));
  const tilt = Math.asin(Math.min(HUB_TILT_RISE_M / cellD, 1));
  // Depth along the table and top height once tilted about the front edge
  const run = cellD * Math.cos(tilt) + height * Math.sin(tilt);
  const rise = cellD * Math.sin(tilt) + height * Math.cos(tilt);
  // Tilting pulls the back edge forward; shift slots so the assembly stays centred
  const zShift = cellD * 0.5 + (height * Math.sin(tilt) - cellD * Math.cos(tilt)) * 0.5;

  const slots = new Map();
  records.forEach((record, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const rowCount = Math.min(cols, records.length - row * cols);
    slots.set(record.id, {
      position: new THREE.Vector3(
        (col - (rowCount - 1) / 2) * (cellW + HUB_SEAM_M),
        0,
        (row - (rows - 1) / 2) * (run + HUB_SEAM_M) - zShift,
      ),
      // Back-row labels go behind the module so they never sit on the front row
      labelBehind: rows > 1 && row < rows - 1,
    });
  });

  const size = new THREE.Vector3(
    cols * cellW + (cols - 1) * HUB_SEAM_M,
    rise,
    rows * run + (rows - 1) * HUB_SEAM_M,
  );

  return {
    cols,
    cellW,
    cellD,
    slots,
    size,
    maxDim: Math.max(size.x, size.y, size.z),
    empty: records.length === 0,
    // Footprint a single module's case leaves on the table, centred like a slot
    bay: { width: cellW, depth: cellD * Math.cos(tilt), z: -height * Math.sin(tilt) * 0.5 },
  };
}

function computeHubCameraState(view = 'hero') {
  const { size } = hubLayout;
  const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
  const halfV = (camera.fov * DEG2RAD) / 2;
  const halfH = Math.atan(Math.tan(halfV) * aspect);

  let direction;
  if (view === 'top') {
    direction = new THREE.Vector3(0.0, 1.0, 0.16);
  } else if (view === 'side') {
    direction = new THREE.Vector3(1.0, 0.42, 0.3);
  } else {
    // Head-on, looking down onto the desk at roughly 48 degrees
    direction = new THREE.Vector3(0, 0.9, 0.78);
  }
  direction.normalize();

  // Screen extents of the assembly as seen from this direction
  const width = view === 'side' ? size.z : size.x;
  const run = view === 'side' ? size.x : size.z;
  const elevationCos = Math.sqrt(1 - direction.y * direction.y);
  const height = run * direction.y + size.y * elevationCos;
  const fitDistance = Math.max(
    (height * 0.5) / Math.tan(halfV),
    (width * 0.5) / Math.tan(halfH),
  );
  const distance = fitDistance * 1.3 + size.y;
  const target = new THREE.Vector3(0, size.y * 0.5, 0);

  const position = target.clone().addScaledVector(direction, distance);
  return { distance, target, position };
}

function tweenCameraTo({ position, target }, duration) {
  gsap.killTweensOf(camera.position);
  gsap.killTweensOf(controls.target);
  gsap.to(camera.position, {
    x: position.x,
    y: position.y,
    z: position.z,
    duration,
    ease: 'power3.inOut',
    onUpdate: () => controls.update(),
  });
  gsap.to(controls.target, {
    x: target.x,
    y: target.y,
    z: target.z,
    duration,
    ease: 'power3.inOut',
  });
}

function ensureHubShadow(record) {
  if (record.hubShadow) return record.hubShadow;
  const shadow = new THREE.Mesh(
    contactShadow.geometry,
    drawBeneathModels(
      new THREE.MeshBasicMaterial({
        map: restingShadowTexture,
        opacity: 0,
      }),
    ),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = -2;
  shadow.visible = false;
  scene.add(shadow);
  record.hubShadow = shadow;
  record.hubShadowFade = { value: 0 };
  return shadow;
}

function placeHubShadow(record, slot) {
  const shadow = ensureHubShadow(record);
  shadow.visible = true;
  shadow.scale.set(
    record.flat.size.x * restingShadowScale,
    record.flat.size.z * restingShadowScale,
    1,
  );
  shadow.position.set(slot.position.x, 0.0002, slot.position.z);
}

function hubTableScale(layout) {
  return { x: layout.size.x * 1.6 + 0.12, y: layout.size.z * 1.6 + 0.12 };
}

function layHubTable() {
  const { x, y } = hubTableScale(hubLayout);
  gsap.killTweensOf(hubTable.scale);
  hubTable.scale.set(x, y, 1);
  hubTable.material.color.setHex(isDarkMode ? 0x2a2a31 : 0xdcd8ce);
  hubTable.visible = true;
}

// Dashed bay on the table marking where modules go while none are plugged in
const hubBayFade = { value: 0 };
const hubBay = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  drawBeneathModels(new THREE.MeshBasicMaterial({ opacity: 0 })),
);
hubBay.rotation.x = -Math.PI / 2;
hubBay.renderOrder = -2;
hubBay.visible = false;
scene.add(hubBay);
const HUB_BAY_MARGIN_M = 0.004;

function drawHubBayTexture(width, depth) {
  const ppm = 512 / Math.max(width, depth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * ppm);
  canvas.height = Math.round(depth * ppm);
  const ctx = canvas.getContext('2d');
  const line = 0.0007 * ppm;
  const inset = line;
  const w = canvas.width - inset * 2;
  const h = canvas.height - inset * 2;
  const radius = 0.005 * ppm;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(inset, inset, w, h, radius);
  else ctx.rect(inset, inset, w, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.fill();
  ctx.setLineDash([0.004 * ppm, 0.0028 * ppm]);
  ctx.lineWidth = line;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  return texture;
}

function layHubBay() {
  if (!hubLayout) return;
  const width = hubLayout.bay.width + HUB_BAY_MARGIN_M;
  const depth = hubLayout.bay.depth + HUB_BAY_MARGIN_M;
  const key = `${width.toFixed(5)}x${depth.toFixed(5)}`;
  if (hubBay.userData.key !== key) {
    hubBay.material.map?.dispose();
    hubBay.material.map = drawHubBayTexture(width, depth);
    hubBay.material.needsUpdate = true;
    hubBay.userData.key = key;
  }
  hubBay.scale.set(width, depth, 1);
  hubBay.position.set(0, 0.0003, hubLayout.bay.z);
}

// Empty-hub state: the Pi is connected but reports no modules
function setHubEmptyShown(shown) {
  document.body.classList.toggle('hub-empty', shown);
  if (shown) layHubBay();
  gsap.to(hubBayFade, {
    value: shown ? 1 : 0,
    duration: shown ? 0.6 : 0.25,
    ease: 'power2.out',
    overwrite: true,
  });
}

function updateHubBay(t) {
  hubBay.visible = hubBayFade.value > 0.001;
  if (!hubBay.visible) return;
  // Slow breathing while it waits for a module
  hubBay.material.opacity = hubBayFade.value * (0.62 + 0.26 * Math.sin(t * 2.2));
  hubBay.material.color.setHex(isDarkMode ? 0xffffff : 0x18181b);
}

// Module whose slot sits nearest the middle of the assembly
function hubCentreRecord(records) {
  return records.reduce((best, record) => {
    const d = hubLayout.slots.get(record.id).position.lengthSq();
    return !best || d < best.d ? { record, d } : best;
  }, null)?.record;
}

function renderHubLabels() {
  if (!hubLabelsEl) return;
  hubLabelsEl.innerHTML = '';
  hubLabelEls.clear();
  MODELS.forEach((model) => {
    const el = document.createElement('div');
    el.className = 'hub-label';
    el.innerHTML =
      `<span class="hub-label-name"><span class="hub-label-dot"></span>${model.name}</span>` +
      `<span class="hub-label-detail">${model.detail}</span>`;
    hubLabelsEl.appendChild(el);
    hubLabelEls.set(model.id, el);
  });
}

function updateHubLabelPositions() {
  if ((!hubConnected && !hubTimeline) || !hubLayout) return;
  const rect = renderer.domElement.getBoundingClientRect();
  hubLabelEls.forEach((el, id) => {
    const record = loadedModels.get(id);
    const slot = hubLayout.slots.get(id);
    if (!record?.holder.visible || !slot) return;
    // Anchor on the front bottom edge (or the top of the back edge), expressed in
    // model space so it follows the module's tilt
    const behind = slot.labelBehind;
    hubLabelAnchor
      .set(0, behind ? record.flat.height : 0, (behind ? -0.5 : 0.5) * record.flat.size.z)
      .sub(record.flat.rootPosition);
    record.root.localToWorld(hubLabelAnchor);
    hubLabelAnchor.project(camera);
    const x = rect.left + (hubLabelAnchor.x * 0.5 + 0.5) * rect.width;
    const y = rect.top + (-hubLabelAnchor.y * 0.5 + 0.5) * rect.height;
    const shift = behind ? 'calc(-100% - 10px)' : '10px';
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, ${shift})`;
  });
  if (hubEmptyEl && hubBay.visible) {
    hubLabelAnchor.set(0, 0, hubLayout.bay.z).project(camera);
    const x = rect.left + (hubLabelAnchor.x * 0.5 + 0.5) * rect.width;
    const y = rect.top + (-hubLabelAnchor.y * 0.5 + 0.5) * rect.height;
    hubEmptyEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
  }
}

const HUB_CHIP_ICON =
  '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1.5v7M1.5 5h7" /></svg>';

function renderHubTray() {
  if (!hubTrayEl) return;
  hubTrayEl.innerHTML = '<span class="hub-tray-label">USB</span>';
  hubChipEls.clear();
  MODELS.forEach((model) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hub-chip';
    btn.innerHTML =
      '<span class="hub-chip-dot" aria-hidden="true"></span>' +
      `<span class="hub-chip-name">${model.name}</span>` +
      `<span class="hub-chip-icon">${HUB_CHIP_ICON}</span>`;
    btn.addEventListener('click', () => {
      triggerHaptic(5);
      setHubModuleAttached(model.id, !hubAttachedIds.has(model.id));
    });
    hubTrayEl.appendChild(btn);
    hubChipEls.set(model.id, btn);
  });
  syncHubAttachUI();
}

function syncHubAttachUI() {
  hubChipEls.forEach((btn, id) => {
    const attached = hubAttachedIds.has(id);
    const name = MODELS.find((model) => model.id === id)?.name || id;
    btn.classList.toggle('attached', attached);
    btn.setAttribute('aria-pressed', attached ? 'true' : 'false');
    btn.disabled = !loadedModels.has(id);
    btn.title = `${attached ? 'Unplug' : 'Plug in'} ${name}`;
  });
  hubLabelEls.forEach((el, id) => {
    el.classList.toggle('detached', !hubAttachedIds.has(id));
  });
  updateHubToggleUI();
}

function updateHubToggleUI() {
  if (!hubToggleBtn) return;
  const count = hubRecords().length;
  hubToggleBtn.classList.toggle('connected', hubConnected);
  hubToggleBtn.setAttribute('aria-pressed', hubConnected ? 'true' : 'false');
  hubToggleBtn.setAttribute(
    'aria-label',
    hubConnected ? 'Simulate Raspberry Pi disconnect' : 'Simulate Raspberry Pi connect',
  );
  if (hubToggleStatusEl) {
    hubToggleStatusEl.textContent = !hubConnected
      ? 'Disconnected'
      : count
        ? `Connected · ${count} module${count === 1 ? '' : 's'}`
        : 'Connected · No modules';
  }
  if (hubToggleActionEl) {
    hubToggleActionEl.textContent = hubConnected ? 'Disconnect' : 'Connect';
  }
}

function killHubTweens(record) {
  gsap.killTweensOf(record.holder.position);
  gsap.killTweensOf(record.holder.scale);
  gsap.killTweensOf(record.root.position);
  gsap.killTweensOf(record.root.rotation);
}

// Direction a module slides along the table to reach its slot, pointing away
// from the module it snaps onto
function hubJoinDirection(slot, anchorSlot) {
  const dx = slot.position.x - anchorSlot.position.x;
  const dz = slot.position.z - anchorSlot.position.z;
  if (Math.abs(dx) >= Math.abs(dz) && Math.abs(dx) > 1e-6) {
    return new THREE.Vector3(Math.sign(dx), 0, 0);
  }
  return new THREE.Vector3(0, 0, Math.sign(dz) || 1);
}

// Whether a slot has modules to its left and right in the same row
function hubRowNeighbours(id, layout) {
  const slot = layout.slots.get(id);
  let left = false;
  let right = false;
  layout.slots.forEach((other, otherId) => {
    if (otherId === id || Math.abs(other.position.z - slot.position.z) > 1e-6) return;
    if (other.position.x < slot.position.x) left = true;
    else right = true;
  });
  return { left, right };
}

// Direction a module is plugged in from or pulled out toward: out the open end
// of its row, or straight out of the row (away from any other row) when it
// sits between two neighbours
function hubPlugDirection(id, layout) {
  const { left, right } = hubRowNeighbours(id, layout);
  if (left !== right) return new THREE.Vector3(left ? 1 : -1, 0, 0);
  return new THREE.Vector3(0, 0, layout.slots.get(id).labelBehind ? -1 : 1);
}

// Return unplugged modules to their floating pose, hidden, so a later plug-in
// or disconnect starts from a clean state even if their animation was cut short
function stowDetachedHubRecords() {
  loadedModels.forEach((record) => {
    // A module still crumbling away stows itself once its dust has settled
    if (hubAttachedIds.has(record.id) || record.snap) return;
    // Outside the hub the module in focus is the one on show
    if (record.id === currentModelId && !hubConnected) return;
    stowHubRecord(record);
  });
}

function stowHubRecord(record) {
  killHubTweens(record);
  record.holder.visible = false;
  record.holder.position.set(0, 0, 0);
  record.holder.scale.set(1, 1, 1);
  record.root.position.copy(record.baseRootPosition);
  record.root.rotation.set(record.baseRootRotX, 0, record.baseRootRotZ);
  if (record.hubShadow) {
    gsap.killTweensOf(record.hubShadowFade);
    record.hubShadowFade.value = 0;
    record.hubShadow.visible = false;
  }
}

// ---------------------------------------------------------------------------
// Disintegration ("snap") for modules unplugged from the hub
// ---------------------------------------------------------------------------

const SNAP_DISSOLVE_S = 1.4;
const SNAP_DUST_LIFE_S = 1.7;
const SNAP_DUST_COUNT = 9000;
const SNAP_ASH = new THREE.Color(0.16, 0.15, 0.14);

const DISSOLVE_FRAGMENT_PARS = /* glsl */ `
uniform float uDissolve;
uniform vec3 uDissolveOrigin;
uniform vec3 uDissolveDir;
uniform float uDissolveSpan;
varying vec3 vDissolveWorld;

float dissolveHash( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}

float dissolveValueNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix(
      mix( dissolveHash( i ), dissolveHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),
      mix( dissolveHash( i + vec3( 0.0, 1.0, 0.0 ) ), dissolveHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ),
      f.y
    ),
    mix(
      mix( dissolveHash( i + vec3( 0.0, 0.0, 1.0 ) ), dissolveHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),
      mix( dissolveHash( i + vec3( 0.0, 1.0, 1.0 ) ), dissolveHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ),
      f.y
    ),
    f.z
  );
}
`;

// Discards the surface behind a ragged front sweeping across the module (grains
// of a few millimetres), and chars the fragments just ahead of it
const DISSOLVE_FRAGMENT_MAIN = /* glsl */ `
float dissolveEdge = 0.0;
if ( uDissolve > 0.0 ) {
  float dissolveFront = clamp( dot( vDissolveWorld - uDissolveOrigin, uDissolveDir ) / uDissolveSpan, 0.0, 1.0 );
  float dissolveGrain = dissolveValueNoise( vDissolveWorld * 420.0 ) * 0.65 + dissolveValueNoise( vDissolveWorld * 1130.0 ) * 0.35;
  float dissolveLevel = dissolveFront * 0.72 + dissolveGrain * 0.28;
  if ( dissolveLevel < uDissolve ) discard;
  dissolveEdge = 1.0 - smoothstep( 0.0, 0.04, dissolveLevel - uDissolve );
}
`;

const dissolvePatched = new WeakSet();

// Patch every material (and a shadow depth material) on a module so it can be
// dissolved by driving its shared uniforms. Done once at load so the snap itself
// never waits on a shader compile.
function installDissolve(root) {
  const uniforms = {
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
    if (!object.material) return;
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

// Dust grains spread over the module's surfaces by area, cached in root space.
// Colours are read when snapping so they follow the filament customiser.
function sampleRecordDust(record) {
  if (record.dustSamples) return record.dustSamples;
  const { root } = record;
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();

  const sources = [];
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry?.attributes.position) return;
    if (!isVisibleWithin(object, root)) return;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!material || material.visible === false || material.opacity < 0.05) return;
    const sampler = new MeshSurfaceSampler(object).build();
    const { distribution } = sampler;
    if (!distribution?.length) return;
    const scale = object.matrixWorld.getMaxScaleOnAxis();
    const area = distribution[distribution.length - 1] * scale * scale;
    if (area > 0) sources.push({ object, material, sampler, area });
  });
  const totalArea = sources.reduce((sum, source) => sum + source.area, 0);

  const positions = [];
  const normals = [];
  const sourceIndex = [];
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const toRootFromMesh = new THREE.Matrix4();
  sources.forEach((source, index) => {
    const count = Math.round((SNAP_DUST_COUNT * source.area) / totalArea);
    toRootFromMesh.multiplyMatrices(toRoot, source.object.matrixWorld);
    for (let i = 0; i < count; i++) {
      source.sampler.sample(point, normal);
      point.applyMatrix4(toRootFromMesh);
      normal.transformDirection(toRootFromMesh);
      positions.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
      sourceIndex.push(index);
    }
  });

  record.dustSamples = {
    count: sourceIndex.length,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    sourceIndex: new Uint16Array(sourceIndex),
    materials: sources.map((source) => source.material),
  };
  return record.dustSamples;
}

// Sample hub modules ahead of time so the first snap does not stall
function prewarmHubDust(records) {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
  records.forEach((record, i) => {
    idle(() => setTimeout(() => sampleRecordDust(record), i * 60));
  });
}

const DUST_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uDuration;
uniform vec3 uWind;
uniform float uSize;
uniform float uPixelScale;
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
  gl_PointSize = alive * uSize * ( 1.0 - t * 0.55 ) * uPixelScale / -mvPosition.z;
  vColor = mix( aColor, uAsh, smoothstep( 0.0, 0.5, t ) );
  vAlpha = alive * ( 1.0 - smoothstep( 0.35, 1.0, t ) );
}
`;

const DUST_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = dot( c, c );
  if ( vAlpha <= 0.0 || d > 0.25 ) discard;
  gl_FragColor = vec4( vColor, vAlpha * smoothstep( 0.25, 0.1, d ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function createDustCloud(record, origin, sweep, span, wind) {
  const samples = sampleRecordDust(record);
  const { count } = samples;
  const matrix = record.root.matrixWorld;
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

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDuration: { value: SNAP_DISSOLVE_S },
      uWind: { value: wind },
      uSize: { value: 0.001 },
      uPixelScale: {
        value: renderer.domElement.height / (2 * Math.tan((camera.fov * DEG2RAD) / 2)),
      },
      uAsh: { value: SNAP_ASH },
    },
    vertexShader: DUST_VERTEX,
    fragmentShader: DUST_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 5;
  points.raycast = () => {};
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
}

function cancelHubSnap(record) {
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
function snapHubModule(record, outward, { reverse = false } = {}) {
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
    const speed = 1.6;
    timeline.progress(1, true).timeScale(speed).reverse();
    timeline.paused(false);
    playDustSound(SNAP_DISSOLVE_S, outward.x * 0.35);
    return total / speed;
  }
  playDustSound(SNAP_DISSOLVE_S, outward.x * 0.35);
  return SNAP_DISSOLVE_S;
}

// Simulated USB attach / detach while the hub is connected: the joined modules
// slide to their new slots and the plugged module snaps on or pulls away
function setHubModuleAttached(id, attached) {
  const record = loadedModels.get(id);
  if (!hubConnected || !hubLayout || !record) return;
  if (attached === hubAttachedIds.has(id)) return;

  if (hubTimeline) {
    hubTimeline.kill();
    hubTimeline = null;
  }
  cancelAllGestures();
  setHovered(null);
  hideTooltip();
  // Plugging a module back in mid-snap pulls it back together
  if (attached) cancelHubSnap(record);
  stowDetachedHubRecords();

  const previousLayout = hubLayout;
  if (attached) hubAttachedIds.add(id);
  else hubAttachedIds.delete(id);
  hubLayout = computeHubLayout();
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
  interactiveMeshes = records.flatMap((entry) => entry.interactiveMeshes);
  syncHubAttachUI();

  // Light and shadow the larger of the two assemblies until the move settles
  const lightLayout =
    previousLayout.maxDim > hubLayout.maxDim ? previousLayout : hubLayout;
  positionLightsAndShadows(lightLayout.size, lightLayout.maxDim, 0);

  hubTimeline = gsap.timeline({
    onComplete: () => {
      hubTimeline = null;
      stowDetachedHubRecords();
      positionLightsAndShadows(hubLayout.size, hubLayout.maxDim, 0);
    },
  });

  // An unplugged module crumbles to dust before the rest close the gap; a
  // plugged one waits for its gap to open
  const shiftAt = attached
    ? 0
    : snapHubModule(record, hubPlugDirection(id, previousLayout));
  const shiftDuration = 0.55;
  // Unplugging from mid-row leaves a gap whose two sides pull together and
  // snap on magnetically; otherwise the row just recentres
  const { left, right } = attached ? {} : hubRowNeighbours(id, previousLayout);
  const closesGap = left && right;
  const shiftEase = closesGap ? 'power3.in' : 'power3.inOut';

  // Everything still plugged in slides to its new slot and settles onto the table
  records.forEach((entry) => {
    if (entry === record) return;
    const slot = hubLayout.slots.get(entry.id);
    const rest = hubRestPose(entry);
    killHubTweens(entry);
    entry.holder.visible = true;
    placeHubShadow(entry, slot);
    gsap.killTweensOf(entry.hubShadowFade);
    entry.hubShadow.position.copy(entry.holder.position).setY(0.0002);
    const { x, z } = slot.position;
    hubTimeline.to(entry.holder.position, { x, y: 0, z, duration: shiftDuration, ease: shiftEase }, shiftAt);
    hubTimeline.to(entry.holder.scale, { x: 1, y: 1, z: 1, duration: 0.2 }, shiftAt);
    hubTimeline.to(entry.root.rotation, { x: rest.angle, z: 0, duration: shiftDuration, ease: 'power3.inOut' }, shiftAt);
    hubTimeline.to(entry.root.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: shiftDuration, ease: 'power3.inOut' }, shiftAt);
    hubTimeline.to(entry.hubShadowFade, { value: 1, duration: 0.25 }, shiftAt);
  });

  if (closesGap) {
    hubTimeline.call(() => {
      playUiClickSound('toggle', true);
      triggerHaptic(6);
    }, null, shiftAt + shiftDuration - 0.02);
  }
  if (hubLayout.empty) {
    hubTimeline.call(() => setHubEmptyShown(true), null, shiftAt);
  }

  if (attached) {
    const { holder, root } = record;
    const slot = hubLayout.slots.get(id);
    const dir = hubPlugDirection(id, hubLayout);
    const { x, z } = slot.position;
    const rest = hubRestPose(record);
    snapRecordToAssembled(record);
    holder.rotation.set(0, 0, 0);
    root.rotation.set(rest.angle, 0, 0);
    root.position.copy(rest.position);
    holder.visible = true;
    holder.position.copy(slot.position).addScaledVector(dir, HUB_SLIDE_M);
    holder.scale.setScalar(0.001);
    placeHubShadow(record, slot);
    record.hubShadowFade.value = 0;

    // Hold off until its slot has opened, or it cuts through the neighbours that
    // are still sliding aside (a mid-row module overlaps them front to back)
    const at = records.length > 1 ? shiftAt + shiftDuration - 0.05 : 0.15;
    const contact = at + HUB_JOIN_DURATION;
    hubTimeline.to(holder.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power2.out' }, at);
    hubTimeline.to(record.hubShadowFade, { value: 1, duration: 0.25 }, at + 0.05);
    hubTimeline.to(holder.position, { x, z, duration: HUB_JOIN_DURATION, ease: 'power3.in' }, at);
    hubTimeline.to(holder.position, {
      x: x + dir.x * 0.0012,
      z: z + dir.z * 0.0012,
      duration: 0.05,
      ease: 'power1.out',
    }, contact);
    hubTimeline.to(holder.position, { x, z, duration: 0.12, ease: 'power2.in' }, contact + 0.05);
    hubTimeline.call(() => {
      playUiClickSound('toggle', true);
      triggerHaptic(6);
    }, null, contact - 0.02);
    hubLabelEls.get(id)?.style.setProperty('--delay', `${Math.round(contact * 1000)}ms`);
  }

  const table = hubTableScale(hubLayout);
  gsap.killTweensOf(hubTable.scale);
  hubTimeline.to(hubTable.scale, { x: table.x, y: table.y, duration: 0.6, ease: 'power2.inOut' }, shiftAt);

  // Reframe the resized assembly, keeping the chosen view
  const view = currentCameraPreset === 'custom' ? 'hero' : currentCameraPreset;
  const cameraState = computeHubCameraState(view);
  controls.maxDistance = Math.max(hubSavedMaxDistance ?? 0, cameraState.distance * 2.5);
  updateCameraPresetUI(view);
  hubTimeline.call(() => tweenCameraTo(cameraState, 0.8), null, shiftAt);
}

function enterHubView(current) {
  if (current.isExploded || (current.explodeProgress || 0) > 0.005) {
    if (layerCalloutsEl) layerCalloutsEl.classList.remove('visible');
    highlightExplodedLayer(null);
    setRecordExploded(current, false, true);
  }
  preExplodeCameraState = null;
  if (infoPaneOpen) setInfoPaneOpen(false);
  closeAllColorArcs();
  setColorDropdownOpen(false);

  // Only modules the Pi reports join the assembly. The one on screen may not be
  // among them: it crumbles away and focus moves to the module nearest the
  // middle, which drops onto the table for the rest to join.
  hubLayout = computeHubLayout();
  const records = hubRecords();
  const departing = records.includes(current) ? null : current;
  const anchor = departing ? hubCentreRecord(records) : current;
  if (departing && anchor) activateModelRecord(anchor);
  syncHubAttachUI();
  interactiveMeshes = records.flatMap((record) => record.interactiveMeshes);
  prewarmHubDust(records);
  positionLightsAndShadows(hubLayout.size, hubLayout.maxDim, 0);
  contactShadow.visible = false;
  layHubTable();

  const cameraState = computeHubCameraState('hero');
  if (hubSavedMaxDistance === null) hubSavedMaxDistance = controls.maxDistance;
  controls.maxDistance = Math.max(hubSavedMaxDistance, cameraState.distance * 2.5);
  updateCameraPresetUI('hero');
  tweenCameraTo(cameraState, 0.9);

  playUiClickSound('drawer', true);
  hubTimeline = gsap.timeline({
    onComplete: () => {
      hubTimeline = null;
      stowDetachedHubRecords();
    },
  });
  hubTimeline.to(hubTable.material, { opacity: isDarkMode ? 0.62 : 0.55, duration: 0.6 }, 0);

  if (departing) snapHubModule(departing, new THREE.Vector3(1, 0, 0));
  if (!anchor) {
    // Pi detected but nothing plugged in: show the empty bay waiting for one
    hubTimeline.call(() => setHubEmptyShown(true), null, SNAP_DISSOLVE_S * 0.8);
    return;
  }

  const anchorSlot = hubLayout.slots.get(anchor.id);
  // A module dropping in waits for the departing one to crumble out of its way
  const settleDuration = departing ? SNAP_DISSOLVE_S + 0.4 : 0.8;
  records.forEach((record) => {
    killHubTweens(record);
    record.holder.rotation.set(0, 0, 0);
    placeHubShadow(record, hubLayout.slots.get(record.id));
  });
  const { x: ax, y: ay, z: az } = anchorSlot.position;
  const rest = hubRestPose(anchor);
  anchor.holder.visible = true;
  if (anchor === current) {
    // The focused module settles flat onto the table in its slot
    hubTimeline.to(anchor.holder.position, { x: ax, y: ay, z: az, duration: settleDuration, ease: 'power3.inOut' }, 0);
    hubTimeline.to(anchor.holder.scale, { x: 1, y: 1, z: 1, duration: 0.4 }, 0);
    hubTimeline.to(anchor.root.rotation, { x: rest.angle, z: 0, duration: settleDuration, ease: 'power3.inOut' }, 0);
    hubTimeline.to(anchor.root.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: settleDuration, ease: 'power3.inOut' }, 0);
  } else {
    // A module that is on the Pi drops into the middle slot instead
    const appearAt = settleDuration - 0.5;
    snapRecordToAssembled(anchor);
    anchor.root.rotation.set(rest.angle, 0, 0);
    anchor.root.position.copy(rest.position);
    anchor.holder.position.set(ax, ay + 0.03, az);
    anchor.holder.scale.setScalar(0.001);
    anchor.hubShadowFade.value = 0;
    hubTimeline.to(anchor.holder.scale, { x: 1, y: 1, z: 1, duration: 0.25, ease: 'power2.out' }, appearAt);
    hubTimeline.to(anchor.holder.position, { y: ay, duration: settleDuration - appearAt, ease: 'power2.in' }, appearAt);
  }
  hubTimeline.to(anchor.hubShadowFade, { value: 1, duration: 0.35, ease: 'power2.out' }, settleDuration - 0.3);
  hubTimeline.call(() => {
    playUiClickSound('toggle', false);
    triggerHaptic(5);
  }, null, settleDuration - 0.04);
  hubLabelEls.get(anchor.id)?.style.setProperty('--delay', `${Math.round(settleDuration * 1000)}ms`);

  // The rest slide in along the table one by one, nearest first, and snap on
  const joiners = records
    .filter((record) => record !== anchor)
    .sort((a, b) => {
      const pa = hubLayout.slots.get(a.id).position;
      const pb = hubLayout.slots.get(b.id).position;
      return pa.distanceTo(anchorSlot.position) - pb.distanceTo(anchorSlot.position);
    });

  joiners.forEach((record, i) => {
    const { holder, root } = record;
    const slot = hubLayout.slots.get(record.id);
    const dir = hubJoinDirection(slot, anchorSlot);
    const { x, z } = slot.position;
    const rest = hubRestPose(record);

    snapRecordToAssembled(record);
    root.rotation.set(rest.angle, 0, 0);
    root.position.copy(rest.position);
    holder.visible = true;
    holder.position.copy(slot.position).addScaledVector(dir, HUB_SLIDE_M);
    holder.scale.setScalar(0.001);
    record.hubShadowFade.value = 0;

    const at = settleDuration - 0.2 + i * HUB_JOIN_STAGGER;
    const contact = at + HUB_JOIN_DURATION;
    hubTimeline.to(holder.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power2.out' }, at);
    hubTimeline.to(record.hubShadowFade, { value: 1, duration: 0.25 }, at + 0.05);
    // Accelerate into the neighbour like it is being pulled by the magnets...
    hubTimeline.to(holder.position, { x, z, duration: HUB_JOIN_DURATION, ease: 'power3.in' }, at);
    // ...then a tiny recoil off the contact face
    hubTimeline.to(holder.position, {
      x: x + dir.x * 0.0012,
      z: z + dir.z * 0.0012,
      duration: 0.05,
      ease: 'power1.out',
    }, contact);
    hubTimeline.to(holder.position, { x, z, duration: 0.12, ease: 'power2.in' }, contact + 0.05);
    hubTimeline.call(() => {
      playUiClickSound('toggle', true);
      triggerHaptic(6);
    }, null, contact - 0.02);
    hubLabelEls.get(record.id)?.style.setProperty('--delay', `${Math.round(contact * 1000)}ms`);
  });
}

function exitHubView(current) {
  const records = hubRecords();
  interactiveMeshes = current.interactiveMeshes;
  playUiClickSound('drawer', false);

  // The focused module is off the Pi when the hub is empty; it re-forms from
  // dust instead of lifting off the table
  const restoring = !hubAttachedIds.has(current.id);
  const anchorSlot = hubLayout.slots.get(current.id) || { position: new THREE.Vector3() };
  setHubEmptyShown(false);
  if (restoring) {
    cancelHubSnap(current);
    stowHubRecord(current);
  }
  hubTimeline = gsap.timeline({
    onComplete: () => {
      hubTimeline = null;
      records.forEach((record) => {
        if (record.hubShadow) record.hubShadow.visible = false;
        if (record === current) return;
        record.holder.visible = false;
        record.holder.position.set(0, 0, 0);
        record.holder.scale.set(1, 1, 1);
        record.root.position.copy(record.baseRootPosition);
        record.root.rotation.set(record.baseRootRotX, 0, record.baseRootRotZ);
      });
      hubTable.visible = false;
      if (hubSavedMaxDistance !== null) controls.maxDistance = hubSavedMaxDistance;
      hubSavedMaxDistance = null;
      hubLayout = null;
    },
  });

  // Pull the others off the magnets, furthest first
  const leavers = records
    .filter((record) => record !== current && record.holder.visible)
    .sort((a, b) => {
      const pa = hubLayout.slots.get(a.id).position;
      const pb = hubLayout.slots.get(b.id).position;
      return pb.distanceTo(anchorSlot.position) - pa.distanceTo(anchorSlot.position);
    });

  leavers.forEach((record, i) => {
    const { holder } = record;
    const slot = hubLayout.slots.get(record.id);
    const dir = hubJoinDirection(slot, anchorSlot);
    const at = i * 0.1;
    killHubTweens(record);
    hubTimeline.to(holder.position, {
      x: holder.position.x + dir.x * HUB_SLIDE_M,
      z: holder.position.z + dir.z * HUB_SLIDE_M,
      duration: 0.4,
      ease: 'power2.out',
    }, at);
    hubTimeline.to(holder.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.2, ease: 'power2.in' }, at + 0.2);
    if (record.hubShadowFade) {
      hubTimeline.to(record.hubShadowFade, { value: 0, duration: 0.25 }, at + 0.15);
    }
  });

  // Then lift the focused module off the table and back into its floating pose
  const liftAt = leavers.length ? (leavers.length - 1) * 0.1 + 0.3 : 0;
  const liftDuration = 0.8;
  const base = current.baseRootPosition;
  if (restoring) {
    hubTimeline.call(() => {
      current.holder.visible = true;
      snapHubModule(current, new THREE.Vector3(1, 0, 0), { reverse: true });
    }, null, liftAt);
  } else {
    killHubTweens(current);
    hubTimeline.to(current.holder.position, { x: 0, y: 0, z: 0, duration: liftDuration, ease: 'power3.inOut' }, liftAt);
    hubTimeline.to(current.holder.scale, { x: 1, y: 1, z: 1, duration: 0.3 }, liftAt);
    hubTimeline.to(current.root.rotation, { x: current.baseRootRotX, z: current.baseRootRotZ, duration: liftDuration, ease: 'power3.inOut' }, liftAt);
    hubTimeline.to(current.root.position, { x: base.x, y: base.y, z: base.z, duration: liftDuration, ease: 'power3.inOut' }, liftAt);
    if (current.hubShadowFade) {
      hubTimeline.to(current.hubShadowFade, { value: 0, duration: 0.25 }, liftAt);
    }
  }
  hubTimeline.to(hubTable.material, { opacity: 0, duration: 0.5 }, liftAt);
  hubTimeline.call(() => {
    positionLightsAndShadows(current.size, current.maxDim);
    singleShadowFade.value = 0;
    contactShadow.visible = true;
  }, null, liftAt + 0.2);
  hubTimeline.to(singleShadowFade, { value: 1, duration: liftDuration - 0.2 }, liftAt + 0.2);

  updateCameraPresetUI('hero');
  hubTimeline.call(() => {
    tweenCameraTo(computeCameraPresetState('hero', current.size, false), 0.96);
  }, null, Math.max(0, liftAt - 0.15));
  updateExplodeButtonUI(current);
  updateColorPickerUI();
}

function setHubConnected(connected) {
  const next = Boolean(connected);
  if (next === hubConnected) return;
  const current = loadedModels.get(currentModelId);
  if (!current) return;

  if (activeTransitionTween) {
    // Finish any module carousel slide so every holder is at rest
    activeTransitionTween.progress(1);
    activeTransitionTween?.kill();
    activeTransitionTween = null;
  }
  if (hubTimeline) {
    hubTimeline.kill();
    hubTimeline = null;
  }
  stowDetachedHubRecords();
  if (!next && !hubLayout) return;

  cancelAllGestures();
  setHovered(null);
  hideTooltip();

  hubConnected = next;
  document.body.classList.toggle('hub-mode', hubConnected);
  updateHubToggleUI();

  if (hubConnected) {
    enterHubView(current);
  } else {
    exitHubView(current);
  }
}

function relayoutHub() {
  if (!hubConnected || hubTimeline || !hubLayout) return;
  const next = computeHubLayout();
  if (next.cols === hubLayout.cols) return;

  // Orientation flipped between a row and a grid: snap modules into the new slots
  hubLayout = next;
  hubRecords().forEach((record) => {
    const slot = hubLayout.slots.get(record.id);
    record.holder.position.copy(slot.position);
    placeHubShadow(record, slot);
  });
  layHubTable();
  positionLightsAndShadows(hubLayout.size, hubLayout.maxDim, 0);
  setCameraPreset(currentCameraPreset === 'custom' ? 'hero' : currentCameraPreset, false);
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
// Physical-Modeling Studio Acoustic Synthesizer
// ---------------------------------------------------------------------------

let audioCtx = null;
let masterBus = null;
let whiteNoiseBuffer = null;
let pinkNoiseBuffer = null;
let brownNoiseBuffer = null;

function buildNoiseBuffers(ctx) {
  const sampleRate = ctx.sampleRate;
  const durationSec = 0.45;
  const length = Math.floor(sampleRate * durationSec);

  whiteNoiseBuffer = ctx.createBuffer(1, length, sampleRate);
  pinkNoiseBuffer = ctx.createBuffer(1, length, sampleRate);
  brownNoiseBuffer = ctx.createBuffer(1, length, sampleRate);

  const white = whiteNoiseBuffer.getChannelData(0);
  const pink = pinkNoiseBuffer.getChannelData(0);
  const brown = brownNoiseBuffer.getChannelData(0);

  // Paul Kellet 1/f pink noise filter state + leaky integrator for brown noise
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let lastBrown = 0;

  for (let i = 0; i < length; i += 1) {
    const w = Math.random() * 2 - 1;
    white[i] = w;

    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.19;
    b6 = w * 0.115926;

    lastBrown = (lastBrown + 0.025 * w) / 1.025;
    brown[i] = THREE.MathUtils.clamp(lastBrown * 3.2, -1, 1);
  }
}

function createEnclosureImpulseBuffer(ctx) {
  const sampleRate = ctx.sampleRate;
  const duration = 0.058; // 58ms close-mic PLA enclosure + studio desk early reflections
  const length = Math.floor(sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);

  // Discrete early reflections (internal PLA cavity walls + FR4 plate + wooden desk bounce)
  const taps = [
    { timeMs: 0.9, gainL: 0.52, gainR: 0.46 },
    { timeMs: 2.1, gainL: -0.34, gainR: -0.38 },
    { timeMs: 3.8, gainL: 0.28, gainR: 0.22 },
    { timeMs: 6.4, gainL: -0.19, gainR: 0.24 },
    { timeMs: 10.2, gainL: 0.15, gainR: -0.16 },
    { timeMs: 15.8, gainL: 0.11, gainR: 0.12 },
    { timeMs: 23.5, gainL: -0.07, gainR: -0.08 },
    { timeMs: 34.0, gainL: 0.04, gainR: 0.05 },
  ];

  taps.forEach(({ timeMs, gainL, gainR }) => {
    const idx = Math.floor((timeMs / 1000) * sampleRate);
    if (idx < length) {
      left[idx] += gainL;
      right[idx] += gainR;
    }
  });

  // Warm damped micro-room tail
  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / length;
    const env = Math.pow(1 - t, 3.4) * 0.14;
    const nL = (Math.random() * 2 - 1) * env;
    const nR = (Math.random() * 2 - 1) * env;
    lpL = lpL * 0.68 + nL * 0.32;
    lpR = lpR * 0.68 + nR * 0.32;
    left[i] += lpL;
    right[i] += lpR;
  }

  return impulse;
}

function ensureAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  if (!whiteNoiseBuffer && audioCtx) {
    buildNoiseBuffers(audioCtx);
  }
  if (!masterBus && audioCtx) {
    const input = audioCtx.createGain();
    input.gain.value = 1.0;

    // Sub-bass DC / rumble blocker
    const highpass = audioCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 32;
    highpass.Q.value = 0.707;

    // Subtle woody body warmth around 210 Hz
    const bodyWarmth = audioCtx.createBiquadFilter();
    bodyWarmth.type = 'peaking';
    bodyWarmth.frequency.value = 210;
    bodyWarmth.Q.value = 1.1;
    bodyWarmth.gain.value = 2.2;

    // Dry signal path
    const dryGain = audioCtx.createGain();
    dryGain.gain.value = 0.88;

    // Close-mic enclosure & desk reflection path
    const convolver = audioCtx.createConvolver();
    convolver.buffer = createEnclosureImpulseBuffer(audioCtx);
    const wetFilter = audioCtx.createBiquadFilter();
    wetFilter.type = 'lowpass';
    wetFilter.frequency.value = 3400;
    const wetGain = audioCtx.createGain();
    wetGain.gain.value = 0.24;

    // Studio compressor / peak limiter so rapid clicks & chords never clip
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -11;
    compressor.knee.value = 10;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.0015;
    compressor.release.value = 0.075;

    const masterOut = audioCtx.createGain();
    masterOut.gain.value = 1.08;

    input.connect(highpass);
    highpass.connect(bodyWarmth);

    bodyWarmth.connect(dryGain);
    dryGain.connect(compressor);

    bodyWarmth.connect(convolver);
    convolver.connect(wetFilter);
    wetFilter.connect(wetGain);
    wetGain.connect(compressor);

    compressor.connect(masterOut);
    masterOut.connect(audioCtx.destination);

    masterBus = input;
  }
  return audioCtx;
}

function getControlPan(node, definition) {
  if (node && node.position) {
    // Map local X coordinate (~ -0.045m .. +0.045m) to subtle stereo pan (-0.28 .. +0.28)
    return THREE.MathUtils.clamp(node.position.x * 5.2, -0.28, 0.28);
  }
  const match = definition?.name?.match(/(\d+)$/);
  if (match) {
    const idx = Number.parseInt(match[1], 10);
    return (((idx - 1) % 4) - 1.5) * 0.12;
  }
  return 0;
}

function createVoiceTarget(ctx, pan = 0) {
  const dest = masterBus || ctx.destination;
  if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.005) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = THREE.MathUtils.clamp(pan, -1, 1);
    panner.connect(dest);
    return panner;
  }
  return dest;
}

function triggerNoiseBurst(
  ctx,
  dest,
  {
    color = 'pink',
    startTime,
    attack = 0.0006,
    duration = 0.012,
    filterType = 'bandpass',
    freq = 1200,
    endFreq = null,
    q = 2.0,
    peakGain = 0.2,
  },
) {
  const buffer =
    color === 'white'
      ? whiteNoiseBuffer
      : color === 'brown'
        ? brownNoiseBuffer
        : pinkNoiseBuffer;
  if (!buffer) return;

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  const safeStartFreq = Math.max(24, Math.min(freq, ctx.sampleRate * 0.45));
  filter.frequency.setValueAtTime(safeStartFreq, startTime);
  if (endFreq && endFreq !== freq) {
    const safeEndFreq = Math.max(24, Math.min(endFreq, ctx.sampleRate * 0.45));
    filter.frequency.exponentialRampToValueAtTime(safeEndFreq, startTime + duration);
  }
  filter.Q.setValueAtTime(q, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.00001, startTime);
  gain.gain.linearRampToValueAtTime(
    Math.max(0.0001, peakGain),
    startTime + Math.min(attack, duration * 0.45),
  );
  gain.gain.exponentialRampToValueAtTime(0.00001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);

  // Randomize start offset inside noise buffer so every single transient has unique organic grain
  const maxOffset = Math.max(0.01, buffer.duration - duration - 0.02);
  const randomOffset = Math.random() * maxOffset;
  src.start(startTime, randomOffset, duration + 0.004);
  src.stop(startTime + duration + 0.005);
}

function triggerModalResonator(
  ctx,
  dest,
  {
    startTime,
    attack = 0.0007,
    duration = 0.022,
    type = 'sine',
    startFreq = 180,
    endFreq = 75,
    peakGain = 0.2,
  },
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(20, endFreq),
    startTime + duration,
  );

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.00001, startTime);
  gain.gain.linearRampToValueAtTime(
    Math.max(0.0001, peakGain),
    startTime + Math.min(attack, duration * 0.4),
  );
  gain.gain.exponentialRampToValueAtTime(0.00001, startTime + duration);

  osc.connect(gain);
  gain.connect(dest);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.003);
}

function triggerInharmonicPing(
  ctx,
  dest,
  {
    startTime,
    duration = 0.01,
    baseFreq = 3800,
    endFreq = null,
    ratio = 2.74,
    modIndex = 1200,
    peakGain = 0.14,
  },
) {
  const carrier = ctx.createOscillator();
  const modulator = ctx.createOscillator();
  const modGain = ctx.createGain();
  const outGain = ctx.createGain();

  carrier.type = 'sine';
  modulator.type = 'triangle';

  carrier.frequency.setValueAtTime(baseFreq, startTime);
  if (endFreq && endFreq !== baseFreq) {
    carrier.frequency.exponentialRampToValueAtTime(
      Math.max(40, endFreq),
      startTime + duration,
    );
  }

  modulator.frequency.setValueAtTime(baseFreq * ratio, startTime);
  modGain.gain.setValueAtTime(modIndex, startTime);
  modGain.gain.exponentialRampToValueAtTime(1, startTime + duration);

  outGain.gain.setValueAtTime(0.00001, startTime);
  outGain.gain.linearRampToValueAtTime(peakGain, startTime + 0.0004);
  outGain.gain.exponentialRampToValueAtTime(0.00001, startTime + duration);

  modulator.connect(modGain);
  modGain.connect(carrier.frequency);
  carrier.connect(outGain);
  outGain.connect(dest);

  modulator.start(startTime);
  carrier.start(startTime);
  modulator.stop(startTime + duration + 0.002);
  carrier.stop(startTime + duration + 0.002);
}

function playSwitchSound(definition, phase, node = null) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const keyMatch = definition?.name?.match(/(\d+)$/);
  const keyIdx = keyMatch ? Number.parseInt(keyMatch[1], 10) : 1;

  // Natural cavity & plate modal variation across key rows/columns + human micro-variance
  const rowFactor = 1 + (Math.floor((keyIdx - 1) / 4) - 1.5) * 0.014;
  const colFactor = 1 + (((keyIdx - 1) % 4) - 1.5) * 0.016;
  const humanJitter = 0.984 + Math.random() * 0.032;
  const pitchFactor = rowFactor * colFactor * humanJitter;
  const velJitter = 0.92 + Math.random() * 0.16;

  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  const isClicky =
    definition?.switchVariant === 'blue' || definition?.switchFeel === 'clicky';
  const isLinear =
    definition?.switchVariant === 'red' || definition?.switchFeel === 'linear';

  if (isClicky) {
    // -------------------------------------------------------------------------
    // OUTEMU BLUE (CLICKY):
    // 1. Finger-pad keycap contact + POM stem pre-travel slide
    // 2. Crisp two-piece click-jacket snap + copper click-leaf metallic ping
    // 3. Solid bottom-out impact against housing + FR4 plate + PLA case cavity
    // -------------------------------------------------------------------------
    if (phase === 'down') {
      // Stage 1: Initial finger contact on matte resin cap + stem guide entry
      const touchTime = now + 0.0005;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: touchTime,
        attack: 0.0004,
        duration: 0.006,
        freq: 1450 * pitchFactor,
        endFreq: 980 * pitchFactor,
        q: 2.2,
        peakGain: 0.075 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: touchTime,
        duration: 0.007,
        type: 'sine',
        startFreq: 290 * pitchFactor,
        endFreq: 135 * pitchFactor,
        peakGain: 0.045 * velJitter,
      });

      // Stage 2: Click-jacket snap at ~1.7mm actuation point
      const clickTime = now + 0.0165 + Math.random() * 0.0015;
      // Copper leaf + jacket high-frequency metallic/plastic snap
      triggerInharmonicPing(ctx, dest, {
        startTime: clickTime,
        duration: 0.0062,
        baseFreq: 4450 * pitchFactor,
        endFreq: 2650 * pitchFactor,
        ratio: 2.68,
        modIndex: 1850,
        peakGain: 0.21 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: clickTime,
        attack: 0.0003,
        duration: 0.0052,
        freq: 4850 * pitchFactor,
        endFreq: 3400 * pitchFactor,
        q: 5.2,
        peakGain: 0.42 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: clickTime + 0.0004,
        attack: 0.0004,
        duration: 0.0068,
        freq: 2240 * pitchFactor,
        endFreq: 1480 * pitchFactor,
        q: 3.4,
        peakGain: 0.31 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: clickTime,
        duration: 0.0075,
        type: 'triangle',
        startFreq: 3250 * pitchFactor,
        endFreq: 1320 * pitchFactor,
        peakGain: 0.22 * velJitter,
      });
      // Subtle copper leaf ring-out tail
      triggerInharmonicPing(ctx, dest, {
        startTime: clickTime + 0.002,
        duration: 0.018,
        baseFreq: 3780 * pitchFactor,
        endFreq: 3620 * pitchFactor,
        ratio: 3.12,
        modIndex: 420,
        peakGain: 0.028 * velJitter,
      });

      // Stage 3: Bottom-out impact at 3.5mm travel
      const bottomTime = now + 0.039 + Math.random() * 0.002;
      // Deep PLA case hollow cavity mode
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0008,
        duration: 0.036,
        type: 'sine',
        startFreq: 174 * pitchFactor,
        endFreq: 64 * pitchFactor,
        peakGain: 0.31 * velJitter,
      });
      // Boxy resin keycap + FR4 plate mid-body resonance
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0006,
        duration: 0.021,
        type: 'triangle',
        startFreq: 335 * pitchFactor,
        endFreq: 142 * pitchFactor,
        peakGain: 0.17 * velJitter,
      });
      // Stem-to-housing plastic clack transient
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        attack: 0.0005,
        duration: 0.013,
        freq: 1180 * pitchFactor,
        endFreq: 680 * pitchFactor,
        q: 2.0,
        peakGain: 0.25 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: bottomTime,
        attack: 0.0003,
        duration: 0.0045,
        freq: 2650 * pitchFactor,
        q: 3.2,
        peakGain: 0.14 * velJitter,
      });
      // Faint helical spring micro-ping inside housing
      triggerInharmonicPing(ctx, dest, {
        startTime: bottomTime + 0.002,
        duration: 0.028,
        baseFreq: 2190 * pitchFactor,
        ratio: 3.38,
        modIndex: 310,
        peakGain: 0.013 * velJitter,
      });
    } else {
      // Upstroke: Click-jacket reset tick + polycarbonate top-housing return clack
      const resetClickTime = now + 0.0085 + Math.random() * 0.001;
      triggerInharmonicPing(ctx, dest, {
        startTime: resetClickTime,
        duration: 0.0048,
        baseFreq: 4100 * pitchFactor,
        endFreq: 2550 * pitchFactor,
        ratio: 2.55,
        modIndex: 1100,
        peakGain: 0.11 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: resetClickTime,
        attack: 0.0003,
        duration: 0.0042,
        freq: 4350 * pitchFactor,
        q: 5.5,
        peakGain: 0.21 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: resetClickTime,
        attack: 0.0004,
        duration: 0.0055,
        freq: 2100 * pitchFactor,
        q: 3.2,
        peakGain: 0.14 * velJitter,
      });

      const topOutTime = now + 0.027 + Math.random() * 0.0015;
      // Top-housing polycarbonate impact
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0006,
        duration: 0.022,
        type: 'sine',
        startFreq: 232 * pitchFactor,
        endFreq: 96 * pitchFactor,
        peakGain: 0.19 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0005,
        duration: 0.013,
        type: 'triangle',
        startFreq: 440 * pitchFactor,
        endFreq: 195 * pitchFactor,
        peakGain: 0.11 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        attack: 0.0004,
        duration: 0.0095,
        freq: 1480 * pitchFactor,
        endFreq: 960 * pitchFactor,
        q: 2.2,
        peakGain: 0.18 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: topOutTime,
        attack: 0.0003,
        duration: 0.0038,
        freq: 2950 * pitchFactor,
        q: 3.8,
        peakGain: 0.095 * velJitter,
      });
    }
  } else if (isLinear) {
    // -------------------------------------------------------------------------
    // OUTEMU RED (LINEAR):
    // Smooth POM stem rail glide + clean deep bottom-out thock + crisp top-out
    // -------------------------------------------------------------------------
    if (phase === 'down') {
      const glideTime = now + 0.001;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: glideTime,
        attack: 0.003,
        duration: 0.026,
        freq: 980 * pitchFactor,
        endFreq: 1320 * pitchFactor,
        q: 2.6,
        peakGain: 0.055 * velJitter,
      });

      const bottomTime = now + 0.031 + Math.random() * 0.002;
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        duration: 0.038,
        type: 'sine',
        startFreq: 152 * pitchFactor,
        endFreq: 56 * pitchFactor,
        peakGain: 0.36 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        duration: 0.022,
        type: 'triangle',
        startFreq: 290 * pitchFactor,
        endFreq: 118 * pitchFactor,
        peakGain: 0.18 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        duration: 0.013,
        freq: 820 * pitchFactor,
        endFreq: 480 * pitchFactor,
        q: 1.8,
        peakGain: 0.24 * velJitter,
      });
    } else {
      const topOutTime = now + 0.018;
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        duration: 0.022,
        type: 'sine',
        startFreq: 192 * pitchFactor,
        endFreq: 84 * pitchFactor,
        peakGain: 0.2 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        duration: 0.009,
        freq: 1240 * pitchFactor,
        q: 2.1,
        peakGain: 0.15 * velJitter,
      });
    }
  } else {
    // -------------------------------------------------------------------------
    // OUTEMU PURPLE (TACTILE):
    // 1. Soft matte keycap touch + POM stem engaging the tactile leaf ramp
    // 2. Early rounded tactile bump (~0.5mm-1.2mm) with muted leaf deflection
    // 3. Deep, warm, lube-damped "thock" bottom-out against PLA enclosure & FR4
    // -------------------------------------------------------------------------
    if (phase === 'down') {
      // Stage 1: Initial finger pad touch + stem rail friction whisper
      const touchTime = now + 0.0005;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: touchTime,
        attack: 0.001,
        duration: 0.014,
        freq: 1080 * pitchFactor,
        endFreq: 760 * pitchFactor,
        q: 2.2,
        peakGain: 0.068 * velJitter,
      });

      // Stage 2: Early rounded tactile leaf bump (woody/muted step, no click jacket)
      const bumpTime = now + 0.0075 + Math.random() * 0.001;
      triggerModalResonator(ctx, dest, {
        startTime: bumpTime,
        attack: 0.0012,
        duration: 0.013,
        type: 'sine',
        startFreq: 540 * pitchFactor,
        endFreq: 215 * pitchFactor,
        peakGain: 0.16 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: bumpTime + 0.001,
        attack: 0.0008,
        duration: 0.009,
        type: 'triangle',
        startFreq: 1180 * pitchFactor,
        endFreq: 520 * pitchFactor,
        peakGain: 0.075 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bumpTime,
        attack: 0.0008,
        duration: 0.0095,
        freq: 840 * pitchFactor,
        endFreq: 510 * pitchFactor,
        q: 2.1,
        peakGain: 0.15 * velJitter,
      });

      // Stage 3: Deep muted resonant "thock" bottom-out
      const bottomTime = now + 0.034 + Math.random() * 0.002;
      // Primary low-frequency enclosure cavity thock
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0009,
        duration: 0.042,
        type: 'sine',
        startFreq: 142 * pitchFactor,
        endFreq: 52 * pitchFactor,
        peakGain: 0.42 * velJitter,
      });
      // Warm woody mid-low resonance (PBT/resin cap + PLA shell)
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0007,
        duration: 0.025,
        type: 'triangle',
        startFreq: 256 * pitchFactor,
        endFreq: 102 * pitchFactor,
        peakGain: 0.22 * velJitter,
      });
      // Damped FR4 PCB plate knock
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime + 0.0005,
        attack: 0.0005,
        duration: 0.014,
        type: 'sine',
        startFreq: 420 * pitchFactor,
        endFreq: 185 * pitchFactor,
        peakGain: 0.11 * velJitter,
      });
      // Muted pink/brown noise impact transient
      triggerNoiseBurst(ctx, dest, {
        color: 'brown',
        startTime: bottomTime,
        attack: 0.0006,
        duration: 0.018,
        filterType: 'lowpass',
        freq: 520 * pitchFactor,
        q: 1.2,
        peakGain: 0.26 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        attack: 0.0005,
        duration: 0.014,
        freq: 740 * pitchFactor,
        endFreq: 420 * pitchFactor,
        q: 1.7,
        peakGain: 0.24 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        attack: 0.0004,
        duration: 0.007,
        freq: 1480 * pitchFactor,
        q: 2.4,
        peakGain: 0.11 * velJitter,
      });
    } else {
      // Upstroke: Subtle tactile leaf return + warm polycarbonate top-out
      const leafPassTime = now + 0.006;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: leafPassTime,
        attack: 0.0008,
        duration: 0.0065,
        freq: 760 * pitchFactor,
        q: 2.2,
        peakGain: 0.065 * velJitter,
      });

      const topOutTime = now + 0.019 + Math.random() * 0.0015;
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0007,
        duration: 0.025,
        type: 'sine',
        startFreq: 184 * pitchFactor,
        endFreq: 78 * pitchFactor,
        peakGain: 0.23 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0005,
        duration: 0.014,
        type: 'triangle',
        startFreq: 345 * pitchFactor,
        endFreq: 152 * pitchFactor,
        peakGain: 0.12 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        attack: 0.0005,
        duration: 0.011,
        freq: 1120 * pitchFactor,
        endFreq: 680 * pitchFactor,
        q: 2.0,
        peakGain: 0.16 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        attack: 0.0003,
        duration: 0.005,
        freq: 2050 * pitchFactor,
        q: 2.8,
        peakGain: 0.075 * velJitter,
      });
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

function playEncoderDetentSound(definition, stepDir = 1, node = null) {
  const perfNow = performance.now();
  const dtMs = perfNow - lastDetentSoundTime;
  if (dtMs < 14) return;
  lastDetentSoundTime = perfNow;

  triggerHaptic(5);

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const encMatch = definition?.name?.match(/(\d+)$/);
  const encIdx = encMatch ? Number.parseInt(encMatch[1], 10) : 1;

  // Faster rotation slightly brightens & tightens the ratchet detent click
  const speedNorm = THREE.MathUtils.clamp(1 - (dtMs - 16) / 140, 0, 1);
  const dirFactor = stepDir >= 0 ? 1.016 : 0.984;
  const speedPitch = 1 + speedNorm * 0.045;
  const pitchFactor =
    (1 + ((encIdx % 4) - 1.5) * 0.022) *
    dirFactor *
    speedPitch *
    (0.986 + Math.random() * 0.028);
  const gainScale = 1 - speedNorm * 0.18;

  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  // Layer 1: Crisp EC11 spring-leaf metallic detent snap
  const tickTime = now + 0.0008;
  triggerInharmonicPing(ctx, dest, {
    startTime: tickTime,
    duration: 0.0055,
    baseFreq: 2880 * pitchFactor,
    endFreq: 1620 * pitchFactor,
    ratio: 2.46,
    modIndex: 920,
    peakGain: 0.14 * gainScale,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'white',
    startTime: tickTime,
    attack: 0.0003,
    duration: 0.0045,
    freq: 3350 * pitchFactor,
    endFreq: 2150 * pitchFactor,
    q: 4.6,
    peakGain: 0.24 * gainScale,
  });

  // Layer 2: Knurled resin knob cavity resonance
  triggerModalResonator(ctx, dest, {
    startTime: tickTime,
    attack: 0.0005,
    duration: 0.0095,
    type: 'triangle',
    startFreq: 760 * pitchFactor,
    endFreq: 235 * pitchFactor,
    peakGain: 0.21 * gainScale,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: tickTime + 0.0004,
    attack: 0.0004,
    duration: 0.0075,
    freq: 1320 * pitchFactor,
    endFreq: 780 * pitchFactor,
    q: 2.8,
    peakGain: 0.18 * gainScale,
  });

  // Layer 3: Shaft bearing / PCB mount low thud
  triggerModalResonator(ctx, dest, {
    startTime: tickTime + 0.001,
    attack: 0.0006,
    duration: 0.015,
    type: 'sine',
    startFreq: 192 * pitchFactor,
    endFreq: 78 * pitchFactor,
    peakGain: 0.18 * gainScale,
  });

  // Layer 4: Subtle secondary seating micro-tick when turning deliberately
  if (speedNorm < 0.65) {
    const settleTime = tickTime + 0.0065;
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: settleTime,
      attack: 0.0003,
      duration: 0.0038,
      freq: 1950 * pitchFactor,
      q: 3.5,
      peakGain: 0.065 * (1 - speedNorm),
    });
  }
}

let lastPotGrainTime = 0;

function playPotentiometerGrain(definition, angularDelta, node = null) {
  const perfNow = performance.now();
  if (perfNow - lastPotGrainTime < 18) return;
  lastPotGrainTime = perfNow;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  // Normalize angular delta (~0.004 .. 0.12 rad per pointer event)
  const speedNorm = THREE.MathUtils.clamp(Math.abs(angularDelta) / 0.065, 0.08, 1.0);
  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  // Damped silicone grease shear + conductive carbon wiper brush
  const greaseFreq = 310 + speedNorm * 290;
  const wiperFreq = 920 + speedNorm * 580;
  const baseGain = 0.022 + speedNorm * 0.065;

  triggerNoiseBurst(ctx, dest, {
    color: 'brown',
    startTime: now,
    attack: 0.004,
    duration: 0.028,
    filterType: 'bandpass',
    freq: greaseFreq,
    q: 1.8,
    peakGain: baseGain * 1.15,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.003,
    duration: 0.024,
    filterType: 'bandpass',
    freq: wiperFreq,
    q: 2.6,
    peakGain: baseGain * 0.65,
  });
}

let lastEndStopSoundTime = 0;

function playEndStopSound(controlType = 'pot', node = null, definition = null) {
  const perfNow = performance.now();
  if (perfNow - lastEndStopSoundTime < 85) return;
  lastEndStopSoundTime = perfNow;

  triggerHaptic(8);

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  if (controlType === 'fader') {
    // Cushioned felt/rubber bumper + metal fader lever hitting end of 40mm travel slot
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0008,
      duration: 0.028,
      type: 'sine',
      startFreq: 154,
      endFreq: 54,
      peakGain: 0.28,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0005,
      duration: 0.015,
      type: 'triangle',
      startFreq: 340,
      endFreq: 135,
      peakGain: 0.14,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.0005,
      duration: 0.011,
      freq: 820,
      endFreq: 460,
      q: 2.0,
      peakGain: 0.18,
    });
  } else {
    // Potentiometer internal metal stop-tab hitting housing limit at ±150°
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0006,
      duration: 0.024,
      type: 'sine',
      startFreq: 176,
      endFreq: 62,
      peakGain: 0.26,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0004,
      duration: 0.012,
      type: 'triangle',
      startFreq: 480,
      endFreq: 185,
      peakGain: 0.15,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.0004,
      duration: 0.0085,
      freq: 1120,
      endFreq: 640,
      q: 2.4,
      peakGain: 0.17,
    });
  }
}

let lastFaderGrainTime = 0;

function playFaderSlideGrain(speedNorm, node = null, definition = null) {
  const perfNow = performance.now();
  if (perfNow - lastFaderGrainTime < 18) return;
  lastFaderGrainTime = perfNow;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const clamped = THREE.MathUtils.clamp(speedNorm, 0.08, 1.0);
  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  // Dual-band 40mm studio fader: warm felt dust-strip + metallic dual-rail carbon wiper
  const velvetFreq = 540 + clamped * 580;
  const railFreq = 1580 + clamped * 1350;
  const gain = 0.024 + clamped * 0.072;

  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.003,
    duration: 0.028,
    filterType: 'bandpass',
    freq: velvetFreq,
    q: 2.2,
    peakGain: gain,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'white',
    startTime: now,
    attack: 0.003,
    duration: 0.024,
    filterType: 'bandpass',
    freq: railFreq,
    q: 3.4,
    peakGain: gain * (0.28 + clamped * 0.35),
  });
}

function playControlTouchSound(type, phase = 'down', node = null, definition = null) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.0005;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));
  const isDown = phase === 'down';
  const pitch = isDown ? 1.0 : 1.12;
  const gainScale = isDown ? 1.0 : 0.65;

  // Subtle fingertip contact on matte resin knob or aluminum fader cap
  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.0004,
    duration: 0.0065,
    freq: (type === 'fader' ? 1380 : 1120) * pitch,
    endFreq: (type === 'fader' ? 860 : 720) * pitch,
    q: 2.2,
    peakGain: 0.065 * gainScale,
  });
  triggerModalResonator(ctx, dest, {
    startTime: now,
    attack: 0.0006,
    duration: 0.011,
    type: 'sine',
    startFreq: (type === 'fader' ? 240 : 210) * pitch,
    endFreq: 88 * pitch,
    peakGain: 0.055 * gainScale,
  });
}

function playExplodeSound(isExploding) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.002;
  const dest = createVoiceTarget(ctx, 0);

  if (isExploding) {
    // 1. Initial enclosure magnetic latch release click
    triggerModalResonator(ctx, dest, {
      startTime: now,
      duration: 0.022,
      type: 'triangle',
      startFreq: 320,
      endFreq: 110,
      peakGain: 0.16,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      duration: 0.01,
      freq: 1650,
      endFreq: 920,
      q: 2.8,
      peakGain: 0.14,
    });

    // 2. Smooth pneumatic air-cushion expansion sweep
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now + 0.015,
      attack: 0.08,
      duration: 0.48,
      filterType: 'bandpass',
      freq: 320,
      endFreq: 980,
      q: 1.9,
      peakGain: 0.065,
    });

    // 3. Five staggered precision hardware layer separation ticks
    const layerSteps = [0.035, 0.095, 0.16, 0.23, 0.305];
    layerSteps.forEach((delay, idx) => {
      const t = now + delay;
      const p = 1 + idx * 0.11;
      const pan = ((idx % 2 === 0 ? 1 : -1) * 0.16);
      const layerDest = createVoiceTarget(ctx, pan);
      triggerNoiseBurst(ctx, layerDest, {
        color: 'pink',
        startTime: t,
        duration: 0.006,
        freq: 1350 * p,
        q: 3.2,
        peakGain: 0.075,
      });
      triggerModalResonator(ctx, layerDest, {
        startTime: t,
        duration: 0.012,
        type: 'sine',
        startFreq: 260 * p,
        endFreq: 115 * p,
        peakGain: 0.055,
      });
    });
  } else {
    // Collapse: reverse pneumatic glide + staggered magnetic lock + solid case seat thock
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.05,
      duration: 0.36,
      filterType: 'bandpass',
      freq: 920,
      endFreq: 280,
      q: 1.8,
      peakGain: 0.06,
    });

    const lockSteps = [0.08, 0.16, 0.24, 0.32];
    lockSteps.forEach((delay, idx) => {
      const t = now + delay;
      const p = 1.35 - idx * 0.09;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: t,
        duration: 0.0055,
        freq: 1280 * p,
        q: 3.0,
        peakGain: 0.065,
      });
    });

    // Final assembly lock thock
    const seatTime = now + 0.38;
    triggerModalResonator(ctx, dest, {
      startTime: seatTime,
      duration: 0.038,
      type: 'sine',
      startFreq: 158,
      endFreq: 56,
      peakGain: 0.24,
    });
    triggerModalResonator(ctx, dest, {
      startTime: seatTime,
      duration: 0.02,
      type: 'triangle',
      startFreq: 295,
      endFreq: 120,
      peakGain: 0.12,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: seatTime,
      duration: 0.012,
      freq: 880,
      endFreq: 480,
      q: 2.0,
      peakGain: 0.15,
    });
  }
}

let lastLayerFocusSoundTime = 0;

function playLayerFocusSound(active = true) {
  const perfNow = performance.now();
  if (perfNow - lastLayerFocusSoundTime < 45) return;
  lastLayerFocusSoundTime = perfNow;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, 0);
  const pitch = active ? 1.06 : 0.92;

  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.0003,
    duration: 0.005,
    freq: 1950 * pitch,
    q: 3.6,
    peakGain: 0.085,
  });
  triggerModalResonator(ctx, dest, {
    startTime: now,
    attack: 0.0004,
    duration: 0.009,
    type: 'sine',
    startFreq: 420 * pitch,
    endFreq: 180 * pitch,
    peakGain: 0.065,
  });
}

function playModuleTransitionSound(direction = 1, duration = 0.78) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.002;
  const dirSign = direction >= 0 ? 1 : -1;
  const startPan = dirSign * 0.22;
  const endPan = -dirSign * 0.12;

  const startDest = createVoiceTarget(ctx, startPan);
  const endDest = createVoiceTarget(ctx, endPan);

  // Subtle initial carriage release click
  triggerNoiseBurst(ctx, startDest, {
    color: 'pink',
    startTime: now,
    duration: 0.007,
    freq: dirSign > 0 ? 1480 : 1320,
    q: 2.8,
    peakGain: 0.09,
  });
  triggerModalResonator(ctx, startDest, {
    startTime: now,
    duration: 0.014,
    type: 'sine',
    startFreq: dirSign > 0 ? 240 : 215,
    endFreq: 95,
    peakGain: 0.08,
  });

  // Soft studio air carriage glide matching the 3D arc
  triggerNoiseBurst(ctx, startDest, {
    color: 'brown',
    startTime: now + 0.02,
    attack: duration * 0.32,
    duration: Math.min(0.46, duration * 0.65),
    filterType: 'bandpass',
    freq: 260,
    endFreq: dirSign > 0 ? 480 : 380,
    q: 1.6,
    peakGain: 0.055,
  });

  // Gentle arrival index detent settle
  const settleTime = now + duration * 0.72;
  triggerModalResonator(ctx, endDest, {
    startTime: settleTime,
    duration: 0.024,
    type: 'sine',
    startFreq: 168,
    endFreq: 68,
    peakGain: 0.11,
  });
  triggerNoiseBurst(ctx, endDest, {
    color: 'pink',
    startTime: settleTime,
    duration: 0.008,
    freq: 940,
    q: 2.4,
    peakGain: 0.065,
  });
}

// Sandy crumble for a module turning to dust: a hiss that swells and drifts up
// in pitch, with scattered grain ticks thinning out as it blows away
function playDustSound(duration = 1.4, pan = 0) {
  const ctx = ensureAudioContext();
  if (!ctx || !pinkNoiseBuffer) return;

  const now = ctx.currentTime + 0.002;
  const dest = createVoiceTarget(ctx, pan);
  const tail = duration + 0.5;

  const src = ctx.createBufferSource();
  src.buffer = pinkNoiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(900, now);
  filter.frequency.exponentialRampToValueAtTime(4200, now + tail);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.00001, now);
  gain.gain.linearRampToValueAtTime(0.05, now + duration * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.00001, now + tail);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  src.start(now, Math.random() * 0.2);
  src.stop(now + tail + 0.01);

  for (let i = 0; i < 46; i++) {
    triggerNoiseBurst(ctx, dest, {
      color: 'white',
      startTime: now + Math.pow(Math.random(), 1.4) * duration,
      duration: 0.004 + Math.random() * 0.006,
      freq: 2400 + Math.random() * 3600,
      q: 4,
      peakGain: 0.015 + Math.random() * 0.025,
    });
  }
}

function playUiClickSound(variant = 'toggle', active = true) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, 0);
  const pitch = active ? 1.05 : 0.94;

  if (variant === 'drawer') {
    // Tactile studio latch + soft glass card slide
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      duration: 0.006,
      freq: 1720 * pitch,
      q: 3.0,
      peakGain: 0.11,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      duration: 0.016,
      type: 'triangle',
      startFreq: 340 * pitch,
      endFreq: 135 * pitch,
      peakGain: 0.095,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now + 0.01,
      attack: 0.03,
      duration: 0.16,
      filterType: 'bandpass',
      freq: active ? 420 : 680,
      endFreq: active ? 760 : 340,
      q: 1.8,
      peakGain: 0.038,
    });
  } else {
    // Crisp precision micro-switch button click
    triggerNoiseBurst(ctx, dest, {
      color: 'white',
      startTime: now,
      attack: 0.0003,
      duration: 0.0042,
      freq: 3200 * pitch,
      q: 4.2,
      peakGain: 0.11,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.0004,
      duration: 0.0065,
      freq: 1450 * pitch,
      q: 2.5,
      peakGain: 0.1,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      duration: 0.012,
      type: 'sine',
      startFreq: 280 * pitch,
      endFreq: 112 * pitch,
      peakGain: 0.09,
    });
  }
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
  playSwitchSound(state.definition, 'up', node);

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
  playSwitchSound(state.definition, 'down', node);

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
    playControlTouchSound(type, 'down', meta.node, meta.definition);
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
    playControlTouchSound(type, 'down', meta.node, meta.definition);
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
        playEndStopSound('pot', node, state.definition);
      }
      gesture.atLimit = hitLimit;
      offset = THREE.MathUtils.clamp(offset, -halfRange, halfRange);
      gesture.offset = offset;
      if (hitLimit === 0 && Math.abs(delta) > 0.0035) {
        playPotentiometerGrain(state.definition, delta, node);
      }
    }

    if (gesture.type === 'encoder') {
      const detentStep = 12 * DEG2RAD;
      const detentIndex = Math.round(offset / detentStep);
      if (detentIndex !== gesture.lastDetentIndex) {
        const stepDir = detentIndex > gesture.lastDetentIndex ? 1 : -1;
        gesture.lastDetentIndex = detentIndex;
        playEncoderDetentSound(state.definition, stepDir, node);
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
      playEndStopSound('fader', node, state.definition);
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
      playFaderSlideGrain(stepDelta / 0.004, node, state.definition);
    }

    node.position[axis] = state.basePosition[axis] + sign * offset;
  }
}

function finishGesture(event) {
  const gesture = gestures.get(event.pointerId);
  if (!gesture) return;

  if (gesture.kind === 'key') {
    releaseKey(gesture.node, gesture.state);
  } else if (gesture.kind === 'knob' || gesture.kind === 'fader') {
    playControlTouchSound(
      gesture.type,
      'up',
      gesture.node,
      gesture.state?.definition,
    );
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
  if (hubConnected) return;
  const nextIndex = (currentModelIndex + direction + MODELS.length) % MODELS.length;
  loadModel(MODELS[nextIndex].id, direction).catch((error) => showError(error));
}

if (prevModelBtn) {
  prevModelBtn.addEventListener('click', () => stepModel(-1));
}
if (explodeToggleBtn) {
  explodeToggleBtn.addEventListener('click', () => {
    const record = loadedModels.get(currentModelId);
    if (hubConnected || !record?.explodeGroups) return;
    triggerHaptic(6);
    const isCurrentlyExploded = Boolean(record.isExploded);
    setRecordExploded(record, !isCurrentlyExploded, true);
  });
}
if (nextModelBtn) {
  nextModelBtn.addEventListener('click', () => stepModel(1));
}
if (hubToggleBtn) {
  hubToggleBtn.addEventListener('click', () => {
    triggerHaptic(6);
    setHubConnected(!hubConnected);
  });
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
    playUiClickSound('toggle', !isDarkMode);
    applyStudioTheme(!isDarkMode, true);
  });
}

if (highlightToggleBtn) {
  highlightToggleBtn.addEventListener('click', () => {
    triggerHaptic(6);
    playUiClickSound('toggle', !highlightsEnabled);
    setHighlightsEnabled(!highlightsEnabled);
  });
}

if (explodeScrubberEl) {
  let isDraggingScrubber = false;
  let dragStartClientY = 0;
  let dragStartProgress = 0;
  let dragIsThumbTarget = false;

  const onScrubberPointerMove = (e) => {
    if (!isDraggingScrubber) return;
    e.preventDefault();
    const record = loadedModels.get(currentModelId);
    if (!record?.explodeGroups) return;

    const rect = explodeScrubberEl.getBoundingClientRect();
    if (rect.height <= 0) return;

    let nextProgress;
    if (dragIsThumbTarget) {
      // Relative drag from where user grabbed the thumb - ZERO JUMP on click!
      const deltaY = e.clientY - dragStartClientY;
      nextProgress = THREE.MathUtils.clamp(dragStartProgress - (deltaY / rect.height), 0, 1);
    } else {
      // Direct track positioning
      nextProgress = THREE.MathUtils.clamp((rect.bottom - e.clientY) / rect.height, 0, 1);
    }

    if (activeExplodeTween) {
      activeExplodeTween.kill();
      activeExplodeTween = null;
    }

    applyRecordExplodeProgress(record, nextProgress);
    updateExplodeScrubberUI(nextProgress, true);
  };

  const endScrubberDrag = (e) => {
    if (!isDraggingScrubber) return;
    isDraggingScrubber = false;
    explodeScrubberEl.classList.remove('dragging');
    document.body.style.userSelect = '';
    document.body.style.webkitUserSelect = '';
    if (controls) controls.enabled = true;

    window.removeEventListener('pointermove', onScrubberPointerMove);
    window.removeEventListener('pointerup', endScrubberDrag);
    window.removeEventListener('pointercancel', endScrubberDrag);

    const record = loadedModels.get(currentModelId);
    if (record) {
      updateExplodeButtonUI(record);
      syncUrlHash();
    }
  };

  const startScrubberDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const record = loadedModels.get(currentModelId);
    if (!record?.explodeGroups) return;

    isDraggingScrubber = true;
    explodeScrubberEl.classList.add('dragging');
    document.body.style.userSelect = 'none';
    document.body.style.webkitUserSelect = 'none';
    if (controls) controls.enabled = false;

    const rect = explodeScrubberEl.getBoundingClientRect();
    dragStartClientY = e.clientY;
    dragStartProgress = record.explodeProgress ?? 1;

    // Check if user clicked on or near the thumb
    const isThumb = e.target === explodeThumbEl || Boolean(e.target?.closest?.('#explode-thumb'));
    dragIsThumbTarget = isThumb;

    if (!isThumb && rect.height > 0) {
      // Clicked on the track: move to that point
      const nextProgress = THREE.MathUtils.clamp((rect.bottom - e.clientY) / rect.height, 0, 1);
      dragStartProgress = nextProgress;
      if (activeExplodeTween) {
        activeExplodeTween.kill();
        activeExplodeTween = null;
      }
      applyRecordExplodeProgress(record, nextProgress);
      updateExplodeScrubberUI(nextProgress, true);
    }

    window.addEventListener('pointermove', onScrubberPointerMove, { passive: false });
    window.addEventListener('pointerup', endScrubberDrag, { passive: false });
    window.addEventListener('pointercancel', endScrubberDrag, { passive: false });
  };

  explodeScrubberEl.addEventListener('pointerdown', startScrubberDrag);

  explodeScrubberEl.addEventListener('keydown', (e) => {
    let delta = 0;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') delta = 0.05;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') delta = -0.05;
    else if (e.key === 'PageUp') delta = 0.2;
    else if (e.key === 'PageDown') delta = -0.2;
    else if (e.key === 'Home') delta = -1;
    else if (e.key === 'End') delta = 1;
    else return;

    e.preventDefault();
    const record = loadedModels.get(currentModelId);
    if (!record?.explodeGroups) return;
    if (activeExplodeTween) {
      activeExplodeTween.kill();
      activeExplodeTween = null;
    }
    const current = record.explodeProgress ?? 0;
    const nextVal = THREE.MathUtils.clamp(current + delta, 0, 1);
    applyRecordExplodeProgress(record, nextVal);
    record.isExploded = nextVal > 0.05;
    updateExplodeButtonUI(record);
    syncUrlHash();
  });
}

if (infoToggleBtn) {
  infoToggleBtn.addEventListener('click', () => {
    triggerHaptic(6);
    playUiClickSound('drawer', !infoPaneOpen);
    setInfoPaneOpen(!infoPaneOpen);
  });
}

if (infoCloseBtn) {
  infoCloseBtn.addEventListener('click', () => {
    triggerHaptic(5);
    playUiClickSound('drawer', false);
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
    playUiClickSound('toggle', true);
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
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (event.shiftKey) {
      stepFaceplateColor(1);
    } else {
      stepBaseColor(1);
    }
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (event.shiftKey) {
      stepFaceplateColor(-1);
    } else {
      stepBaseColor(-1);
    }
  } else if (event.key === 'r' || event.key === 'R') {
    playUiClickSound('toggle', true);
    resetCameraView(true);
  } else if (event.key === 'd' || event.key === 'D') {
    triggerHaptic(6);
    playUiClickSound('toggle', !isDarkMode);
    applyStudioTheme(!isDarkMode, true);
  } else if (event.key === 'h' || event.key === 'H') {
    triggerHaptic(6);
    playUiClickSound('toggle', !highlightsEnabled);
    setHighlightsEnabled(!highlightsEnabled);
  } else if (event.key === 'p' || event.key === 'P') {
    triggerHaptic(6);
    setHubConnected(!hubConnected);
  } else if ((event.key === 'i' || event.key === 'I') && !hubConnected) {
    triggerHaptic(6);
    playUiClickSound('drawer', !infoPaneOpen);
    setInfoPaneOpen(!infoPaneOpen);
  } else if (event.key === 'Escape') {
    if (colorDropdownOpen) {
      triggerHaptic(5);
      playUiClickSound('drawer', false);
      setColorDropdownOpen(false);
    } else if (colorArcs.some((arc) => arc.isOpen)) {
      triggerHaptic(5);
      playUiClickSound('drawer', false);
      closeAllColorArcs();
    } else if (infoPaneOpen) {
      triggerHaptic(5);
      playUiClickSound('drawer', false);
      setInfoPaneOpen(false);
    }
  } else if (event.key === 'v' || event.key === 'V') {
    const views = ['hero', 'top', 'side'];
    const curIdx = views.indexOf(currentCameraPreset);
    const nextView = views[(curIdx + 1) % views.length];
    playUiClickSound('toggle', true);
    setCameraPreset(nextView, true);
  } else if ((event.key === 'e' || event.key === 'E') && !hubConnected) {
    const record = loadedModels.get(currentModelId);
    if (record?.explodeGroups) {
      triggerHaptic(6);
      const isCurrentlyExploded = Boolean(record.isExploded);
      setRecordExploded(record, !isCurrentlyExploded, true);
    }
  } else if ((event.key === '[' || event.key === ']') && !hubConnected && (loadedModels.get(currentModelId)?.explodeProgress || 0) > 0.005) {
    const record = loadedModels.get(currentModelId);
    if (record?.explodeGroups) {
      const step = event.key === ']' ? 0.05 : -0.05;
      const nextProgress = THREE.MathUtils.clamp((record.explodeProgress || 0) + step, 0, 1);
      applyRecordExplodeProgress(record, nextProgress);
    }
  }
});

window.addEventListener('hashchange', () => {
  if (hubConnected) return;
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

if (modelSelector) {
  modelSelector.addEventListener('change', () => {
    const idx = MODELS.findIndex((entry) => entry.id === modelSelector.value);
    const dir = idx >= currentModelIndex ? 1 : -1;
    loadModel(modelSelector.value, dir).catch((error) => showError(error));
  });
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (infoPaneOpen) {
    updateCameraViewOffset();
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  relayoutHub();
});

let hoverFactor = 1;

function animate(timeMs) {
  const t = (timeMs || performance.now()) * 0.001;
  const record = loadedModels.get(currentModelId);
  if (hubConnected || hubTimeline) {
    // Modules rest on the table; floating eases back in after disconnecting
    hoverFactor = 0;
    loadedModels.forEach((entry) => {
      if (!entry.hubShadow?.visible) return;
      entry.hubShadow.position.x = entry.holder.position.x;
      entry.hubShadow.position.z = entry.holder.position.z;
      entry.hubShadow.material.opacity = entry.hubShadowFade.value;
    });
    if (contactShadow.visible) {
      contactShadow.material.opacity = 0.94 * singleShadowFade.value;
    }
  } else if (record) {
    // Pause floating motion while dragging a control so pointer tracking stays exact
    const targetHover = gestures.size ? 0 : 1;
    hoverFactor += (targetHover - hoverFactor) * 0.08;
    const wave = Math.sin(t * 1.45);
    const sway = Math.cos(t * 1.05);
    record.root.position.y = record.baseRootY + wave * 0.0016 * hoverFactor;
    record.root.rotation.z = record.baseRootRotZ + sway * 0.0045 * hoverFactor;
    if (contactShadow.material) {
      contactShadow.material.opacity = (0.94 - wave * 0.06 * hoverFactor) * singleShadowFade.value;
    }
  }

  updateHubBay(t);
  controls.update();
  renderer.render(scene, camera);
  updateLayerCalloutsPositions();
  updateHubLabelPositions();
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

  await loadManifest();
  renderModuleDots();
  renderInfoTabBtns();
  renderModelSelector();
  MODELS.forEach((model) => hubAttachedIds.add(model.id));
  renderHubLabels();
  renderHubTray();
  updateColorPickerUI();

  try {
    await preloadAllModels();
    prewarmHubDust([...loadedModels.values()]);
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
