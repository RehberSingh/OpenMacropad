import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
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
const prevColorBtn = document.getElementById('prev-color');
const nextColorBtn = document.getElementById('next-color');
const prevFaceplateBtn = document.getElementById('prev-faceplate-color');
const nextFaceplateBtn = document.getElementById('next-faceplate-color');
const leftNavEl = document.getElementById('left-nav');
const rightNavEl = document.getElementById('right-nav');
let moduleDotBtns = [];
const cameraPresetBtns = Array.from(document.querySelectorAll('.preset-btn'));
const themeToggleBtn = document.getElementById('theme-toggle');
const highlightToggleBtn = document.getElementById('highlight-toggle');
const colorToggleBtn = document.getElementById('color-toggle');
const colorPanelEl = document.getElementById('color-panel');
const colorCloseBtn = document.getElementById('color-close-btn');
const colorPartBtns = Array.from(document.querySelectorAll('.color-part-btn'));
const colorLinkBtn = document.getElementById('color-link-btn');
const colorActivePreviewEl = document.getElementById('color-active-preview');
const colorActiveNameEl = document.getElementById('color-active-name');
const colorActiveHexEl = document.getElementById('color-active-hex');
const colorActiveTargetEl = document.getElementById('color-active-target');
const dotFaceplateEl = document.getElementById('dot-faceplate');
const dotBaseCaseEl = document.getElementById('dot-baseCase');
const dotKnobsEl = document.getElementById('dot-knobs');
const dotFadersEl = document.getElementById('dot-faders');
const colorSwapBtn = document.getElementById('color-swap-btn');
const colorApplyAllBtn = document.getElementById('color-apply-all-btn');
const colorResetBtn = document.getElementById('color-reset-btn');
let colorModuleTabs = [];
const colorSyncBtn = document.getElementById('color-sync-btn');
const colorDefaultChipBtn = document.getElementById('color-default-chip');
const chipSwatchEl = document.getElementById('chip-swatch');
const chipTitleEl = document.getElementById('chip-title');
const chipBadgeEl = document.getElementById('chip-badge');
const colorSwatchesGrid = document.getElementById('color-swatches-grid');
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

export const RESIN_BLACK_COLOR = {
  name: 'Resin Black',
  hex: '#2B2B2E',
  rgb: [0.024, 0.024, 0.027],
  roughness: 0.88,
  metalness: 0.0,
  envMapIntensity: 0.22,
  dark: true,
  isResin: true,
};

