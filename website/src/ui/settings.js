// Settings dialog: a sidebar of sections, each with its own panel of options.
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
import { state } from '../state.js';

export let settingsOpen = false;

// Each switch names the boolean on `state` it controls (data-setting) and is
// saved under that name, e.g. thanosSnapConnect -> macropad-thanos-snap-connect
function settingStorageKey(key) {
  return `macropad-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

export function setSettingsOpen(open) {
  if (!settingsEl || settingsOpen === open) return;
  settingsOpen = open;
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
    settingsToggleBtn?.focus({ preventScroll: true });
  }
}

function selectSettingsSection(section) {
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

export function setSetting(key, enabled) {
  state[key] = Boolean(enabled);
  settingSwitchInputs.forEach((input) => {
    if (input.dataset.setting === key) input.checked = state[key];
  });
  try {
    localStorage.setItem(settingStorageKey(key), state[key] ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

// Runs once from main.js, in the original load order
export function setupSettings() {
  settingSwitchInputs.forEach((input) => {
    const key = input.dataset.setting;
    try {
      const saved = localStorage.getItem(settingStorageKey(key));
      if (saved !== null) state[key] = saved === 'true';
    } catch {
      // Ignore
    }
    input.checked = Boolean(state[key]);
    input.addEventListener('change', () => {
      triggerHaptic(5);
      playUiClickSound('toggle', input.checked);
      setSetting(key, input.checked);
    });
  });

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

  settingsTabBtns.forEach((btn, idx) => {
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
      const next = settingsTabBtns[(idx + step + settingsTabBtns.length) % settingsTabBtns.length];
      selectSettingsSection(next.dataset.section);
      next.focus({ preventScroll: true });
    });
  });
  const active = settingsTabBtns.find((btn) => btn.classList.contains('active'));
  if (active) selectSettingsSection(active.dataset.section);
}
