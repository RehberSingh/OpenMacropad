// Loads every module up front.
import * as THREE from 'three';
import { gsap } from 'gsap';
import {
  DEFAULT_FILAMENT_COLORS,
  applyRecordFilamentColor,
  customFilamentColors,
  getColorByName,
} from '../colors/filaments.js';
import { frameModel } from '../core/camera.js';
import { camera, positionLightsAndShadows, renderer, scene } from '../core/scene.js';
import { activateModelRecord, loadedModels } from './carousel.js';
import { setRecordExploded } from './explode.js';
import { MODELS, parseUrlState, syncUrlHash } from './manifest.js';
import { prepareModelRecord } from './prepare.js';
import { state } from '../state.js';
import { setLoading, setLoadingProgress } from '../ui/loading.js';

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

export async function preloadAllModels() {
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
        state.loader.loadAsync(`${cleanBase}${glbPath}`, (event) => {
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
  state.hasFramedOnce = true;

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