export const DEFAULT_FILAMENT_COLORS = {
  faceplate: 'Ivory White',
  baseCase: 'Ivory White',
  knobs: 'Resin Black',
  faders: 'Resin Black',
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
                knobs: parsed[i].knobs || 'Resin Black',
                faders: parsed[i].faders || 'Resin Black',
              };
            }
          }
          return map;
        } else if (parsed.faceplate) {
          for (let i = 0; i < 4; i++) {
            map[i] = {
              faceplate: parsed.faceplate || 'Ivory White',
              baseCase: parsed.baseCase || 'Ivory White',
              knobs: parsed.knobs || 'Resin Black',
              faders: parsed.faders || 'Resin Black',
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
let activeColorPart = 'faceplate';
let isColorLinked = false;
let isSyncAllModules = false;
let isColorPanelOpen = false;

function getColorByName(name) {
  if (name === 'Resin Black') {
    return RESIN_BLACK_COLOR;
  }
  return (
    BAMBU_PLA_MATTE_COLORS.find((c) => c.name === name) ||
    BAMBU_PLA_MATTE_COLORS[0]
  );
}

function applyRecordFilamentColor(record, partKey, colorObj, animate = true) {
  if (!record) return;
  const isResin = colorObj.name === 'Resin Black';
  const targetColor = isResin
    ? new THREE.Color().setRGB(0.024, 0.024, 0.027)
    : new THREE.Color(colorObj.hex);
  const creaseColor = targetColor.clone().multiplyScalar(0.72);
  const targetRoughness = isResin ? 0.88 : 0.95;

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
              duration: 0.38,
              ease: 'power2.out',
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
              duration: 0.38,
              ease: 'power2.out',
              overwrite: 'auto',
            });
          } else {
            gsap.killTweensOf(mesh.__edgeMaterial.color);
            mesh.__edgeMaterial.color.copy(creaseColor);
          }
        }
      });
    }
  } else if (partKey === 'knobs') {
    const knobEntries = record.knobMaterials || [];
    knobEntries.forEach((mat) => {
      if (!mat || !mat.isMeshStandardMaterial) return;
      mat.roughness = targetRoughness;
      mat.envMapIntensity = isResin ? 0.22 : 0.2;
      if (animate) {
        gsap.to(mat.color, {
          r: targetColor.r,
          g: targetColor.g,
          b: targetColor.b,
          duration: 0.35,
          ease: 'power2.out',
        });
      } else {
        mat.color.copy(targetColor);
      }
    });

    if (record.indicatorMaterials) {
      let tickColor;
      if (isResin) {
        tickColor = new THREE.Color(0.84, 0.81, 0.75);
      } else {
        const isKnobDark =
          targetColor.r * 0.299 + targetColor.g * 0.587 + targetColor.b * 0.114 <
          0.45;
        tickColor = new THREE.Color(isKnobDark ? '#FFFFFF' : '#18181B');
      }
      record.indicatorMaterials.forEach((mat) => {
        if (animate) {
          gsap.to(mat.color, {
            r: tickColor.r,
            g: tickColor.g,
            b: tickColor.b,
            duration: 0.35,
            ease: 'power2.out',
          });
        } else {
          mat.color.copy(tickColor);
        }
      });
    }
  } else if (partKey === 'faders') {
    const faderEntries = record.faderMaterials || [];
    faderEntries.forEach((mat) => {
      if (!mat || !mat.isMeshStandardMaterial) return;
      mat.roughness = targetRoughness;
      mat.envMapIntensity = isResin ? 0.22 : 0.2;
      if (animate) {
        gsap.to(mat.color, {
          r: targetColor.r,
          g: targetColor.g,
          b: targetColor.b,
          duration: 0.35,
          ease: 'power2.out',
        });
      } else {
        mat.color.copy(targetColor);
      }
    });
  }
}

