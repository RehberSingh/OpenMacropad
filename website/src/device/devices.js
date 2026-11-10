// Connected hardware as the app sees it, merged from every device source.
//
// A source is the simulator today and the Rust engine (Tauri commands) later.
// Both implement the same calls:
//   kind                      'sim' | 'hardware'
//   subscribe(fn)             fn({ probes, pico, hubModules }) on every change
//   onLive(fn)                fn({ controlId, type, value }) from the board's firmware
//   onHubInput(fn)            optional: fn({ addr, controlId, kind: 'note' | 'cc', value }) from the hub's MIDI
//   images()                  { modules: { [preset]: { version, size } }, hub: { version, size } }
//   flashModule(preset, cb)   resolves { firstFlash }; cb.onProgress({ step, fraction, done, total }), cb.onLog(line)
//   flashHub(cb)              resolves {}; same callbacks
// probes: [{ id, serial, target: null | { chipId, chipName, flashKb, uid, dip, onChip, liveState } }]
// onChip: { preset, version } | 'blank' | 'unknown'
// pico:   null | { mode: 'bootsel' | 'running', version }
// hubModules: null (unknown) | bus addresses of the modules on the running hub

// STM32G03x/G04x DBGMCU_IDCODE DEV_ID and the G030C8's flash size (RM0454)
export const G030_DEV_ID = 0x466;
export const G030_FLASH_KB = 64;
// A board must answer this long before it counts as connected, and may drop out
// this long before it counts as gone, so a wobbly SWD contact cannot flicker
const SETTLE_MS = 300;
const GRACE_MS = 250;
// A running hub that drops off USB this long keeps its place: a Pico that
// browns out restarts and is back in well under a second
const HUB_GRACE_MS = 2500;

const sources = new Map();
const listeners = new Set();
const liveListeners = new Set();
const hubInputListeners = new Set();

let settleTimer = null;
let graceTimer = null;
let hubLostAt = 0;
let hubGraceTimer = null;
let session = 0;

// What the UI reads
export const devices = {
  // 'none' | 'no-target' | 'multiple' | 'wrong-chip' | 'checking' | 'ready'
  module: { state: 'none', reason: '', probe: null, target: null, source: null, session: 0 },
  // 'none' | 'bootsel' | 'running'; modules: bus addresses, null while unknown
  hub: { state: 'none', version: null, modules: null, source: null },
};

export function onDevicesChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function onLiveInput(listener) {
  liveListeners.add(listener);
  return () => liveListeners.delete(listener);
}

export function onHubInput(listener) {
  hubInputListeners.add(listener);
  return () => hubInputListeners.delete(listener);
}

function emit() {
  listeners.forEach((listener) => listener(devices));
}

function hexId(id) {
  return `0x${id.toString(16).toUpperCase().padStart(3, '0')}`;
}

// The raw verdict for one snapshot, before settling
function judge(snapshot, source) {
  const probes = snapshot.probes || [];
  if (!probes.length) return { state: 'none', reason: 'Plug in an ST-Link' };
  if (probes.length > 1) return { state: 'multiple', reason: `${probes.length} ST-Links connected: unplug all but one`, source };
  const [probe] = probes;
  const { target } = probe;
  if (!target) return { state: 'no-target', reason: 'ST-Link found, but no board answers (power? SWD wiring?)', probe, source };
  if (target.chipId !== G030_DEV_ID || target.flashKb !== G030_FLASH_KB) {
    const name = target.chipName || `device ${hexId(target.chipId)}`;
    return { state: 'wrong-chip', reason: `${name} answered: not an STM32G030 (${G030_FLASH_KB} KB)`, probe, target, source };
  }
  return { state: 'ready', reason: '', probe, target, source };
}

// Real hardware wins over the simulator whenever it reports anything
function pickSnapshot() {
  const ordered = [...sources.entries()].sort(([a], [b]) => (b.kind === 'hardware') - (a.kind === 'hardware'));
  const moduleEntry = ordered.find(([, snap]) => snap.probes?.length) || ordered[0];
  const hubEntry = ordered.find(([, snap]) => snap.pico);
  return {
    module: moduleEntry ? judge(moduleEntry[1], moduleEntry[0]) : judge({}, null),
    hub: hubEntry ? { ...hubEntry[1].pico, modules: hubEntry[1].hubModules ?? null, source: hubEntry[0] } : null,
  };
}

function nextHub(hub) {
  const seen = hub
    ? { state: hub.mode, version: hub.version || null, modules: hub.mode === 'running' ? hub.modules : null, source: hub.source }
    : { state: 'none', version: null, modules: null, source: null };
  if (seen.state !== 'none') {
    hubLostAt = 0;
    clearTimeout(hubGraceTimer);
    hubGraceTimer = null;
    return seen;
  }
  if (devices.hub.state !== 'running') return seen;
  if (!hubLostAt) {
    hubLostAt = performance.now();
    hubGraceTimer = setTimeout(() => {
      hubGraceTimer = null;
      update();
    }, HUB_GRACE_MS);
  }
  return performance.now() - hubLostAt < HUB_GRACE_MS ? devices.hub : seen;
}

function sameBoard(a, b) {
  return a.source === b.source && a.probe?.id === b.probe?.id && a.target?.uid === b.target?.uid;
}

function update() {
  const next = pickSnapshot();
  const current = devices.module;

  devices.hub = nextHub(next.hub);

  if (next.module.state === 'ready') {
    clearTimeout(graceTimer);
    graceTimer = null;
    if (current.state === 'ready' && sameBoard(current, next.module)) {
      // Same board, new details (DIP, firmware on chip)
      devices.module = { ...next.module, session: current.session };
    } else if (current.state !== 'checking' || !sameBoard(current, next.module)) {
      devices.module = { ...next.module, state: 'checking', reason: 'Checking the board…', session: current.session };
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = null;
        const settled = pickSnapshot().module;
        if (settled.state !== 'ready') return;
        session++;
        devices.module = { ...settled, session };
        emit();
      }, SETTLE_MS);
    } else {
      devices.module = { ...next.module, state: 'checking', reason: 'Checking the board…', session: current.session };
    }
  } else {
    clearTimeout(settleTimer);
    settleTimer = null;
    if (current.state === 'ready' && next.module.state !== 'none') {
      // Contact bounce: keep the board for a moment before giving it up.
      // Unplugging the probe itself ends it at once.
      if (!graceTimer) {
        graceTimer = setTimeout(() => {
          graceTimer = null;
          const settled = pickSnapshot().module;
          if (settled.state === 'ready') return;
          devices.module = { ...settled, session: devices.module.session };
          emit();
        }, GRACE_MS);
      }
      emit();
      return;
    }
    clearTimeout(graceTimer);
    graceTimer = null;
    devices.module = { ...next.module, session: current.session };
  }
  emit();
}

export function addDeviceSource(source) {
  sources.set(source, { probes: [], pico: null, hubModules: null });
  source.subscribe((snapshot) => {
    sources.set(source, snapshot);
    update();
  });
  source.onLive((event) => {
    if (devices.module.state === 'ready' && devices.module.source === source) {
      liveListeners.forEach((listener) => listener(event));
    }
  });
  source.onHubInput?.((event) => {
    if (devices.hub.state === 'running' && devices.hub.source === source) {
      hubInputListeners.forEach((listener) => listener(event));
    }
  });
}

export function moduleSource() {
  return devices.module.source;
}

export function hubSource() {
  return devices.hub.source;
}
