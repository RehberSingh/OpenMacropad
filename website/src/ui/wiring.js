// Button / control event listeners, URL hash and resize handling.
import { playUiClickSound } from '../audio/ui.js';
import { reframeViewport, currentCameraPreset, setCameraPreset, updateCameraPresetUI } from '../core/camera.js';
import {
  cameraPresetBtns,
  explodeToggleBtn,
  highlightToggleBtn,
  hubToggleBtn,
  infoCloseBtn,
  infoToggleBtn,
  modelSelector,
  nextModelBtn,
  prevModelBtn,
  themeToggleBtn,
} from '../core/dom.js';
import { camera, controls, renderer } from '../core/scene.js';
import { applyStudioTheme, isDarkMode } from '../core/theme.js';
import { triggerHaptic } from '../core/util.js';
import { relayoutHub, setHubConnected } from '../hub/connect.js';
import {
  currentModelId,
  currentModelIndex,
  loadModel,
  loadedModels,
  stepModel,
} from '../models/carousel.js';
import { setRecordExploded } from '../models/explode.js';
import { MODELS, parseUrlState } from '../models/manifest.js';
import { updateDustPixelScale } from '../hub/snap.js';
import { state } from '../state.js';
import { highlightsEnabled, setHighlightsEnabled } from './hover.js';
import { infoPaneOpen, setInfoPaneOpen, updateCameraViewOffset } from './info-pane.js';
import { showError } from './loading.js';
import { infoTabBtns, moduleDotBtns } from './nav.js';

// Runs once from main.js, in the original load order
export function setupWiring() {
  if (prevModelBtn) {
    prevModelBtn.addEventListener('click', () => stepModel(-1));
  }

  if (explodeToggleBtn) {
    explodeToggleBtn.addEventListener('click', () => {
      const record = loadedModels.get(currentModelId);
      if (state.hubConnected || !record?.explodeGroups) return;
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
      setHubConnected(!state.hubConnected);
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

  window.addEventListener('hashchange', () => {
    if (state.hubConnected) return;
    const { modelIndex, isExploded } = parseUrlState();
    const targetModel = MODELS[modelIndex];
    if (!targetModel) return;

    const urlEpoch = ++state.urlLoadEpoch;
    state.isApplyingUrlHash = true;
    const curIdx = currentModelIndex;
    const dir = modelIndex >= curIdx ? 1 : -1;

    const afterLoad = () => {
      if (urlEpoch !== state.urlLoadEpoch || state.hubConnected || currentModelId !== targetModel.id) return;
      const record = loadedModels.get(targetModel.id);
      if (record && Boolean(record.isExploded) !== isExploded) {
        setRecordExploded(record, isExploded, true);
      }
      state.isApplyingUrlHash = false;
    };

    if (targetModel.id !== currentModelId) {
      loadModel(targetModel.id, dir).then(afterLoad).catch(() => {
        if (urlEpoch === state.urlLoadEpoch) state.isApplyingUrlHash = false;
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

  let resizeFrame = 0;
  const applyResize = () => {
    resizeFrame = 0;
    const width = window.innerWidth;
    const height = Math.max(window.innerHeight, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const unchanged = renderer.domElement.width === Math.floor(width * dpr)
      && renderer.domElement.height === Math.floor(height * dpr)
      && renderer.getPixelRatio() === dpr;
    if (unchanged) return;
    const previousAspect = camera.aspect;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    if (infoPaneOpen) {
      updateCameraViewOffset();
    }
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    updateDustPixelScale();
    relayoutHub();
    reframeViewport(previousAspect);
  };
  window.addEventListener('resize', () => {
    if (!resizeFrame) resizeFrame = requestAnimationFrame(applyResize);
  });
}
