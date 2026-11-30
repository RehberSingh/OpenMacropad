// Keyboard shortcuts.
import * as THREE from 'three';
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs, colorArcs } from '../colors/arc-picker.js';
import { colorDropdownOpen, setColorDropdownOpen } from '../colors/dropdown.js';
import { stepBaseColor, stepFaceplateColor } from '../colors/filaments.js';
import { currentCameraPreset, resetCameraView, setCameraPreset } from '../core/camera.js';
import { applyStudioTheme, isDarkMode } from '../core/theme.js';
import { triggerHaptic } from '../core/util.js';
import { setHubConnected } from '../hub/connect.js';
import { currentModelId, loadedModels, stepModel } from '../models/carousel.js';
import { applyRecordExplodeProgress, setRecordExploded } from '../models/explode.js';
import { state } from '../state.js';
import { openStudio } from '../studio/index.js';
import { highlightsEnabled } from './hover.js';
import { infoPaneOpen, setInfoPaneOpen } from './info-pane.js';
import { moduleBrowserOpen, toggleModuleBrowser } from './module-browser.js';
import { setSetting, setSettingsOpen, settingsOpen } from './settings.js';

// Runs once from main.js, in the original load order
export function setupKeyboard() {
  window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    // The Layout Studio has its own keys (studio/index.js)
    if (state.studioOpen || state.arOpen) return;
    if (!state.singleKeyShortcuts && event.key.length === 1) return;
    const target = event.target;
    if (target?.isContentEditable || target?.closest?.('input, textarea, select, [role="slider"], [role="tablist"], [role="toolbar"]')) return;
    if (event.repeat && event.key !== '[' && event.key !== ']') return;
    // The settings dialog keeps the keyboard to itself until it is closed
    if (settingsOpen) {
      if (event.key === 'Escape') {
        triggerHaptic(5);
        playUiClickSound('drawer', false);
        setSettingsOpen(false);
      }
      return;
    }
    // The module browser handles its own keys (Escape, arrows between cards)
    if (moduleBrowserOpen) return;
    // Flash mode handles its own keys; only theme, glow and camera reset pass through
    if (state.flashMode && !'rRdDhH'.includes(event.key)) return;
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
      setSetting('highlightsEnabled', !highlightsEnabled);
    } else if (event.key === 'p' || event.key === 'P') {
      triggerHaptic(6);
      setHubConnected(!state.hubConnected);
    } else if ((event.key === 'i' || event.key === 'I') && !state.hubConnected) {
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
    } else if ((event.key === 'g' || event.key === 'G') && !state.hubConnected) {
      toggleModuleBrowser();
    } else if (event.key === 'b' || event.key === 'B') {
      triggerHaptic(6);
      openStudio();
    } else if (event.key === 'v' || event.key === 'V') {
      const views = ['hero', 'top', 'side'];
      const curIdx = views.indexOf(currentCameraPreset);
      const nextView = views[(curIdx + 1) % views.length];
      playUiClickSound('toggle', true);
      setCameraPreset(nextView, true);
    } else if ((event.key === 'e' || event.key === 'E') && !state.hubConnected) {
      const record = loadedModels.get(currentModelId);
      if (record?.explodeGroups) {
        triggerHaptic(6);
        const isCurrentlyExploded = Boolean(record.isExploded);
        setRecordExploded(record, !isCurrentlyExploded, true);
      }
    } else if ((event.key === '[' || event.key === ']') && !state.hubConnected && (loadedModels.get(currentModelId)?.explodeProgress || 0) > 0.005) {
      const record = loadedModels.get(currentModelId);
      if (record?.explodeGroups) {
        const step = event.key === ']' ? 0.05 : -0.05;
        const nextProgress = THREE.MathUtils.clamp((record.explodeProgress || 0) + step, 0, 1);
        applyRecordExplodeProgress(record, nextProgress);
      }
    }
  });
}
