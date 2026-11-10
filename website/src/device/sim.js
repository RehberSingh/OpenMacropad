// Simulated hardware for Debug mode: an ST-Link, a module board and a Pico that
// behave like the real engine will, including failures, so every path of the
// flashing UI can be tried without a bench.
import { CONTROL_TYPES, PRESETS, presetByName, presetControls } from './presets.js';

// Bundled firmware the simulator pretends to ship (firmware/VERSION)
const IMAGE_VERSION = '0.1.0';
const IMAGE_SIZES = {
  keys16: 18_412, keys12_enc4: 21_876, keys12_pot4: 22_340,
  keys8_fader1_enc4: 24_108, enc4_fader3: 23_560, keys8_pot4_enc4: 25_932,
};
const HUB_SIZE = 61_440;
// Seconds per step at 1× speed; weights of the whole job
const STEP_SECONDS = { connect: 0.45, erase: 0.9, program: 2.6, verify: 1.1, reset: 0.35 };
export const STEPS = ['connect', 'erase', 'program', 'verify', 'reset'];
const HUB_STEPS = ['reboot', 'program', 'verify', 'reset'];
const HUB_SECONDS = { reboot: 0.9, program: 2.4, verify: 0.8, reset: 0.5 };

export const CHIPS = {
  g030: { chipId: 0x466, chipName: 'STM32G030', flashKb: 64 },
  g071: { chipId: 0x460, chipName: 'STM32G071', flashKb: 128 },
};

function randomUid() {
  return Array.from({ length: 3 }, () => Math.floor(Math.random() * 0xffffffff).toString(16).toUpperCase().padStart(8, '0')).join('');
}

