// Optional diagnostics controlled by Settings > Developer.
import { updateAccessibleControls } from './accessible-controls.js';
import { hideTooltip } from './hover.js';
import { state } from '../state.js';

const listeners = new Set();
export function onDebugModeChange(listener) { listeners.add(listener); }

export function setDebugMode(enabled) {
  state.debugMode = Boolean(enabled);
  if (!state.debugMode) hideTooltip();
  const panel = document.getElementById('accessible-controls');
  if (panel) {
    if (!state.debugMode && panel.contains(document.activeElement)) document.getElementById('settings-toggle')?.focus();
    panel.hidden = !state.debugMode;
    if (!state.debugMode) panel.open = false;
  }
  updateAccessibleControls();
  listeners.forEach((listener) => listener(state.debugMode));
}

export function setupDebug() { setDebugMode(state.debugMode); }