function updateColorCustomizerUI() {
  const currentModuleDef = MODELS[currentModelIndex] || MODELS[0];
  const activeModuleColors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;

  const currentFaceplateColor = getColorByName(activeModuleColors.faceplate);
  const currentBaseCaseColor = getColorByName(activeModuleColors.baseCase);
  const currentKnobsColor = getColorByName(activeModuleColors.knobs);
  const currentFadersColor = getColorByName(activeModuleColors.faders);

  // Update Module Selector Tabs
  colorModuleTabs.forEach((tab) => {
    const tabIdx = parseInt(tab.dataset.module, 10);
    const isActive = tabIdx === currentModelIndex;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  if (colorSyncBtn) {
    colorSyncBtn.classList.toggle('active', isSyncAllModules);
    colorSyncBtn.setAttribute('aria-pressed', isSyncAllModules ? 'true' : 'false');
    colorSyncBtn.title = isSyncAllModules
      ? 'Sync Active: Changes apply to all modules (click to unlink)'
      : 'Sync Colors: Click to link changes across all modules';
  }

  // Determine part capabilities for current module
  // Module 1 (index 0): 16 keys (no knobs, no faders)
  // Module 2 (index 1): 12 keys + 4 encoders (knobs, no faders)
  // Module 3 (index 2): 12 keys + 4 pots (knobs, no faders)
  // Module 4 (index 3): 4 encoders + 3 faders (knobs, faders)
  const hasKnobs = currentModelIndex >= 1;
  const hasFaders = currentModelIndex === 3;
  const knobsEnabled = isSyncAllModules || hasKnobs;
  const fadersEnabled = isSyncAllModules || hasFaders;

  const btnKnobs = document.getElementById('tab-knobs');
  const btnFaders = document.getElementById('tab-faders');

  if (btnKnobs) {
    btnKnobs.disabled = !knobsEnabled;
    btnKnobs.classList.toggle('disabled', !knobsEnabled);
    btnKnobs.title = knobsEnabled ? 'Knobs' : `No knobs on ${currentModuleDef.name}`;
  }
  if (btnFaders) {
    btnFaders.disabled = !fadersEnabled;
    btnFaders.classList.toggle('disabled', !fadersEnabled);
    btnFaders.title = fadersEnabled ? 'Faders' : `No faders on ${currentModuleDef.name}`;
  }

  if (activeColorPart === 'knobs' && !knobsEnabled) {
    activeColorPart = 'faceplate';
  } else if (activeColorPart === 'faders' && !fadersEnabled) {
    activeColorPart = 'faceplate';
  }

  const activeColorMap = {
    faceplate: currentFaceplateColor,
    baseCase: currentBaseCaseColor,
    knobs: currentKnobsColor,
    faders: currentFadersColor,
  };
  const activeColor = activeColorMap[activeColorPart] || currentFaceplateColor;

  if (dotFaceplateEl) dotFaceplateEl.style.backgroundColor = currentFaceplateColor.hex;
  if (dotBaseCaseEl) dotBaseCaseEl.style.backgroundColor = currentBaseCaseColor.hex;
  if (dotKnobsEl) dotKnobsEl.style.backgroundColor = currentKnobsColor.hex;
  if (dotFadersEl) dotFadersEl.style.backgroundColor = currentFadersColor.hex;

  colorPartBtns.forEach((btn) => {
    const isActive = btn.dataset.part === activeColorPart;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  if (colorLinkBtn) {
    colorLinkBtn.classList.toggle('active', isColorLinked);
    colorLinkBtn.setAttribute('aria-pressed', isColorLinked ? 'true' : 'false');
  }

  if (colorActivePreviewEl) colorActivePreviewEl.style.backgroundColor = activeColor.hex;
  if (colorActiveNameEl) colorActiveNameEl.textContent = activeColor.name;
  if (colorActiveHexEl) colorActiveHexEl.textContent = activeColor.hex;
  if (colorActiveTargetEl) {
    const targetLabelMap = {
      faceplate: 'Faceplate',
      baseCase: 'Base Case',
      knobs: 'Knobs',
      faders: 'Faders',
    };
    const partLabel = isColorLinked ? 'Linked Parts' : (targetLabelMap[activeColorPart] || 'Faceplate');
    const moduleLabel = isSyncAllModules ? 'All Modules' : currentModuleDef.name;
    colorActiveTargetEl.textContent = `${moduleLabel} · ${partLabel}`;
  }

  // Update default finish chip dynamically for active component
  if (colorDefaultChipBtn) {
    const isKnobOrFader = activeColorPart === 'knobs' || activeColorPart === 'faders';
    const defaultName = isKnobOrFader ? 'Resin Black' : 'Ivory White';
    const defaultHex = isKnobOrFader ? '#2B2B2E' : '#FFFFFF';
    const defaultBadge = isKnobOrFader
      ? 'Original Default (Keycap Match)'
      : 'Factory Default';

    if (chipSwatchEl) chipSwatchEl.style.backgroundColor = defaultHex;
    if (chipTitleEl) chipTitleEl.textContent = defaultName;
    if (chipBadgeEl) chipBadgeEl.textContent = defaultBadge;

    const isCurrentDefault = activeModuleColors[activeColorPart] === defaultName;
    colorDefaultChipBtn.classList.toggle('active', isCurrentDefault);
    colorDefaultChipBtn.setAttribute('aria-checked', isCurrentDefault ? 'true' : 'false');
    colorDefaultChipBtn.title = `Set ${
      activeColorPart === 'faceplate'
        ? 'Faceplate'
        : activeColorPart === 'baseCase'
          ? 'Base Case'
          : activeColorPart === 'knobs'
            ? 'Knobs'
            : 'Faders'
    } to default ${defaultName}`;
  }

  const swatches = colorSwatchesGrid?.querySelectorAll('.color-swatch-item');
  if (swatches) {
    swatches.forEach((swatch) => {
      const isSelected = swatch.dataset.colorName === activeColor.name;
      swatch.classList.toggle('active', isSelected);
      swatch.setAttribute('aria-checked', isSelected ? 'true' : 'false');
    });
  }

  updateColorNavTooltips();
}

function updateColorNavTooltips() {
  const currentColors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;

  // Base Case (Left arrows)
  let baseIdx = BAMBU_PLA_MATTE_COLORS.findIndex((c) => c.name === currentColors.baseCase);
  if (baseIdx === -1) baseIdx = 0;
  const nextBaseColor = BAMBU_PLA_MATTE_COLORS[(baseIdx + 1) % BAMBU_PLA_MATTE_COLORS.length];
  const prevBaseColor =
    BAMBU_PLA_MATTE_COLORS[(baseIdx - 1 + BAMBU_PLA_MATTE_COLORS.length) % BAMBU_PLA_MATTE_COLORS.length];

  if (prevColorBtn) {
    prevColorBtn.title = `Previous base case color: ${prevBaseColor.name} (↑)`;
    prevColorBtn.setAttribute('aria-label', `Previous base case color: ${prevBaseColor.name}`);
  }
  if (nextColorBtn) {
    nextColorBtn.title = `Next base case color: ${nextBaseColor.name} (↓)`;
    nextColorBtn.setAttribute('aria-label', `Next base case color: ${nextBaseColor.name}`);
  }

  // Faceplate (Right arrows)
  let fpIdx = BAMBU_PLA_MATTE_COLORS.findIndex((c) => c.name === currentColors.faceplate);
  if (fpIdx === -1) fpIdx = 0;
  const nextFpColor = BAMBU_PLA_MATTE_COLORS[(fpIdx + 1) % BAMBU_PLA_MATTE_COLORS.length];
  const prevFpColor =
    BAMBU_PLA_MATTE_COLORS[(fpIdx - 1 + BAMBU_PLA_MATTE_COLORS.length) % BAMBU_PLA_MATTE_COLORS.length];

  if (prevFaceplateBtn) {
    prevFaceplateBtn.title = `Previous faceplate color: ${prevFpColor.name} (Shift+↑)`;
    prevFaceplateBtn.setAttribute('aria-label', `Previous faceplate color: ${prevFpColor.name}`);
  }
  if (nextFaceplateBtn) {
    nextFaceplateBtn.title = `Next faceplate color: ${nextFpColor.name} (Shift+↓)`;
    nextFaceplateBtn.setAttribute('aria-label', `Next faceplate color: ${nextFpColor.name}`);
  }
}

function setColorPanelOpen(open) {
  isColorPanelOpen = open;
  document.body.classList.toggle('color-panel-open', open);
  if (colorPanelEl) {
    colorPanelEl.classList.toggle('open', open);
    colorPanelEl.setAttribute('aria-hidden', open ? 'false' : 'true');
  }
  if (colorToggleBtn) {
    colorToggleBtn.classList.toggle('active', open);
    colorToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  if (open && infoPaneOpen) {
    setInfoPaneOpen(false);
  }
}

function applyFilamentColor(partKey, colorName, animate = true) {
  const colorObj = getColorByName(colorName);

  if (isSyncAllModules) {
    for (let i = 0; i < MODELS.length; i++) {
      if (customFilamentColors[i]) {
        customFilamentColors[i][partKey] = colorObj.name;
      }
      const record = loadedModels.get(MODELS[i].id);
      if (record) {
        applyRecordFilamentColor(record, partKey, colorObj, animate);
      }
    }
  } else {
    const activeModuleColors = customFilamentColors[currentModelIndex];
    if (activeModuleColors) {
      activeModuleColors[partKey] = colorObj.name;
    }
    const record = loadedModels.get(MODELS[currentModelIndex].id);
    if (record) {
      applyRecordFilamentColor(record, partKey, colorObj, animate);
    }
  }

  try {
    localStorage.setItem(
      FILAMENT_STORAGE_KEY,
      JSON.stringify(customFilamentColors),
    );
  } catch (_) {}

  updateColorCustomizerUI();
}

function initColorSwatches() {
  if (!colorSwatchesGrid) return;
  colorSwatchesGrid.innerHTML = '';

  BAMBU_PLA_MATTE_COLORS.forEach((color) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'color-swatch-item';
    btn.dataset.colorName = color.name;
    btn.dataset.hex = color.hex;
    btn.dataset.tooltip = `${color.name} (${color.hex})`;
    btn.setAttribute('aria-label', `${color.name}: ${color.hex}`);
    btn.style.backgroundColor = color.hex;

    btn.innerHTML = `
      <svg class="swatch-check" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="${
        color.dark ? '#ffffff' : '#18181b'
      }" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    `;

    btn.addEventListener('click', () => {
      triggerHaptic(5);
      playUiClickSound('toggle', true);
      if (isColorLinked) {
        applyFilamentColor('faceplate', color.name, true);
        applyFilamentColor('baseCase', color.name, true);
        applyFilamentColor('knobs', color.name, true);
        applyFilamentColor('faders', color.name, true);
      } else {
        applyFilamentColor(activeColorPart, color.name, true);
      }
    });

    colorSwatchesGrid.appendChild(btn);
  });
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
    layerEntries: recordLayerEntries,
    stemEntries,
    indicatorMaterials: interactive.indicatorMaterials || [],
    isExploded: false,
    explodeProgress: 0,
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

function renderColorModuleTabs() {
  const container = document.querySelector('.color-module-tabs');
  if (!container) return;
  container.innerHTML = MODELS.map((m, idx) => `
    <button type="button" class="color-module-tab ${idx === currentModelIndex ? 'active' : ''}" data-module="${idx}" role="tab" aria-selected="${idx === currentModelIndex ? 'true' : 'false'}" title="Customize ${m.name}">Mod ${idx + 1}</button>
  `).join('');
  colorModuleTabs = Array.from(container.querySelectorAll('.color-module-tab'));
  colorModuleTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const targetIdx = parseInt(tab.dataset.module, 10);
      if (isNaN(targetIdx)) return;
      triggerHaptic(5);
      playUiClickSound('toggle', true);
      if (targetIdx !== currentModelIndex) {
        const dir = targetIdx > currentModelIndex ? 1 : -1;
        loadModel(MODELS[targetIdx].id, dir).catch((err) => showError(err));
      }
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
      applyRecordFilamentColor(record, 'knobs', getColorByName(colors.knobs), false);
      applyRecordFilamentColor(record, 'faders', getColorByName(colors.faders), false);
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
  updateColorCustomizerUI();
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
    triggerHaptic(6);
    const isCurrentlyExploded = Boolean(record.isExploded);
    setRecordExploded(record, !isCurrentlyExploded, true);
  });
}
if (nextModelBtn) {
  nextModelBtn.addEventListener('click', () => stepModel(1));
}
if (prevColorBtn) {
  prevColorBtn.addEventListener('click', () => stepBaseColor(-1));
}
if (nextColorBtn) {
  nextColorBtn.addEventListener('click', () => stepBaseColor(1));
}
if (prevFaceplateBtn) {
  prevFaceplateBtn.addEventListener('click', () => stepFaceplateColor(-1));
}
if (nextFaceplateBtn) {
  nextFaceplateBtn.addEventListener('click', () => stepFaceplateColor(1));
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

if (colorToggleBtn) {
  colorToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerHaptic(5);
    playUiClickSound('toggle', !isColorPanelOpen);
    setColorPanelOpen(!isColorPanelOpen);
  });
}

if (colorCloseBtn) {
  colorCloseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerHaptic(5);
    playUiClickSound('drawer', false);
    setColorPanelOpen(false);
  });
}

colorModuleTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const targetIdx = parseInt(tab.dataset.module, 10);
    if (isNaN(targetIdx)) return;
    triggerHaptic(5);
    playUiClickSound('toggle', true);
    if (targetIdx !== currentModelIndex) {
      const dir = targetIdx > currentModelIndex ? 1 : -1;
      loadModel(MODELS[targetIdx].id, dir).catch((err) => showError(err));
    }
    updateColorCustomizerUI();
  });
});

if (colorSyncBtn) {
  colorSyncBtn.addEventListener('click', () => {
    triggerHaptic(6);
    playUiClickSound('toggle', !isSyncAllModules);
    isSyncAllModules = !isSyncAllModules;
    if (isSyncAllModules) {
      const activeColors = customFilamentColors[currentModelIndex];
      for (let i = 0; i < MODELS.length; i++) {
        if (i !== currentModelIndex && activeColors) {
          customFilamentColors[i] = { ...activeColors };
          const record = loadedModels.get(MODELS[i].id);
          if (record) {
            applyRecordFilamentColor(record, 'faceplate', getColorByName(activeColors.faceplate), true);
            applyRecordFilamentColor(record, 'baseCase', getColorByName(activeColors.baseCase), true);
            applyRecordFilamentColor(record, 'knobs', getColorByName(activeColors.knobs), true);
            applyRecordFilamentColor(record, 'faders', getColorByName(activeColors.faders), true);
          }
        }
      }
      try {
        localStorage.setItem(
          FILAMENT_STORAGE_KEY,
          JSON.stringify(customFilamentColors),
        );
      } catch (_) {}
    }
    updateColorCustomizerUI();
  });
}

colorPartBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    triggerHaptic(4);
    playUiClickSound('toggle', true);
    activeColorPart = btn.dataset.part;
    updateColorCustomizerUI();
  });
});

if (colorLinkBtn) {
  colorLinkBtn.addEventListener('click', () => {
    triggerHaptic(6);
    playUiClickSound('toggle', true);
    isColorLinked = !isColorLinked;
    if (isColorLinked) {
      const activeModuleColors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;
      const matchColor = activeModuleColors[activeColorPart] || activeModuleColors.faceplate;
      applyFilamentColor('faceplate', matchColor, true);
      applyFilamentColor('baseCase', matchColor, true);
      applyFilamentColor('knobs', matchColor, true);
      applyFilamentColor('faders', matchColor, true);
    }
    updateColorCustomizerUI();
  });
}

if (colorDefaultChipBtn) {
  colorDefaultChipBtn.addEventListener('click', () => {
    triggerHaptic(5);
    playUiClickSound('toggle', true);
    const isKnobOrFader = activeColorPart === 'knobs' || activeColorPart === 'faders';
    const targetDefault = isKnobOrFader ? 'Resin Black' : 'Ivory White';

    if (isColorLinked) {
      applyFilamentColor('faceplate', targetDefault, true);
      applyFilamentColor('baseCase', targetDefault, true);
      applyFilamentColor('knobs', targetDefault, true);
      applyFilamentColor('faders', targetDefault, true);
    } else {
      applyFilamentColor(activeColorPart, targetDefault, true);
    }
  });
}

