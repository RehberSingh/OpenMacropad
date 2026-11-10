// Real hardware, through the Rust side (src-tauri/src/device): the ST-Link and
// its module, and the Pico. Implements the device source interface documented
// in devices.js, the same one the simulator implements.
import { Channel, invoke } from '@tauri-apps/api/core';
import { CONTROL_TYPES, PRESETS, presetControls } from './presets.js';

const ENCODER_STEP_MAX = 127;

// Signed difference of two 16-bit counters that may have wrapped
function wrapDelta(now, before) {
  return ((now - before + 0x8000) & 0xffff) - 0x8000;
}

// The firmware publishes whole LiveState records; the UI wants one event per
// control that changed, like the bus reports (plan §8.4)
function liveEvents(state, previous) {
  const preset = PRESETS.find((entry) => entry.number === state.preset);
  if (!preset) return [];
  const prev = previous?.preset === state.preset ? previous : null;
  const controls = presetControls(preset);
  const events = [];
  controls.forEach((control) => {
    if (control.type !== 'key' && control.type !== 'encoder') return;
    const bit = 1 << control.id;
    const pressed = Boolean(state.pressed & bit);
    if (pressed !== Boolean(prev && prev.pressed & bit)) {
      const type = control.type === 'encoder' ? CONTROL_TYPES.ENC_PUSH : CONTROL_TYPES.KEY;
      events.push({ controlId: control.id, type, value: pressed ? 1 : 0 });
    }
  });
  if (state.analogValid) {
    controls.filter((c) => c.type === 'pot' || c.type === 'fader').forEach((control, i) => {
      const value = state.analog[i];
      if (value === 0xff || (prev?.analogValid && prev.analog[i] === value)) return;
      events.push({ controlId: control.id, type: control.type === 'pot' ? CONTROL_TYPES.POT : CONTROL_TYPES.FADER, value });
    });
  }
  if (state.encoderValid && prev?.encoderValid) {
    controls.filter((c) => c.type === 'encoder').forEach((control, i) => {
      let delta = wrapDelta(state.encoder[i], prev.encoder[i]);
      while (delta !== 0) {
        const step = Math.max(-ENCODER_STEP_MAX, Math.min(ENCODER_STEP_MAX, delta));
        events.push({ controlId: control.id, type: CONTROL_TYPES.ENC, value: step });
        delta -= step;
      }
    });
  }
  return events;
}

function flashError(error) {
  return Object.assign(new Error(error?.message || String(error)), { step: error?.step || 'connect' });
}

function progressChannel(cb) {
  const channel = new Channel();
  channel.onmessage = (event) => {
    if (event.kind === 'log') cb.onLog(event.line);
    else cb.onProgress({ step: event.step, fraction: event.fraction, done: event.done, total: event.total });
  };
  return channel;
}

// Null outside the Tauri shell (the browser tests fake the shell without IPC)
export async function createHardwareSource() {
  if (typeof window.__TAURI_INTERNALS__?.invoke !== 'function') return null;
  const listeners = new Set();
  const liveListeners = new Set();
  const hubListeners = new Set();
  let snapshot = { probes: [], pico: null, hubModules: null };
  let images = { modules: {}, hub: { version: '', size: null } };
  let previousLive = null;

  const refreshImages = async () => {
    images = (await invoke('firmware_images').catch(() => null)) || images;
  };
  await refreshImages();

  const source = {
    kind: 'hardware',
    simulated: false,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot);
    },
    onLive(listener) {
      liveListeners.add(listener);
    },
    onHubInput(listener) {
      hubListeners.add(listener);
    },
    images() {
      return images;
    },
    async flashModule(preset, cb) {
      try {
        return await invoke('flash_module', { preset, progress: progressChannel(cb) });
      } catch (error) {
        throw flashError(error);
      } finally {
        previousLive = null;
        await refreshImages();
      }
    },
    async flashHub(cb) {
      try {
        await invoke('flash_hub', { progress: progressChannel(cb) });
        return {};
      } catch (error) {
        throw flashError(error);
      } finally {
        await refreshImages();
      }
    },
  };

  const events = new Channel();
  events.onmessage = (event) => {
    if (event.kind === 'live') {
      liveEvents(event.live, previousLive).forEach((live) => liveListeners.forEach((listener) => listener(live)));
      previousLive = event.live;
      return;
    }
    if (event.kind === 'hubInput') {
      hubListeners.forEach((listener) => listener(event.input));
      return;
    }
    if (event.kind === 'probes') {
      snapshot = { ...snapshot, probes: event.probes };
      if (!event.probes.some((probe) => probe.target?.liveState)) previousLive = null;
    } else if (event.kind === 'pico') {
      snapshot = { ...snapshot, pico: event.pico };
    } else if (event.kind === 'hubModules') {
      snapshot = { ...snapshot, hubModules: event.modules };
    }
    listeners.forEach((listener) => listener(snapshot));
  };
  await invoke('device_watch', { channel: events });
  return source;
}

export { liveEvents, wrapDelta };
