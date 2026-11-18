// Placement sounds, built from the same synthesis primitives as the original
// switch sounds. They are timed to the visual contact moment by the caller
// and kept quiet: they confirm, they don't announce.
import { createVoiceTarget, ensureAudioContext, triggerModalResonator, triggerNoiseBurst } from "../audio/engine.js";

const BODY = { key: 1, encoder: 0.92, pot: 0.9, fader: 0.78 };
const pan = (x) => Math.max(-0.3, Math.min(0.3, x * 5.5));
const jitter = () => 0.97 + Math.random() * 0.06;

function voice(x = 0) {
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  return { ctx, dest: createVoiceTarget(ctx, pan(x)), now: ctx.currentTime + 0.002 };
}

// Pins leaving the hot-swap socket.
export function playLift(type, x) {
  const v = voice(x);
  if (!v) return;
  const p = BODY[type] * jitter();
  triggerNoiseBurst(v.ctx, v.dest, {
    startTime: v.now, duration: 0.018, freq: 2400 * p, endFreq: 1500 * p, q: 1.6, peakGain: 0.035,
  });
  triggerModalResonator(v.ctx, v.dest, {
    startTime: v.now, duration: 0.03, startFreq: 260 * p, endFreq: 190 * p, peakGain: 0.05,
  });
}

// A carried part settling over a socket it will drop into.
export function playAlign(x) {
  const v = voice(x);
  if (!v) return;
  triggerNoiseBurst(v.ctx, v.dest, {
    startTime: v.now, duration: 0.007, freq: 3800, endFreq: 2600, q: 3, peakGain: 0.022,
  });
}

// Pins entering the socket, then the housing seating on the PCB.
export function playSeat(type, x, strength = 1) {
  const v = voice(x);
  if (!v) return;
  const p = BODY[type] * jitter();
  const g = Math.max(0.25, Math.min(1, strength));
  triggerNoiseBurst(v.ctx, v.dest, {
    startTime: v.now, duration: 0.012, freq: 3100 * p, endFreq: 1900 * p, q: 2.2, peakGain: 0.05 * g,
  });
  const t = v.now + 0.011;
  triggerModalResonator(v.ctx, v.dest, {
    startTime: t, duration: 0.05, startFreq: 210 * p, endFreq: 92 * p, peakGain: 0.2 * g,
  });
  triggerModalResonator(v.ctx, v.dest, {
    startTime: t, duration: 0.018, type: "triangle", startFreq: 720 * p, endFreq: 380 * p, peakGain: 0.06 * g,
  });
  triggerNoiseBurst(v.ctx, v.dest, {
    color: "brown", startTime: t, duration: 0.03, filterType: "lowpass", freq: 900, q: 0.7, peakGain: 0.12 * g,
  });
}

// A drop that isn't allowed: a muted double knock.
export function playRefuse(x) {
  const v = voice(x);
  if (!v) return;
  for (const [dt, f] of [[0, 150], [0.075, 128]])
    triggerModalResonator(v.ctx, v.dest, {
      startTime: v.now + dt, duration: 0.045, startFreq: f, endFreq: f * 0.7, peakGain: 0.11,
    });
}

// A part taken off the board.
export function playRemove(x) {
  const v = voice(x);
  if (!v) return;
  triggerNoiseBurst(v.ctx, v.dest, {
    startTime: v.now, attack: 0.03, duration: 0.16, freq: 1400, endFreq: 520, q: 0.9, peakGain: 0.03,
  });
}
