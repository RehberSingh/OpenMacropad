// The ook keycap's hoot. Synthesised like the switch sounds rather than
// sampled: a soft sine "hoo" that scoops up into pitch, wavers and falls
// away, over a breath of filtered noise. Each socket hoots on its own note of
// a pentatonic scale, so any run of keys sounds like a tune, not a clash.
import { createVoiceTarget, ensureAudioContext, ownAudioSource, triggerNoiseBurst } from './engine.js';

const PENTATONIC = [0, 2, 4, 7, 9, 12, 14]; // semitones above the lowest hoot
const LOWEST = 392; // G4: a small owl, not a great horned one
const pan = (x) => Math.max(-0.3, Math.min(0.3, x * 5.5));

// Columns climb the scale left to right; each row up starts a step higher.
export function hootPitch(row, col) {
  return LOWEST * 2 ** (PENTATONIC[col + (3 - row)] / 12);
}

export function playHoot(row, col, x = 0) {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  const dest = createVoiceTarget(ctx, pan(x));
  const t = ctx.currentTime + 0.004;
  const f = hootPitch(row, col) * (0.99 + Math.random() * 0.02);
  const length = 0.42;

  // Pitch: a quick scoop up into the note, then a slow sag at the end.
  const voice = ctx.createOscillator();
  voice.type = "sine";
  voice.frequency.setValueAtTime(f * 0.9, t);
  voice.frequency.exponentialRampToValueAtTime(f, t + 0.07);
  voice.frequency.setValueAtTime(f, t + 0.2);
  voice.frequency.exponentialRampToValueAtTime(f * 0.93, t + length);

  // A faint octave gives the hoo a hollow, throaty body.
  const overtone = ctx.createOscillator();
  overtone.type = "sine";
  overtone.frequency.setValueAtTime(f * 1.8, t);
  overtone.frequency.exponentialRampToValueAtTime(f * 2, t + 0.07);
  overtone.frequency.exponentialRampToValueAtTime(f * 1.86, t + length);
  const overtoneGain = ctx.createGain();
  overtoneGain.gain.value = 0.12;

  // A slight waver, as a living voice has.
  const vibrato = ctx.createOscillator();
  vibrato.frequency.value = 5.5;
  const vibratoDepth = ctx.createGain();
  vibratoDepth.gain.value = f * 0.008;
  vibrato.connect(vibratoDepth);
  vibratoDepth.connect(voice.frequency);

  // Soft onset (a hoot is breathed, not struck) and a rounded release.
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.00001, t);
  amp.gain.exponentialRampToValueAtTime(0.13, t + 0.06);
  amp.gain.setTargetAtTime(0.1, t + 0.06, 0.08);
  amp.gain.setTargetAtTime(0.00001, t + 0.24, 0.06);

  const warmth = ctx.createBiquadFilter();
  warmth.type = "lowpass";
  warmth.frequency.value = 2200;
  warmth.Q.value = 0.5;

  voice.connect(amp);
  overtone.connect(overtoneGain);
  overtoneGain.connect(amp);
  amp.connect(warmth);
  warmth.connect(dest);

  ownAudioSource(dest, voice, [voice, overtone, overtoneGain, vibrato, vibratoDepth, amp, warmth]);
  for (const osc of [voice, overtone, vibrato]) {
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  // Breath through the note.
  triggerNoiseBurst(ctx, dest, {
    startTime: t,
    attack: 0.05,
    duration: 0.3,
    freq: f,
    endFreq: f * 0.95,
    q: 5,
    peakGain: 0.05,
  });
}
