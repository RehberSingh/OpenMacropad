// Notification and flash result sounds, built from the shared audio primitives.
import { createVoiceTarget, ensureAudioContext, triggerModalResonator, triggerNoiseBurst } from '../audio/engine.js';

function tones(notes, { type = 'sine', gain = 0.07, duration = 0.42 } = {}) {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  const dest = createVoiceTarget(ctx, 0);
  const now = ctx.currentTime + 0.01;
  notes.forEach(([freq, at, level = 1]) => {
    triggerModalResonator(ctx, dest, {
      startTime: now + at,
      attack: 0.008,
      duration,
      type,
      startFreq: freq,
      endFreq: freq * 0.995,
      peakGain: gain * level,
    });
  });
  return { ctx, dest, now };
}

// Two soft rising notes with a little shimmer, like a console achievement
export function playDetectedSound() {
  const voice = tones([[659.25, 0], [987.77, 0.09, 0.9], [1318.5, 0.09, 0.25]], { gain: 0.06, duration: 0.55 });
  if (!voice) return;
  triggerNoiseBurst(voice.ctx, voice.dest, {
    color: 'white',
    startTime: voice.now + 0.08,
    attack: 0.02,
    duration: 0.3,
    filterType: 'highpass',
    freq: 6200,
    q: 0.7,
    peakGain: 0.012,
  });
}

export function playFlashSuccessSound() {
  tones([[523.25, 0], [659.25, 0.08], [783.99, 0.16], [1046.5, 0.26, 0.7]], { gain: 0.055, duration: 0.6 });
}

export function playFlashErrorSound() {
  tones([[233.08, 0], [196, 0.16]], { type: 'triangle', gain: 0.07, duration: 0.32 });
}
