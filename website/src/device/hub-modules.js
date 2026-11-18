// The modules on the hub's bus, in the hub view. A running hub reports the bus
// addresses present (its DIP switch, 1–16), and Macropad N sits at address N.
// Plugging or unplugging a module on the bus plugs or unplugs it on screen; a
// hub that reports nothing (old firmware, log port busy) keeps every module, as
// a preview layout.
import { setHubModuleAttached } from '../hub/attach.js';
import { syncHubAttachUI } from '../hub/hud.js';
import { hubAttachedIds } from '../hub/layout.js';
import { loadedModels } from '../models/carousel.js';
import { MODELS } from '../models/manifest.js';
import { hardwareModels } from '../models/custom.js';
import { state } from '../state.js';
import { devices } from './devices.js';

export function modelForAddress(addr) {
  return MODELS.find((model) => model.slug === `module-${addr}`) || null;
}

// Bus addresses present, or null while the hub does not say
export function hubBusModules() {
  return devices.hub.state === 'running' && Array.isArray(devices.hub.modules) ? devices.hub.modules : null;
}

let synced;

// Applies the bus to the hub view once per change, so the Demo bus chips stay
// free to play with while the hub reports nothing
export function syncHubModules() {
  const addrs = hubBusModules();
  const key = addrs ? addrs.join(',') : null;
  if (key === synced) return;
  synced = key;
  const wanted = new Set(addrs ? addrs.map((addr) => modelForAddress(addr)?.id).filter(Boolean) : hardwareModels().map((model) => model.id));
  document.body.classList.toggle('hub-live', Boolean(addrs));
  if (!state.hubConnected) {
    hubAttachedIds.clear();
    wanted.forEach((id) => hubAttachedIds.add(id));
    syncHubAttachUI();
    return;
  }
  hardwareModels().forEach((model) => {
    if (loadedModels.has(model.id) && wanted.has(model.id) !== hubAttachedIds.has(model.id)) {
      setHubModuleAttached(model.id, wanted.has(model.id));
    }
  });
}

// "Macropad 5", "Macropad 5 and Macropad 6", or "No modules"
export function hubModulesText() {
  const addrs = hubBusModules();
  if (!addrs) return null;
  if (!addrs.length) return 'No modules on the bus';
  const names = addrs.map((addr) => modelForAddress(addr)?.name || `Address ${addr}`);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
