// Bambu PLA Matte palette, saved colours and applying them to a module.
import * as THREE from 'three';
import { gsap } from 'gsap';
import { playUiClickSound } from '../audio/ui.js';
import { updateColorPickerUI } from './arc-picker.js';
import { triggerHaptic } from '../core/util.js';
import { currentModelIndex, loadedModels } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { state } from '../state.js';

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

export let customFilamentColors = loadSavedFilamentColors();

export function getColorByName(name) {
  return (
    BAMBU_PLA_MATTE_COLORS.find((c) => c.name === name) ||
    BAMBU_PLA_MATTE_COLORS[0]
  );
}

export function applyRecordFilamentColor(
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

export function applyFilamentColor(partKey, colorName, animate = true) {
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

export function stepBaseColor(direction = 1) {
  if (state.hubConnected) return;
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

export function stepFaceplateColor(direction = 1) {
  if (state.hubConnected) return;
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