export function createSimulator() {
  const listeners = new Set();
  const liveListeners = new Set();
  const hubListeners = new Set();
  const options = {
    outcome: 'success', // 'success' | 'fail-connect' | 'fail-erase' | 'fail-program' | 'fail-verify' | 'timeout'
    speed: 1,
    chunky: false,
  };
  let probe = null; // { id, serial, target, extra }
  let extraProbe = false;
  let pico = null;
  let hubModules = null; // bus addresses the running hub reports, or null
  let job = null; // { reject, timers }
  let liveTimer = null;
  let flakyTimer = null;
  let probeCount = 0;

  const snapshot = () => ({
    probes: probe ? [probe, ...(extraProbe ? [{ id: 'sim-probe-b', serial: 'SIM-0002', target: null }] : [])] : [],
    pico,
    hubModules: pico?.mode === 'running' ? hubModules : null,
  });
  const emit = () => listeners.forEach((listener) => listener(snapshot()));
  const live = (event) => liveListeners.forEach((listener) => listener(event));

  function makeTarget({ chip = 'g030', dip = 2, onChip = 'blank', liveState = true } = {}) {
    return { ...CHIPS[chip], uid: randomUid(), dip, onChip, liveState };
  }

  // Ends the running job with an error; `kind` limits it to module or hub jobs
  function stopJob(message, step, kind) {
    if (!job || (kind && job.kind !== kind)) return;
    job.timers.forEach(clearTimeout);
    const { reject } = job;
    job = null;
    reject(Object.assign(new Error(message), { step }));
  }

  // Walks the steps, reporting progress like the engine will: smooth or in chunks
  function runSteps(kind, steps, seconds, total, cb, failAt) {
    return new Promise((resolve, reject) => {
      job = { kind, reject, timers: [] };
      const at = (delay, fn) => job.timers.push(setTimeout(fn, delay));
      let clock = 0;
      steps.forEach((step) => {
        const duration = (seconds[step] * 1000) / options.speed;
        const ticks = options.chunky ? 4 : Math.max(6, Math.round(duration / 60));
        at(clock, () => cb.onLog(`${step}…`));
        for (let tick = 1; tick <= ticks; tick++) {
          const fraction = tick / ticks;
          at(clock + (duration * tick) / ticks, () => {
            if (failAt?.step === step && fraction >= failAt.fraction) {
              if (failAt.timeout) {
                // The engine stops hearing back; give up after a while
                job.timers.forEach(clearTimeout);
                job.timers = [];
                at(4000 / options.speed, () => stopJob('No response from the target (timed out after 4 s)', step));
                return;
              }
              stopJob(failAt.message, step);
              return;
            }
            const done = step === 'program' || step === 'verify' ? Math.round(total * fraction) : 0;
            cb.onProgress({ step, fraction, done, total });
          });
        }
        clock += duration;
      });
      at(clock + 30, () => {
        job = null;
        resolve();
      });
    });
  }

  function failureFor(outcome) {
    if (outcome === 'timeout') return { step: 'program', fraction: 0.45, timeout: true };
    const step = outcome.replace('fail-', '');
    const message = {
      connect: 'Could not halt the core over SWD',
      erase: 'Flash erase failed: FLASH_SR reports a programming error',
      program: 'Write failed at 0x08003C00',
      verify: 'Verify failed: 3 bytes differ at 0x08004A10',
    }[step];
    return message ? { step, fraction: step === 'connect' ? 1 : 0.6, message } : null;
  }

  const source = {
    kind: 'sim',
    simulated: true,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
    },
    onLive(listener) {
      liveListeners.add(listener);
    },
    onHubInput(listener) {
      hubListeners.add(listener);
    },
    images() {
      const modules = {};
      PRESETS.forEach((preset) => { modules[preset.name] = { version: IMAGE_VERSION, size: IMAGE_SIZES[preset.name] }; });
      return { modules, hub: { version: IMAGE_VERSION, size: HUB_SIZE } };
    },
    async flashModule(presetName, cb) {
      if (!probe?.target) throw Object.assign(new Error('No board connected'), { step: 'connect' });
      if (job) throw Object.assign(new Error('Already flashing'), { step: 'connect' });
      const firstFlash = probe.target.onChip === 'blank';
      const total = IMAGE_SIZES[presetName];
      cb.onLog(`Writing Module ${presetByName(presetName).number} v${IMAGE_VERSION}, ${total} bytes`);
      await runSteps('module', STEPS, STEP_SECONDS, total, cb, failureFor(options.outcome));
      probe.target = { ...probe.target, onChip: { preset: presetName, version: IMAGE_VERSION } };
      cb.onLog('Verified. Target reset.');
      emit();
      return { firstFlash };
    },
    async flashHub(cb) {
      if (!pico) throw Object.assign(new Error('No Pico connected'), { step: 'reboot' });
      if (job) throw Object.assign(new Error('Already flashing'), { step: 'reboot' });
      const steps = pico.mode === 'bootsel' ? HUB_STEPS.slice(1) : HUB_STEPS;
      cb.onLog(`Installing hub v${IMAGE_VERSION}`);
      await runSteps('hub', steps, HUB_SECONDS, HUB_SIZE, cb, null);
      pico = { mode: 'running', version: IMAGE_VERSION };
      emit();
      return {};
    },
  };

  const sim = {
    source,
    options,
    get state() {
      return { probe, pico, extraProbe, busy: Boolean(job), random: Boolean(liveTimer) };
    },
    plugProbe({ chip = 'g030', dip = 2, onChip = 'blank', liveState = true, target = true } = {}) {
      probeCount++;
      probe = { id: `sim-probe-${probeCount}`, serial: `SIM-${String(probeCount).padStart(4, '0')}`, target: target ? makeTarget({ chip, dip, onChip, liveState }) : null };
      emit();
    },
    unplugProbe() {
      stopJob('ST-Link disconnected', 'program', 'module');
      this.stopRandom();
      clearInterval(flakyTimer);
      probe = null;
      extraProbe = false;
      emit();
    },
    setTarget(chip) {
      if (!probe) return;
      stopJob('Target disconnected', 'program', 'module');
      probe.target = chip ? makeTarget({ chip, dip: probe.target?.dip ?? 2, onChip: probe.target?.onChip ?? 'blank', liveState: probe.target?.liveState ?? true }) : null;
      emit();
    },
    setDip(dip) {
      if (!probe?.target) return;
      probe.target = { ...probe.target, dip };
      emit();
    },
    setOnChip(onChip) {
      if (!probe?.target) return;
      probe.target = { ...probe.target, onChip };
      emit();
    },
    setLiveState(enabled) {
      if (!probe?.target) return;
      probe.target = { ...probe.target, liveState: enabled };
      emit();
    },
    setExtraProbe(enabled) {
      extraProbe = Boolean(enabled) && Boolean(probe);
      emit();
    },
    // The target drops in and out for a moment, then settles
    flaky(duration = 1400) {
      if (!probe) this.plugProbe();
      const saved = probe.target || makeTarget();
      clearInterval(flakyTimer);
      const started = performance.now();
      flakyTimer = setInterval(() => {
        if (!probe) return clearInterval(flakyTimer);
        if (performance.now() - started > duration) {
          clearInterval(flakyTimer);
          probe.target = saved;
        } else {
          probe.target = probe.target ? null : saved;
        }
        emit();
      }, 110);
    },
    plugPico(mode = 'bootsel', version = '0.0.9') {
      pico = mode === 'bootsel' ? { mode } : { mode, version };
      emit();
    },
    unplugPico() {
      stopJob('Pico disconnected', 'program', 'hub');
      pico = null;
      emit();
    },
    // Modules on the running hub's bus, by address (null: the hub does not say)
    setHubModules(addrs) {
      hubModules = addrs ? [...addrs].sort((a, b) => a - b) : null;
      emit();
    },
    // A MIDI note or CC from the hub, as the Rust side decodes it
    sendHubInput(addr, controlId, kind, value) {
      if (pico?.mode !== 'running') return;
      hubListeners.forEach((listener) => listener({ addr, controlId, kind, value }));
    },
    // Live input from the firmware running on the board
    sendLive(controlId, type, value) {
      if (!probe?.target?.liveState || job) return;
      live({ controlId, type, value });
    },
    tapKey(controlId) {
      this.sendLive(controlId, CONTROL_TYPES.KEY, 1);
      setTimeout(() => this.sendLive(controlId, CONTROL_TYPES.KEY, 0), 140);
    },
    controls() {
      const preset = presetByName(probe?.target?.onChip?.preset);
      return preset ? presetControls(preset) : [];
    },
    controlType(controlId) {
      return this.controls().find((control) => control.id === controlId)?.type || null;
    },
    startRandom() {
      this.stopRandom();
      const values = new Map();
      liveTimer = setInterval(() => {
        const controls = this.controls();
        if (!controls.length) return;
        const control = controls[Math.floor(Math.random() * controls.length)];
        if (control.type === 'key') this.tapKey(control.id);
        else if (control.type === 'encoder') this.sendLive(control.id, CONTROL_TYPES.ENC, Math.random() < 0.5 ? -2 : 2);
        else {
          const previous = values.get(control.id) ?? 64;
          const next = Math.max(0, Math.min(127, previous + Math.round((Math.random() - 0.5) * 60)));
          values.set(control.id, next);
          this.sendLive(control.id, control.type === 'pot' ? CONTROL_TYPES.POT : CONTROL_TYPES.FADER, next);
        }
      }, 420);
    },
    stopRandom() {
      clearInterval(liveTimer);
      liveTimer = null;
    },
    reset() {
      this.stopRandom();
      clearInterval(flakyTimer);
      stopJob('Simulator turned off', 'program');
      probe = null;
      extraProbe = false;
      pico = null;
      Object.assign(options, { outcome: 'success', speed: 1, chunky: false });
      emit();
    },
  };
  return sim;
}