if (colorSwapBtn) {
  colorSwapBtn.addEventListener('click', () => {
    triggerHaptic(5);
    playUiClickSound('toggle', true);
    const activeModuleColors = customFilamentColors[currentModelIndex] || DEFAULT_FILAMENT_COLORS;
    if (activeColorPart === 'knobs' || activeColorPart === 'faders') {
      const temp = activeModuleColors.knobs;
      applyFilamentColor('knobs', activeModuleColors.faders, true);
      applyFilamentColor('faders', temp, true);
    } else {
      const temp = activeModuleColors.faceplate;
      applyFilamentColor('faceplate', activeModuleColors.baseCase, true);
      applyFilamentColor('baseCase', temp, true);
    }
  });
}

if (colorApplyAllBtn) {
  colorApplyAllBtn.addEventListener('click', () => {
    triggerHaptic(6);
    playUiClickSound('toggle', true);
    const sourceColors = customFilamentColors[currentModelIndex];
    if (!sourceColors) return;

    for (let i = 0; i < MODELS.length; i++) {
      if (i === currentModelIndex) continue;
      customFilamentColors[i] = { ...sourceColors };
      const record = loadedModels.get(MODELS[i].id);
      if (record) {
        applyRecordFilamentColor(record, 'faceplate', getColorByName(sourceColors.faceplate), true);
        applyRecordFilamentColor(record, 'baseCase', getColorByName(sourceColors.baseCase), true);
        applyRecordFilamentColor(record, 'knobs', getColorByName(sourceColors.knobs), true);
        applyRecordFilamentColor(record, 'faders', getColorByName(sourceColors.faders), true);
      }
    }

    try {
      localStorage.setItem(
        FILAMENT_STORAGE_KEY,
        JSON.stringify(customFilamentColors),
      );
    } catch (_) {}

    updateColorCustomizerUI();
  });
}

