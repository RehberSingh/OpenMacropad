// Macros in the desktop app: the editor panel, markers on the modules, and the
// ring a control shows when its macro runs. The macros themselves run in the
// Rust side (src-tauri/src/macros/), window open or not; this is the editor.
import '../../styles/macros.css';
import { state } from '../../state.js';
import { setSetting } from '../../ui/settings.js';
import { describeBinding } from './catalog.js';
import { pulseControl, setupControlPicking, setupMarkers } from './controls.js';
import { closeMacros, macrosOpen, openMacros, selectControl, setMacrosAvailable, setupMacroPanel } from './panel.js';
import { DEFAULT_PROFILE, mutate, onNotice, onStoreChange, platform, profile, setupStore, store } from './store.js';

let markers = new Map();

// What each control shows while the editor is open, worked out once per change
function buildMarkers() {
  markers = new Map();
  if (!store.config) return;
  const plat = platform();
  const add = (profileId, inherited) => {
    profile(profileId)?.bindings.forEach((b) => {
      if ((b.layer || '') !== store.layer) return;
      const key = `${b.addr}:${b.control}`;
      if (markers.has(key)) return;
      markers.set(key, { text: describeBinding(b, plat), inherited, selected: false });
    });
  };
  add(store.profileId, false);
  if (store.profileId !== DEFAULT_PROFILE) add(DEFAULT_PROFILE, true);
  const sel = store.selection;
  if (sel) {
    const key = `${sel.addr}:${sel.control}`;
    markers.set(key, { ...(markers.get(key) || { text: '', inherited: false }), selected: true });
  }
}

export async function setupMacros(overlay) {
  const topControls = document.getElementById('top-left-controls') || overlay;
  setupMacroPanel(overlay, topControls);
  setupMarkers(overlay, () => markers);
  setupControlPicking({
    onPick: (control) => selectControl(control),
    onContextPick: (control) => openMacros(control),
  });
  onStoreChange((reason) => {
    if (reason !== 'status' && reason !== 'log') {
      buildMarkers();
      if (store.config) {
        const ignore = store.config.settings?.ignoreEncoderClick !== false;
        if (Boolean(state.ignoreEncoderClick) !== ignore) setSetting('ignoreEncoderClick', ignore);
      }
    }
  });
  window.addEventListener('macropad:setting-change', (event) => {
    if (event.detail !== 'ignoreEncoderClick' || !store.config) return;
    const ignore = Boolean(state.ignoreEncoderClick);
    if ((store.config.settings?.ignoreEncoderClick !== false) !== ignore) {
      mutate((config) => {
        config.settings ||= {};
        config.settings.ignoreEncoderClick = ignore;
      });
    }
  });
  onNotice((notice) => {
    if (notice.kind === 'fired' || notice.kind === 'error') pulseControl(notice.addr, notice.control, notice.kind === 'error');
  });
  try {
    await setupStore();
  } catch (error) {
    setMacrosAvailable(false);
    console.warn('[OpenMacropad] Macros unavailable:', error);
  }
}

export { closeMacros, macrosOpen, openMacros };
