// Encoder, potentiometer, fader and end-stop sounds.
import * as THREE from 'three';
import {
  createVoiceTarget,
  ensureAudioContext,
  getControlPan,
  triggerInharmonicPing,
  triggerModalResonator,
  triggerNoiseBurst,
} from './engine.js';
import { triggerHaptic } from '../core/util.js';

let lastDetentSoundTime = 0;

export function playEncoderDetentSound(definition, stepDir = 1, node = null) {
  const perfNow = performance.now();
  const dtMs = perfNow - lastDetentSoundTime;
  if (dtMs < 14) return;
  lastDetentSoundTime = perfNow;

  triggerHaptic(5);

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const encMatch = definition?.name?.match(/(\d+)$/);
  const encIdx = encMatch ? Number.parseInt(encMatch[1], 10) : 1;

  // Faster rotation slightly brightens & tightens the ratchet detent click
  const speedNorm = THREE.MathUtils.clamp(1 - (dtMs - 16) / 140, 0, 1);
  const dirFactor = stepDir >= 0 ? 1.016 : 0.984;
  const speedPitch = 1 + speedNorm * 0.045;
  const pitchFactor =
    (1 + ((encIdx % 4) - 1.5) * 0.022) *
    dirFactor *
    speedPitch *
    (0.986 + Math.random() * 0.028);
  const gainScale = 1 - speedNorm * 0.18;

  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  // Layer 1: Crisp EC11 spring-leaf metallic detent snap
  const tickTime = now + 0.0008;
  triggerInharmonicPing(ctx, dest, {
    startTime: tickTime,
    duration: 0.0055,
    baseFreq: 2880 * pitchFactor,
    endFreq: 1620 * pitchFactor,
    ratio: 2.46,
    modIndex: 920,
    peakGain: 0.14 * gainScale,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'white',
    startTime: tickTime,
    attack: 0.0003,
    duration: 0.0045,
    freq: 3350 * pitchFactor,
    endFreq: 2150 * pitchFactor,
    q: 4.6,
    peakGain: 0.24 * gainScale,
  });

  // Layer 2: Knurled resin knob cavity resonance
  triggerModalResonator(ctx, dest, {
    startTime: tickTime,
    attack: 0.0005,
    duration: 0.0095,
    type: 'triangle',
    startFreq: 760 * pitchFactor,
    endFreq: 235 * pitchFactor,
    peakGain: 0.21 * gainScale,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: tickTime + 0.0004,
    attack: 0.0004,
    duration: 0.0075,
    freq: 1320 * pitchFactor,
    endFreq: 780 * pitchFactor,
    q: 2.8,
    peakGain: 0.18 * gainScale,
  });

  // Layer 3: Shaft bearing / PCB mount low thud
  triggerModalResonator(ctx, dest, {
    startTime: tickTime + 0.001,
    attack: 0.0006,
    duration: 0.015,
    type: 'sine',
    startFreq: 192 * pitchFactor,
    endFreq: 78 * pitchFactor,
    peakGain: 0.18 * gainScale,
  });

  // Layer 4: Subtle secondary seating micro-tick when turning deliberately
  if (speedNorm < 0.65) {
    const settleTime = tickTime + 0.0065;
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: settleTime,
      attack: 0.0003,
      duration: 0.0038,
      freq: 1950 * pitchFactor,
      q: 3.5,
      peakGain: 0.065 * (1 - speedNorm),
    });
  }
}

let lastPotGrainTime = 0;

