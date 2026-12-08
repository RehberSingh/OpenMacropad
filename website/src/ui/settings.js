// Settings dialog: a sidebar of sections, each with its own panel of options.
import { applySoundPreference } from '../audio/engine.js';
import { playUiClickSound } from '../audio/ui.js';
import { closeAllColorArcs } from '../colors/arc-picker.js';
import { setColorDropdownOpen } from '../colors/dropdown.js';
import {
  settingsCloseBtn,
  settingSwitchInputs,
  settingsEl,
  settingsPanelEls,
  settingsTabBtns,
  settingsToggleBtn,
} from '../core/dom.js';
import { triggerHaptic } from '../core/util.js';
import { applyMotionPreference } from '../core/motion.js';
import { setHighlightsEnabled } from './hover.js';
import { setDebugMode } from './debug.js';
import { attachSettingsHelp, hideSettingsHelp, setupSettingsHelp } from './settings-help.js';
import { state } from '../state.js';

export let settingsOpen = false;
let returnFocus = null;
const backgroundInert = new Map();
const focusableSelector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';
function dialogFocusables() {
  return [...settingsEl.querySelectorAll(focusableSelector)].filter((el) => el.getClientRects().length && !el.closest('[inert]'));
}
function containFocus(event) {
  if (settingsOpen && !settingsEl.contains(event.target)) dialogFocusables()[0]?.focus();
}


