// Audio context, master bus, noise buffers and synthesis primitives.
import * as THREE from 'three';
import { state } from '../state.js';

// ---------------------------------------------------------------------------
// Physical-Modeling Studio Acoustic Synthesizer
// ---------------------------------------------------------------------------

let audioCtx = null;
let masterBus = null;
let masterOutput = null;

export function applySoundPreference() {
  if (!masterOutput || !audioCtx) return;
  masterOutput.gain.cancelScheduledValues(audioCtx.currentTime);
  masterOutput.gain.setTargetAtTime(state.soundEnabled ? 1.08 : 0, audioCtx.currentTime, 0.015);
}
let whiteNoiseBuffer = null;
export let pinkNoiseBuffer = null;
let brownNoiseBuffer = null;

function buildNoiseBuffers(ctx) {
  const sampleRate = ctx.sampleRate;
  const durationSec = 0.45;
  const length = Math.floor(sampleRate * durationSec);

  whiteNoiseBuffer = ctx.createBuffer(1, length, sampleRate);
  pinkNoiseBuffer = ctx.createBuffer(1, length, sampleRate);
  brownNoiseBuffer = ctx.createBuffer(1, length, sampleRate);

  const white = whiteNoiseBuffer.getChannelData(0);
  const pink = pinkNoiseBuffer.getChannelData(0);
  const brown = brownNoiseBuffer.getChannelData(0);

  // Paul Kellet 1/f pink noise filter state + leaky integrator for brown noise
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  let lastBrown = 0;

  for (let i = 0; i < length; i += 1) {
    const w = Math.random() * 2 - 1;
    white[i] = w;

    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.19;
    b6 = w * 0.115926;

    lastBrown = (lastBrown + 0.025 * w) / 1.025;
    brown[i] = THREE.MathUtils.clamp(lastBrown * 3.2, -1, 1);
  }
}

function createEnclosureImpulseBuffer(ctx) {
  const sampleRate = ctx.sampleRate;
  const duration = 0.058; // 58ms close-mic PLA enclosure + studio desk early reflections
  const length = Math.floor(sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, sampleRate);
  const left = impulse.getChannelData(0);
  const right = impulse.getChannelData(1);

  // Discrete early reflections (internal PLA cavity walls + FR4 plate + wooden desk bounce)
  const taps = [
    { timeMs: 0.9, gainL: 0.52, gainR: 0.46 },
    { timeMs: 2.1, gainL: -0.34, gainR: -0.38 },
    { timeMs: 3.8, gainL: 0.28, gainR: 0.22 },
    { timeMs: 6.4, gainL: -0.19, gainR: 0.24 },
    { timeMs: 10.2, gainL: 0.15, gainR: -0.16 },
    { timeMs: 15.8, gainL: 0.11, gainR: 0.12 },
    { timeMs: 23.5, gainL: -0.07, gainR: -0.08 },
    { timeMs: 34.0, gainL: 0.04, gainR: 0.05 },
  ];

  taps.forEach(({ timeMs, gainL, gainR }) => {
    const idx = Math.floor((timeMs / 1000) * sampleRate);
    if (idx < length) {
      left[idx] += gainL;
      right[idx] += gainR;
    }
  });

  // Warm damped micro-room tail
  let lpL = 0;
  let lpR = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / length;
    const env = Math.pow(1 - t, 3.4) * 0.14;
    const nL = (Math.random() * 2 - 1) * env;
    const nR = (Math.random() * 2 - 1) * env;
    lpL = lpL * 0.68 + nL * 0.32;
    lpR = lpR * 0.68 + nR * 0.32;
    left[i] += lpL;
    right[i] += lpR;
  }

  return impulse;
}

export function ensureAudioContext() {
  if (!state.soundEnabled) return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended' || audioCtx.state === 'interrupted') {
    audioCtx.resume().catch(() => {});
  }
  if (!whiteNoiseBuffer && audioCtx) {
    buildNoiseBuffers(audioCtx);
  }
  if (!masterBus && audioCtx) {
    const input = audioCtx.createGain();
    input.gain.value = 1.0;

    // Sub-bass DC / rumble blocker
    const highpass = audioCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 32;
    highpass.Q.value = 0.707;

    // Subtle woody body warmth around 210 Hz
    const bodyWarmth = audioCtx.createBiquadFilter();
    bodyWarmth.type = 'peaking';
    bodyWarmth.frequency.value = 210;
    bodyWarmth.Q.value = 1.1;
    bodyWarmth.gain.value = 2.2;

    // Dry signal path
    const dryGain = audioCtx.createGain();
    dryGain.gain.value = 0.88;

    // Close-mic enclosure & desk reflection path
    const convolver = audioCtx.createConvolver();
    convolver.buffer = createEnclosureImpulseBuffer(audioCtx);
    const wetFilter = audioCtx.createBiquadFilter();
    wetFilter.type = 'lowpass';
    wetFilter.frequency.value = 3400;
    const wetGain = audioCtx.createGain();
    wetGain.gain.value = 0.24;

    // Studio compressor / peak limiter so rapid clicks & chords never clip
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -11;
    compressor.knee.value = 10;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.0015;
    compressor.release.value = 0.075;

    const masterOut = audioCtx.createGain();
    masterOutput = masterOut;
    masterOut.gain.value = state.soundEnabled ? 1.08 : 0;

    input.connect(highpass);
    highpass.connect(bodyWarmth);

    bodyWarmth.connect(dryGain);
    dryGain.connect(compressor);

    bodyWarmth.connect(convolver);
    convolver.connect(wetFilter);
    wetFilter.connect(wetGain);
    wetGain.connect(compressor);

    compressor.connect(masterOut);
    masterOut.connect(audioCtx.destination);

    masterBus = input;
  }
  return audioCtx;
}

