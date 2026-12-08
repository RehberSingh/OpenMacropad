// Entry point: runs module setup in order, the render loop and init().
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { setupArcPicker, updateColorPickerUI } from './colors/arc-picker.js';
import { setupDropdown } from './colors/dropdown.js';
import {
  camera,
  contactShadow,
  controls,
  invalidateShadows,
  renderer,
  scene,
  updateShadowsIfMoved,
} from './core/scene.js';
import { setupTheme } from './core/theme.js';
import { renderHubLabels, renderHubTray, updateHubLabelPositions } from './hub/hud.js';
import { runFrameHooks } from './core/frame-hooks.js';
import { hubAttachedIds } from './hub/layout.js';
import { setupHubStage, singleShadowFade, updateHubBay } from './hub/stage.js';
import { gestures, setupGestures } from './interaction/gestures.js';
import { updateLayerCalloutsPositions } from './models/callouts.js';
import { currentModel, currentModelId, loadModel, loadedModels } from './models/carousel.js';
import { setupExplode } from './models/explode.js';
import { loadManifest } from './models/manifest.js';
import { preloadAllModels } from './models/preload.js';
import { hardwareModels, setupCustomModules } from './models/custom.js';
import { setupStudio } from './studio/index.js';
import { setupTsukiyoTheme } from './themes/tsukiyo.js';
import { setupAR } from './ar/index.js';
import { state } from './state.js';
import { onDebugModeChange, setupDebug } from './ui/debug.js';
import { flushHover, setupHover } from './ui/hover.js';
import { setupInfoPane } from './ui/info-pane.js';
import { setupKeyboard } from './ui/keyboard.js';
import { setupModuleBrowser } from './ui/module-browser.js';
import { setLoading, setupLoading, showError } from './ui/loading.js';
import { renderInfoTabBtns, renderModelSelector, renderModuleDots } from './ui/nav.js';
import { setupSettings } from './ui/settings.js';
import { setupColorsSettings } from './ui/colors-settings.js';
import { setupWiring } from './ui/wiring.js';

import { motionReduced, setupMotion } from './core/motion.js';
import { getCanvasRect, setupViewport } from './core/viewport.js';
import { setupDesktopFeatures } from './device/platform.js';
import { createFrameProfile } from './core/profile.js';
let frameProfile = null;
let hoverFactor = 1;

function animate(timeMs) {
  getCanvasRect(renderer.domElement);
  const cpuStart = frameProfile ? performance.now() : 0;
  const t = (timeMs || performance.now()) * 0.001;
  const record = loadedModels.get(currentModelId);
  if (state.hubConnected || state.hubTimeline) {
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
    const wave = motionReduced() ? 0 : Math.sin(t * 1.45);
    const sway = motionReduced() ? 0 : Math.cos(t * 1.05);
    record.root.position.y = record.baseRootY + wave * 0.0016 * hoverFactor;
    record.root.rotation.z = record.baseRootRotZ + sway * 0.0045 * hoverFactor;
    if (contactShadow.material) {
      contactShadow.material.opacity = (0.94 - wave * 0.06 * hoverFactor) * singleShadowFade.value;
    }
  }

  updateHubBay(motionReduced() ? 0 : t);
  flushHover();
  controls.update();
  updateShadowsIfMoved();
  // The snap dissolve eats into the shadow casters without moving them
  loadedModels.forEach((entry) => {
    if (entry.snap) invalidateShadows();
  });
  const shadowUpdate = renderer.shadowMap.needsUpdate;
  renderer.render(scene, camera);
  updateLayerCalloutsPositions();
  updateHubLabelPositions();
  runFrameHooks(timeMs);
  frameProfile?.record(timeMs, performance.now() - cpuStart, renderer, scene, shadowUpdate);
}

onDebugModeChange((enabled) => {
  frameProfile = enabled ? createFrameProfile() : null;
  if (enabled) {
    window.__macropad = {
      frameProfile,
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
      // The module on screen's record (materials, parts), for tests
      get record() {
        return loadedModels.get(currentModelId);
      },
      get interactiveMeshes() {
        return state.interactiveMeshes;
      },
    };
  } else {
    delete window.__macropad;
  }
});

setupViewport(renderer.domElement);
setupLoading();
setupTheme();
setupHover();
setupInfoPane();
setupArcPicker();
setupDropdown();
setupHubStage();
setupGestures();
setupDebug();
setupWiring();
setupExplode();
setupKeyboard();
setupSettings();
setupTsukiyoTheme();
setupColorsSettings();
setupModuleBrowser();
setupMotion();
setupDesktopFeatures();
setupCustomModules();
setupStudio();
setupAR();

// The viewer stops drawing while hidden or covered by the Layout Studio; the AR
// view runs its own loop on the same renderer
function syncRenderLoop() {
  if (state.arOpen) return;
  frameProfile?.reset();
  renderer.setAnimationLoop(document.hidden || state.studioOpen ? null : animate);
}
syncRenderLoop();
document.addEventListener('visibilitychange', syncRenderLoop);
window.addEventListener('macropad:studio-change', syncRenderLoop);
window.addEventListener('macropad:ar-change', syncRenderLoop);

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

  state.loader = new GLTFLoader();
  state.loader.setMeshoptDecoder(MeshoptDecoder);

  await loadManifest();
  const hubButton = document.getElementById('hub-toggle');
  if (hubButton) hubButton.disabled = true;
  renderModuleDots();
  renderInfoTabBtns();
  renderModelSelector();
  hardwareModels().forEach((model) => hubAttachedIds.add(model.id));
  renderHubLabels();
  renderHubTray();
  updateColorPickerUI();

  try {
    await preloadAllModels();
  } catch (error) {
    setLoading(false);
    showError(error);
  }
}

init();
