// Puts printed theme parts (Tsukiyo or Simpsons) on Modules 1–5: faceplate inlays, printed flat-top
// keycaps, knurled knobs and flat-top fader handles (public/themes/<theme>/module-N.glb).
// The model's own keycaps, knobs and handles are hidden, not removed, so clicks, glow and the dust
// effect still work, and turning the theme off brings them back.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFAULT_FILAMENT_COLORS, applyRecordFilamentColor, customFilamentColors, getColorByName } from '../colors/filaments.js';
import { installDissolve } from '../hub/snap.js';
import { meshMeta, partStates } from '../models/interactive-parts.js';
import { updateColorPickerUI } from '../colors/arc-picker.js';
import { renderer } from '../core/scene.js';
import { loadedModels } from '../models/carousel.js';
import { state } from '../state.js';
import { activeThemeKey } from './palette.js';
import { SIMPSONS_HEX, SIMPSONS_MODULES } from './simpsons-palette.js';
import { TSUKIYO_HEX, TSUKIYO_MODULES } from './tsukiyo-palette.js';

const CREASE = THREE.MathUtils.degToRad(32);

const THEMES = {
  tsukiyo: {
    key: 'tsukiyo',
    label: 'Tsukiyo',
    dir: 'tsukiyo',
    hex: TSUKIYO_HEX,
    modules: TSUKIYO_MODULES,
    setting: 'tsukiyoTheme',
  },
  simpsons: {
    key: 'simpsons',
    label: 'Simpsons',
    dir: 'simpsons',
    hex: SIMPSONS_HEX,
    modules: SIMPSONS_MODULES,
    setting: 'simpsonsTheme',
  },
};

const scenes = new Map();

function loadThemeScene(themeDef, n) {
  const cacheKey = `${themeDef.key}:${n}`;
  if (!scenes.has(cacheKey)) {
    const base = (import.meta.env.BASE_URL || './').replace(/\/?$/, '/');
    const task = state.loader.loadAsync(`${base}themes/${themeDef.dir}/module-${n}.glb`).then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      return gltf.scene;
    });
    task.catch(() => scenes.delete(cacheKey));
    scenes.set(cacheKey, task);
  }
  return scenes.get(cacheKey);
}

function material(themeDef, colour, inlay = false) {
  return new THREE.MeshStandardMaterial({
    name: `${themeDef.label} ${colour}`,
    color: new THREE.Color(themeDef.hex[colour] || colour),
    roughness: 0.9,
    metalness: 0,
    envMapIntensity: 0.25,
    // The scene inlay's face is a hair above the faceplate's; this keeps it in front at any distance
    ...(inlay ? { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } : {}),
  });
}

// The model's own part a theme part stands in for: keycaps, knobs and handles are "Resin Printer Black"
function isReplacedMaterial(mat) {
  return mat?.name === 'Resin Printer Black';
}