export function getControlPan(node, definition) {
  if (node && node.position) {
    // Map local X coordinate (~ -0.045m .. +0.045m) to subtle stereo pan (-0.28 .. +0.28)
    return THREE.MathUtils.clamp(node.position.x * 5.2, -0.28, 0.28);
  }
  const match = definition?.name?.match(/(\d+)$/);
  if (match) {
    const idx = Number.parseInt(match[1], 10);
    return (((idx - 1) % 4) - 1.5) * 0.12;
  }
  return 0;
}

const voiceTargets = new WeakMap();
export const audioResources = { sources: 0, panners: 0 };

// A destination can be shared by many grains scheduled at different times.
// Release it only after every source has ended, preserving the full tail.
export function ownAudioSource(dest, source, nodes) {
  const owner = voiceTargets.get(dest);
  if (owner) owner.sources++;
  audioResources.sources++;
  source.addEventListener('ended', () => {
    nodes.forEach((node) => node.disconnect());
    audioResources.sources--;
    if (owner && --owner.sources === 0) {
      dest.disconnect();
      voiceTargets.delete(dest);
      audioResources.panners--;
    }
  }, { once: true });
}

export function createVoiceTarget(ctx, pan = 0) {
  const dest = masterBus || ctx.destination;
  if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.005) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = THREE.MathUtils.clamp(pan, -1, 1);
    panner.connect(dest);
    voiceTargets.set(panner, { sources: 0 });
    audioResources.panners++;
    return panner;
  }
  return dest;
}

export function triggerNoiseBurst(
  ctx,
  dest,
  {
    color = 'pink',
    startTime,
    attack = 0.0006,
    duration = 0.012,
    filterType = 'bandpass',
    freq = 1200,
    endFreq = null,
    q = 2.0,
    peakGain = 0.2,
  },
) {
  const buffer =
    color === 'white'
      ? whiteNoiseBuffer
      : color === 'brown'
        ? brownNoiseBuffer
        : pinkNoiseBuffer;
  if (!buffer) return;

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  const safeStartFreq = Math.max(24, Math.min(freq, ctx.sampleRate * 0.45));
  filter.frequency.setValueAtTime(safeStartFreq, startTime);
  if (endFreq && endFreq !== freq) {
    const safeEndFreq = Math.max(24, Math.min(endFreq, ctx.sampleRate * 0.45));
    filter.frequency.exponentialRampToValueAtTime(safeEndFreq, startTime + duration);
  }
  filter.Q.setValueAtTime(q, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.00001, startTime);
  gain.gain.linearRampToValueAtTime(
    Math.max(0.0001, peakGain),
    startTime + Math.min(attack, duration * 0.45),
  );
  gain.gain.exponentialRampToValueAtTime(0.00001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);

  // Randomize start offset inside noise buffer so every single transient has unique organic grain
  const maxOffset = Math.max(0.01, buffer.duration - duration - 0.02);
  const randomOffset = Math.random() * maxOffset;
  ownAudioSource(dest, src, [src, filter, gain]);
  src.start(startTime, randomOffset, duration + 0.004);
  src.stop(startTime + duration + 0.005);
}

export function triggerModalResonator(
  ctx,
  dest,
  {
    startTime,
    attack = 0.0007,
    duration = 0.022,
    type = 'sine',
    startFreq = 180,
    endFreq = 75,
    peakGain = 0.2,
  },
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(20, endFreq),
    startTime + duration,
  );

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.00001, startTime);
  gain.gain.linearRampToValueAtTime(
    Math.max(0.0001, peakGain),
    startTime + Math.min(attack, duration * 0.4),
  );
  gain.gain.exponentialRampToValueAtTime(0.00001, startTime + duration);

  osc.connect(gain);
  gain.connect(dest);

  ownAudioSource(dest, osc, [osc, gain]);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.003);
}

export function triggerInharmonicPing(
  ctx,
  dest,
  {
    startTime,
    duration = 0.01,
    baseFreq = 3800,
    endFreq = null,
    ratio = 2.74,
    modIndex = 1200,
    peakGain = 0.14,
  },
) {
  const carrier = ctx.createOscillator();
  const modulator = ctx.createOscillator();
  const modGain = ctx.createGain();
  const outGain = ctx.createGain();

  carrier.type = 'sine';
  modulator.type = 'triangle';

  carrier.frequency.setValueAtTime(baseFreq, startTime);
  if (endFreq && endFreq !== baseFreq) {
    carrier.frequency.exponentialRampToValueAtTime(
      Math.max(40, endFreq),
      startTime + duration,
    );
  }

  modulator.frequency.setValueAtTime(baseFreq * ratio, startTime);
  modGain.gain.setValueAtTime(modIndex, startTime);
  modGain.gain.exponentialRampToValueAtTime(1, startTime + duration);

  outGain.gain.setValueAtTime(0.00001, startTime);
  outGain.gain.linearRampToValueAtTime(peakGain, startTime + 0.0004);
  outGain.gain.exponentialRampToValueAtTime(0.00001, startTime + duration);

  modulator.connect(modGain);
  modGain.connect(carrier.frequency);
  carrier.connect(outGain);
  outGain.connect(dest);

  ownAudioSource(dest, carrier, [carrier, modulator, modGain, outGain]);
  modulator.start(startTime);
  carrier.start(startTime);
  modulator.stop(startTime + duration + 0.002);
  carrier.stop(startTime + duration + 0.002);
}