if (colorResetBtn) {
  colorResetBtn.addEventListener('click', () => {
    triggerHaptic(5);
    playUiClickSound('toggle', true);
    if (isSyncAllModules) {
      for (let i = 0; i < MODELS.length; i++) {
        customFilamentColors[i] = { ...DEFAULT_FILAMENT_COLORS };
        const record = loadedModels.get(MODELS[i].id);
        if (record) {
          applyRecordFilamentColor(record, 'faceplate', getColorByName(DEFAULT_FILAMENT_COLORS.faceplate), true);
          applyRecordFilamentColor(record, 'baseCase', getColorByName(DEFAULT_FILAMENT_COLORS.baseCase), true);
          applyRecordFilamentColor(record, 'knobs', getColorByName(DEFAULT_FILAMENT_COLORS.knobs), true);
          applyRecordFilamentColor(record, 'faders', getColorByName(DEFAULT_FILAMENT_COLORS.faders), true);
        }
      }
      try {
        localStorage.setItem(
          FILAMENT_STORAGE_KEY,
          JSON.stringify(customFilamentColors),
        );
      } catch (_) {}
      updateColorCustomizerUI();
    } else {
      applyFilamentColor('faceplate', 'Ivory White', true);
      applyFilamentColor('baseCase', 'Ivory White', true);
      applyFilamentColor('knobs', 'Resin Black', true);
      applyFilamentColor('faders', 'Resin Black', true);
    }
  });
}

document.addEventListener('click', (e) => {
  if (
    isColorPanelOpen &&
    !e.target.closest('#color-panel') &&
    !e.target.closest('#color-toggle')
  ) {
    setColorPanelOpen(false);
  }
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
  } else if (event.key === 'c' || event.key === 'C') {
    triggerHaptic(5);
    playUiClickSound('toggle', !isColorPanelOpen);
    setColorPanelOpen(!isColorPanelOpen);
  } else if (event.key === 'i' || event.key === 'I') {
    triggerHaptic(6);
    playUiClickSound('drawer', !infoPaneOpen);
    setInfoPaneOpen(!infoPaneOpen);
  } else if (event.key === 'Escape') {
    if (isColorPanelOpen) {
      triggerHaptic(5);
      setColorPanelOpen(false);
      return;
    }
    if (infoPaneOpen) {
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
  } else if (event.key === 'e' || event.key === 'E') {
    const record = loadedModels.get(currentModelId);
    if (record?.explodeGroups) {
      triggerHaptic(6);
      const isCurrentlyExploded = Boolean(record.isExploded);
      setRecordExploded(record, !isCurrentlyExploded, true);
    }
  } else if ((event.key === '[' || event.key === ']') && (loadedModels.get(currentModelId)?.explodeProgress || 0) > 0.005) {
    const record = loadedModels.get(currentModelId);
    if (record?.explodeGroups) {
      const step = event.key === ']' ? 0.05 : -0.05;
      const nextProgress = THREE.MathUtils.clamp((record.explodeProgress || 0) + step, 0, 1);
      applyRecordExplodeProgress(record, nextProgress);
    }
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

  await loadManifest();
  renderModuleDots();
  renderColorModuleTabs();
  renderInfoTabBtns();
  renderModelSelector();

  initColorSwatches();
  updateColorCustomizerUI();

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