export function playPotentiometerGrain(definition, angularDelta, node = null) {
  const perfNow = performance.now();
  if (perfNow - lastPotGrainTime < 18) return;
  lastPotGrainTime = perfNow;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  // Normalize angular delta (~0.004 .. 0.12 rad per pointer event)
  const speedNorm = THREE.MathUtils.clamp(Math.abs(angularDelta) / 0.065, 0.08, 1.0);
  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  // Damped silicone grease shear + conductive carbon wiper brush
  const greaseFreq = 310 + speedNorm * 290;
  const wiperFreq = 920 + speedNorm * 580;
  const baseGain = 0.022 + speedNorm * 0.065;

  triggerNoiseBurst(ctx, dest, {
    color: 'brown',
    startTime: now,
    attack: 0.004,
    duration: 0.028,
    filterType: 'bandpass',
    freq: greaseFreq,
    q: 1.8,
    peakGain: baseGain * 1.15,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.003,
    duration: 0.024,
    filterType: 'bandpass',
    freq: wiperFreq,
    q: 2.6,
    peakGain: baseGain * 0.65,
  });
}

let lastEndStopSoundTime = 0;

export function playEndStopSound(controlType = 'pot', node = null, definition = null) {
  const perfNow = performance.now();
  if (perfNow - lastEndStopSoundTime < 85) return;
  lastEndStopSoundTime = perfNow;

  triggerHaptic(8);

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  if (controlType === 'fader') {
    // Cushioned felt/rubber bumper + metal fader lever hitting end of 40mm travel slot
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0008,
      duration: 0.028,
      type: 'sine',
      startFreq: 154,
      endFreq: 54,
      peakGain: 0.28,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0005,
      duration: 0.015,
      type: 'triangle',
      startFreq: 340,
      endFreq: 135,
      peakGain: 0.14,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.0005,
      duration: 0.011,
      freq: 820,
      endFreq: 460,
      q: 2.0,
      peakGain: 0.18,
    });
  } else {
    // Potentiometer internal metal stop-tab hitting housing limit at ±150°
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0006,
      duration: 0.024,
      type: 'sine',
      startFreq: 176,
      endFreq: 62,
      peakGain: 0.26,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      attack: 0.0004,
      duration: 0.012,
      type: 'triangle',
      startFreq: 480,
      endFreq: 185,
      peakGain: 0.15,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.0004,
      duration: 0.0085,
      freq: 1120,
      endFreq: 640,
      q: 2.4,
      peakGain: 0.17,
    });
  }
}

let lastFaderGrainTime = 0;

export function playFaderSlideGrain(speedNorm, node = null, definition = null) {
  const perfNow = performance.now();
  if (perfNow - lastFaderGrainTime < 18) return;
  lastFaderGrainTime = perfNow;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const clamped = THREE.MathUtils.clamp(speedNorm, 0.08, 1.0);
  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  // Dual-band 40mm studio fader: warm felt dust-strip + metallic dual-rail carbon wiper
  const velvetFreq = 540 + clamped * 580;
  const railFreq = 1580 + clamped * 1350;
  const gain = 0.024 + clamped * 0.072;

  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.003,
    duration: 0.028,
    filterType: 'bandpass',
    freq: velvetFreq,
    q: 2.2,
    peakGain: gain,
  });
  triggerNoiseBurst(ctx, dest, {
    color: 'white',
    startTime: now,
    attack: 0.003,
    duration: 0.024,
    filterType: 'bandpass',
    freq: railFreq,
    q: 3.4,
    peakGain: gain * (0.28 + clamped * 0.35),
  });
}

export function playControlTouchSound(type, phase = 'down', node = null, definition = null) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.0005;
  const dest = createVoiceTarget(ctx, getControlPan(node, definition));
  const isDown = phase === 'down';
  const pitch = isDown ? 1.0 : 1.12;
  const gainScale = isDown ? 1.0 : 0.65;

  // Subtle fingertip contact on matte resin knob or aluminum fader cap
  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.0004,
    duration: 0.0065,
    freq: (type === 'fader' ? 1380 : 1120) * pitch,
    endFreq: (type === 'fader' ? 860 : 720) * pitch,
    q: 2.2,
    peakGain: 0.065 * gainScale,
  });
  triggerModalResonator(ctx, dest, {
    startTime: now,
    attack: 0.0006,
    duration: 0.011,
    type: 'sine',
    startFreq: (type === 'fader' ? 240 : 210) * pitch,
    endFreq: 88 * pitch,
    peakGain: 0.055 * gainScale,
  });
}