function materialsOf(mesh) {
  return (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter(Boolean);
}

function buildThemeParts(record, themeDef, themeScene) {
  const parts = [];
  const replaced = new Set();
  const markers = [];
  themeScene.traverse((source) => {
    if (!source.isMesh) return;
    const [nodeName, part, colour] = source.name.split('|');
    const node = nodeName === 'Layer_Faceplate'
      ? record.root.getObjectByName('Layer_Faceplate')
      : record.interactiveNodes.get(nodeName);
    if (!node || !colour) return;

    let geometry = source.geometry.clone();
    geometry.deleteAttribute('normal');
    geometry = toCreasedNormals(geometry, CREASE);
    const mesh = new THREE.Mesh(geometry, material(themeDef, colour, part === 'inlay'));
    mesh.name = `${nodeName}_${themeDef.key}_${part}`;
    mesh.castShadow = part !== 'inlay';
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    // Theme vertices are metres from the node's origin, unscaled; the node may be scaled
    const toNode = new THREE.Matrix4().makeScale(1 / node.scale.x, 1 / node.scale.y, 1 / node.scale.z);
    toNode.multiply(source.matrixWorld);
    toNode.decompose(mesh.position, mesh.quaternion, mesh.scale);
    parts.push({ mesh, node });

    const partState = partStates.get(node);
    if (partState) {
      partState.meshes.forEach((original) => {
        materialsOf(original).forEach((mat) => { if (isReplacedMaterial(mat)) replaced.add(mat); });
        original.children.forEach((child) => { if (child.name.endsWith('_indicator')) markers.push(child); });
      });
    }
  });
  return { parts, replaced: [...replaced], markers: [...new Set(markers)], attached: false };
}

function attach(record, theme) {
  if (theme.attached) return;
  theme.attached = true;
  theme.parts.forEach(({ mesh, node }) => {
    node.add(mesh);
    const partState = partStates.get(node);
    if (partState) {
      // Glows with its control on hover and press
      meshMeta.set(mesh, {
        node,
        definition: partState.definition,
        materials: [mesh.material],
        baseEmissive: [{ color: mesh.material.emissive.clone(), intensity: mesh.material.emissiveIntensity }],
      });
      partState.meshes.push(mesh);
    }
  });
  theme.replaced.forEach((mat) => { mat.visible = false; });
  theme.markers.forEach((marker) => { marker.visible = false; });
}

function detach(theme) {
  if (!theme?.attached) return;
  theme.attached = false;
  theme.parts.forEach(({ mesh, node }) => {
    node.remove(mesh);
    const partState = partStates.get(node);
    if (partState) partState.meshes = partState.meshes.filter((m) => m !== mesh);
    meshMeta.delete(mesh);
  });
  theme.replaced.forEach((mat) => { mat.visible = true; });
  theme.markers.forEach((marker) => { marker.visible = true; });
}

function detachOtherThemes(record, keepKey) {
  for (const key of Object.keys(THEMES)) {
    if (key !== keepKey && record[key]?.attached) detach(record[key]);
  }
}

function recolorCaseAndPlate(record, animate) {
  const saved = customFilamentColors[record.index] || DEFAULT_FILAMENT_COLORS;
  for (const part of ['baseCase', 'faceplate']) {
    // applyRecordFilamentColor swaps in the active theme colour while a theme is on
    applyRecordFilamentColor(record, part, getColorByName(saved[part]), animate);
  }
}

// Wears or takes off the active printed theme on one loaded module; Modules 6+ are left alone
export async function applyModuleTheme(record, { animate = false } = {}) {
  if (!record) return;
  const key = activeThemeKey();
  detachOtherThemes(record, key);
  if (!key) {
    recolorCaseAndPlate(record, animate);
    return;
  }
  const themeDef = THEMES[key];
  const n = themeDef.modules.get(record.id);
  if (!n) return;

  recolorCaseAndPlate(record, animate);
  if (!record[key]) {
    let themeScene;
    try {
      themeScene = await loadThemeScene(themeDef, n);
    } catch (error) {
      console.warn(`[Macropad] ${themeDef.label} parts for Module ${n} did not load`, error);
      return;
    }
    if (!record[key]) {
      // Ensure any other theme is detached so replaced materials come only from stock parts
      detachOtherThemes(record, key);
      record[key] = buildThemeParts(record, themeDef, themeScene);
      // Crumble and re-form with the rest of the module
      if (record.dissolve) {
        record[key].parts.forEach(({ mesh }) => installDissolve(mesh, { uniforms: record.dissolve.uniforms }));
      }
    }
  }
  // A Settings switch may have flipped while the parts loaded
  if (activeThemeKey() === key) {
    detachOtherThemes(record, key);
    attach(record, record[key]);
  } else {
    detach(record[key]);
  }
}

// Preserved alias for existing callers (models/preload.js)
export const applyTsukiyoTheme = applyModuleTheme;

// Runs once from main.js: Appearance theme switches dress or undress every loaded module
export function setupTsukiyoTheme() {
  window.addEventListener('macropad:setting-change', (event) => {
    if (event.detail !== 'tsukiyoTheme' && event.detail !== 'simpsonsTheme') return;
    updateColorPickerUI();
    loadedModels.forEach((record) => {
      void applyModuleTheme(record, { animate: true }).then(() => { renderer.shadowMap.needsUpdate = true; });
    });
  });
}