// Each switch names the boolean on `state` it controls (data-setting) and is
// saved under that name, e.g. thanosSnapConnect -> macropad-thanos-snap-connect
function settingStorageKey(key) {
  return `macropad-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

export function setSettingsOpen(open) {
  if (!settingsEl || settingsOpen === open) return;
  if (open) returnFocus = document.activeElement;
  settingsOpen = open;
  // Panels that show the module on screen (Colors) catch up before it shows
  if (open) window.dispatchEvent(new CustomEvent('macropad:settings-open'));
  if (!open) hideSettingsHelp();
  settingsEl.inert = !open;
  if (open) {
    for (let node = settingsEl; node.parentElement; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node) continue;
        backgroundInert.set(sibling, sibling.inert);
        sibling.inert = true;
      }
      if (node.parentElement === document.body) break;
    }
  } else {
    backgroundInert.forEach((inert, element) => { element.inert = inert; });
    backgroundInert.clear();
  }
  settingsEl.classList.toggle('open', open);
  settingsEl.setAttribute('aria-hidden', open ? 'false' : 'true');
  if (settingsToggleBtn) {
    settingsToggleBtn.classList.toggle('active', open);
    settingsToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  if (open) {
    closeAllColorArcs();
    setColorDropdownOpen(false);
    (settingsTabBtns.find((btn) => btn.classList.contains('active')) || settingsCloseBtn)?.focus({
      preventScroll: true,
    });
  } else if (settingsEl.contains(document.activeElement)) {
    (returnFocus?.isConnected ? returnFocus : settingsToggleBtn)?.focus({ preventScroll: true });
  }
}

function selectSettingsSection(section) {
  hideSettingsHelp();
  settingsTabBtns.forEach((btn) => {
    const active = btn.dataset.section === section;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.tabIndex = active ? 0 : -1;
  });
  settingsPanelEls.forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.section === section);
  });
}

const EXCLUSIVE_THEME_SETTINGS = ['tsukiyoTheme', 'simpsonsTheme'];

export function setSetting(key, enabled) {
  state[key] = Boolean(enabled);
  // Printed module themes are mutually exclusive so only one set of parts mounts on Modules 1–5
  if (state[key] && EXCLUSIVE_THEME_SETTINGS.includes(key)) {
    for (const other of EXCLUSIVE_THEME_SETTINGS) {
      if (other === key || !state[other]) continue;
      state[other] = false;
      settingSwitchInputs.forEach((input) => {
        if (input.dataset.setting === other) input.checked = false;
      });
      try {
        localStorage.setItem(settingStorageKey(other), 'false');
      } catch {
        // Ignore
      }
    }
  }
  window.dispatchEvent(new CustomEvent('macropad:setting-change', { detail: key }));
  if (key === 'soundEnabled') applySoundPreference();
  if (key === 'reduceMotion') applyMotionPreference();
  if (key === 'debugMode') setDebugMode(state.debugMode);
  if (key === 'highlightsEnabled') setHighlightsEnabled(state.highlightsEnabled);
  settingSwitchInputs.forEach((input) => {
    if (input.dataset.setting === key) input.checked = state[key];
  });
  try {
    localStorage.setItem(settingStorageKey(key), state[key] ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

// Loads the saved choice into `state` and keeps the switch and `state` in step
function wireSettingSwitch(input) {
  const key = input.dataset.setting;
  // The legacy query is an explicit opt-in; a saved toggle choice wins.
  if (key === 'debugMode') state.debugMode = new URLSearchParams(window.location.search).has('debug');
  try {
    let saved = localStorage.getItem(settingStorageKey(key));
    if (key === 'highlightsEnabled' && saved === null) saved = localStorage.getItem('macropad_highlights');
    if (saved !== null) state[key] = saved === 'true';
  } catch {
    // Ignore
  }
  input.checked = Boolean(state[key]);
  input.addEventListener('change', () => {
    triggerHaptic(5);
    setSetting(key, input.checked);
    playUiClickSound('toggle', input.checked);
  });
}

function wireSettingsTab(btn) {
  btn.addEventListener('click', () => {
    if (btn.classList.contains('active')) return;
    triggerHaptic(4);
    playUiClickSound('toggle', true);
    selectSettingsSection(btn.dataset.section);
  });
  // Arrow keys move between sections, like the info pane tabs
  btn.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const idx = settingsTabBtns.indexOf(btn);
    const next = settingsTabBtns[(idx + step + settingsTabBtns.length) % settingsTabBtns.length];
    selectSettingsSection(next.dataset.section);
    next.focus({ preventScroll: true });
  });
}

// Adds a section after startup (the desktop app's Hardware tab). The tab and
// panel use the same markup as index.html; switches load their saved state.
export function addSettingsSection(tabBtn, panelEl) {
  settingsEl.querySelector('.settings-tabs').append(tabBtn);
  settingsEl.querySelector('.settings-content').append(panelEl);
  settingsTabBtns.push(tabBtn);
  settingsPanelEls.push(panelEl);
  wireSettingsTab(tabBtn);
  panelEl.querySelectorAll('.settings-switch[data-setting]').forEach((input) => {
    settingSwitchInputs.push(input);
    wireSettingSwitch(input);
    attachSettingsHelp(input);
  });
}

// Runs once from main.js, in the original load order
export function setupSettings() {
  setupSettingsHelp();
  settingsEl.inert = true;
  document.addEventListener('focusin', containFocus);
  settingsEl.addEventListener('keydown', (event) => {
    if (!settingsOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setSettingsOpen(false);
    } else if (event.key === 'Tab') {
      const items = dialogFocusables();
      const first = items[0];
      const last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    }
  });
  settingSwitchInputs.forEach(wireSettingSwitch);
  if (state.simpsonsTheme && state.tsukiyoTheme) {
    state.tsukiyoTheme = false;
    settingSwitchInputs.forEach((input) => {
      if (input.dataset.setting === 'tsukiyoTheme') input.checked = false;
    });
  }

  setDebugMode(state.debugMode);
  setHighlightsEnabled(state.highlightsEnabled);

  settingsToggleBtn?.addEventListener('click', () => {
    triggerHaptic(5);
    playUiClickSound('drawer', !settingsOpen);
    setSettingsOpen(!settingsOpen);
  });

  const close = () => {
    triggerHaptic(5);
    playUiClickSound('drawer', false);
    setSettingsOpen(false);
  };
  settingsCloseBtn?.addEventListener('click', close);
  settingsEl?.querySelector('.settings-backdrop')?.addEventListener('click', close);

  settingsTabBtns.forEach(wireSettingsTab);
  const active = settingsTabBtns.find((btn) => btn.classList.contains('active'));
  if (active) selectSettingsSection(active.dataset.section);
}
