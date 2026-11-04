// Mechanical key switch sound.
import {
  createVoiceTarget,
  ensureAudioContext,
  getControlPan,
  triggerInharmonicPing,
  triggerModalResonator,
  triggerNoiseBurst,
} from './engine.js';

export function playSwitchSound(definition, phase, node = null) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const keyMatch = definition?.name?.match(/(\d+)$/);
  const keyIdx = keyMatch ? Number.parseInt(keyMatch[1], 10) : 1;

  // Natural cavity & plate modal variation across key rows/columns + human micro-variance
  const rowFactor = 1 + (Math.floor((keyIdx - 1) / 4) - 1.5) * 0.014;
  const colFactor = 1 + (((keyIdx - 1) % 4) - 1.5) * 0.016;
  const humanJitter = 0.984 + Math.random() * 0.032;
  const pitchFactor = rowFactor * colFactor * humanJitter;
  const velJitter = 0.92 + Math.random() * 0.16;

  const dest = createVoiceTarget(ctx, getControlPan(node, definition));

  const isClicky =
    definition?.switchVariant === 'blue' || definition?.switchFeel === 'clicky';
  const isLinear =
    definition?.switchVariant === 'red' || definition?.switchFeel === 'linear';

  if (isClicky) {
    // -------------------------------------------------------------------------
    // OUTEMU BLUE (CLICKY):
    // 1. Finger-pad keycap contact + POM stem pre-travel slide
    // 2. Crisp two-piece click-jacket snap + copper click-leaf metallic ping
    // 3. Solid bottom-out impact against housing + FR4 plate + PLA case cavity
    // -------------------------------------------------------------------------
    if (phase === 'down') {
      // Stage 1: Initial finger contact on matte resin cap + stem guide entry
      const touchTime = now + 0.0005;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: touchTime,
        attack: 0.0004,
        duration: 0.006,
        freq: 1450 * pitchFactor,
        endFreq: 980 * pitchFactor,
        q: 2.2,
        peakGain: 0.075 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: touchTime,
        duration: 0.007,
        type: 'sine',
        startFreq: 290 * pitchFactor,
        endFreq: 135 * pitchFactor,
        peakGain: 0.045 * velJitter,
      });

      // Stage 2: Click-jacket snap at ~1.7mm actuation point
      const clickTime = now + 0.0165 + Math.random() * 0.0015;
      // Copper leaf + jacket high-frequency metallic/plastic snap
      triggerInharmonicPing(ctx, dest, {
        startTime: clickTime,
        duration: 0.0062,
        baseFreq: 4450 * pitchFactor,
        endFreq: 2650 * pitchFactor,
        ratio: 2.68,
        modIndex: 1850,
        peakGain: 0.21 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: clickTime,
        attack: 0.0003,
        duration: 0.0052,
        freq: 4850 * pitchFactor,
        endFreq: 3400 * pitchFactor,
        q: 5.2,
        peakGain: 0.42 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: clickTime + 0.0004,
        attack: 0.0004,
        duration: 0.0068,
        freq: 2240 * pitchFactor,
        endFreq: 1480 * pitchFactor,
        q: 3.4,
        peakGain: 0.31 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: clickTime,
        duration: 0.0075,
        type: 'triangle',
        startFreq: 3250 * pitchFactor,
        endFreq: 1320 * pitchFactor,
        peakGain: 0.22 * velJitter,
      });
      // Subtle copper leaf ring-out tail
      triggerInharmonicPing(ctx, dest, {
        startTime: clickTime + 0.002,
        duration: 0.018,
        baseFreq: 3780 * pitchFactor,
        endFreq: 3620 * pitchFactor,
        ratio: 3.12,
        modIndex: 420,
        peakGain: 0.028 * velJitter,
      });

      // Stage 3: Bottom-out impact at 3.5mm travel
      const bottomTime = now + 0.039 + Math.random() * 0.002;
      // Deep PLA case hollow cavity mode
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0008,
        duration: 0.036,
        type: 'sine',
        startFreq: 174 * pitchFactor,
        endFreq: 64 * pitchFactor,
        peakGain: 0.31 * velJitter,
      });
      // Boxy resin keycap + FR4 plate mid-body resonance
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0006,
        duration: 0.021,
        type: 'triangle',
        startFreq: 335 * pitchFactor,
        endFreq: 142 * pitchFactor,
        peakGain: 0.17 * velJitter,
      });
      // Stem-to-housing plastic clack transient
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        attack: 0.0005,
        duration: 0.013,
        freq: 1180 * pitchFactor,
        endFreq: 680 * pitchFactor,
        q: 2.0,
        peakGain: 0.25 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: bottomTime,
        attack: 0.0003,
        duration: 0.0045,
        freq: 2650 * pitchFactor,
        q: 3.2,
        peakGain: 0.14 * velJitter,
      });
      // Faint helical spring micro-ping inside housing
      triggerInharmonicPing(ctx, dest, {
        startTime: bottomTime + 0.002,
        duration: 0.028,
        baseFreq: 2190 * pitchFactor,
        ratio: 3.38,
        modIndex: 310,
        peakGain: 0.013 * velJitter,
      });
    } else {
      // Upstroke: Click-jacket reset tick + polycarbonate top-housing return clack
      const resetClickTime = now + 0.0085 + Math.random() * 0.001;
      triggerInharmonicPing(ctx, dest, {
        startTime: resetClickTime,
        duration: 0.0048,
        baseFreq: 4100 * pitchFactor,
        endFreq: 2550 * pitchFactor,
        ratio: 2.55,
        modIndex: 1100,
        peakGain: 0.11 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: resetClickTime,
        attack: 0.0003,
        duration: 0.0042,
        freq: 4350 * pitchFactor,
        q: 5.5,
        peakGain: 0.21 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: resetClickTime,
        attack: 0.0004,
        duration: 0.0055,
        freq: 2100 * pitchFactor,
        q: 3.2,
        peakGain: 0.14 * velJitter,
      });

      const topOutTime = now + 0.027 + Math.random() * 0.0015;
      // Top-housing polycarbonate impact
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0006,
        duration: 0.022,
        type: 'sine',
        startFreq: 232 * pitchFactor,
        endFreq: 96 * pitchFactor,
        peakGain: 0.19 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0005,
        duration: 0.013,
        type: 'triangle',
        startFreq: 440 * pitchFactor,
        endFreq: 195 * pitchFactor,
        peakGain: 0.11 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        attack: 0.0004,
        duration: 0.0095,
        freq: 1480 * pitchFactor,
        endFreq: 960 * pitchFactor,
        q: 2.2,
        peakGain: 0.18 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'white',
        startTime: topOutTime,
        attack: 0.0003,
        duration: 0.0038,
        freq: 2950 * pitchFactor,
        q: 3.8,
        peakGain: 0.095 * velJitter,
      });
    }
  } else if (isLinear) {
    // -------------------------------------------------------------------------
    // OUTEMU RED (LINEAR):
    // Smooth POM stem rail glide + clean deep bottom-out thock + crisp top-out
    // -------------------------------------------------------------------------
    if (phase === 'down') {
      const glideTime = now + 0.001;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: glideTime,
        attack: 0.003,
        duration: 0.026,
        freq: 980 * pitchFactor,
        endFreq: 1320 * pitchFactor,
        q: 2.6,
        peakGain: 0.055 * velJitter,
      });

      const bottomTime = now + 0.031 + Math.random() * 0.002;
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        duration: 0.038,
        type: 'sine',
        startFreq: 152 * pitchFactor,
        endFreq: 56 * pitchFactor,
        peakGain: 0.36 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        duration: 0.022,
        type: 'triangle',
        startFreq: 290 * pitchFactor,
        endFreq: 118 * pitchFactor,
        peakGain: 0.18 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        duration: 0.013,
        freq: 820 * pitchFactor,
        endFreq: 480 * pitchFactor,
        q: 1.8,
        peakGain: 0.24 * velJitter,
      });
    } else {
      const topOutTime = now + 0.018;
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        duration: 0.022,
        type: 'sine',
        startFreq: 192 * pitchFactor,
        endFreq: 84 * pitchFactor,
        peakGain: 0.2 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        duration: 0.009,
        freq: 1240 * pitchFactor,
        q: 2.1,
        peakGain: 0.15 * velJitter,
      });
    }
  } else {
    // -------------------------------------------------------------------------
    // OUTEMU PURPLE (TACTILE):
    // 1. Soft matte keycap touch + POM stem engaging the tactile leaf ramp
    // 2. Early rounded tactile bump (~0.5mm-1.2mm) with muted leaf deflection
    // 3. Deep, warm, lube-damped "thock" bottom-out against PLA enclosure & FR4
    // -------------------------------------------------------------------------
    if (phase === 'down') {
      // Stage 1: Initial finger pad touch + stem rail friction whisper
      const touchTime = now + 0.0005;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: touchTime,
        attack: 0.001,
        duration: 0.014,
        freq: 1080 * pitchFactor,
        endFreq: 760 * pitchFactor,
        q: 2.2,
        peakGain: 0.068 * velJitter,
      });

      // Stage 2: Early rounded tactile leaf bump (woody/muted step, no click jacket)
      const bumpTime = now + 0.0075 + Math.random() * 0.001;
      triggerModalResonator(ctx, dest, {
        startTime: bumpTime,
        attack: 0.0012,
        duration: 0.013,
        type: 'sine',
        startFreq: 540 * pitchFactor,
        endFreq: 215 * pitchFactor,
        peakGain: 0.16 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: bumpTime + 0.001,
        attack: 0.0008,
        duration: 0.009,
        type: 'triangle',
        startFreq: 1180 * pitchFactor,
        endFreq: 520 * pitchFactor,
        peakGain: 0.075 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bumpTime,
        attack: 0.0008,
        duration: 0.0095,
        freq: 840 * pitchFactor,
        endFreq: 510 * pitchFactor,
        q: 2.1,
        peakGain: 0.15 * velJitter,
      });

      // Stage 3: Deep muted resonant "thock" bottom-out
      const bottomTime = now + 0.034 + Math.random() * 0.002;
      // Primary low-frequency enclosure cavity thock
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0009,
        duration: 0.042,
        type: 'sine',
        startFreq: 142 * pitchFactor,
        endFreq: 52 * pitchFactor,
        peakGain: 0.42 * velJitter,
      });
      // Warm woody mid-low resonance (PBT/resin cap + PLA shell)
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime,
        attack: 0.0007,
        duration: 0.025,
        type: 'triangle',
        startFreq: 256 * pitchFactor,
        endFreq: 102 * pitchFactor,
        peakGain: 0.22 * velJitter,
      });
      // Damped FR4 PCB plate knock
      triggerModalResonator(ctx, dest, {
        startTime: bottomTime + 0.0005,
        attack: 0.0005,
        duration: 0.014,
        type: 'sine',
        startFreq: 420 * pitchFactor,
        endFreq: 185 * pitchFactor,
        peakGain: 0.11 * velJitter,
      });
      // Muted pink/brown noise impact transient
      triggerNoiseBurst(ctx, dest, {
        color: 'brown',
        startTime: bottomTime,
        attack: 0.0006,
        duration: 0.018,
        filterType: 'lowpass',
        freq: 520 * pitchFactor,
        q: 1.2,
        peakGain: 0.26 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        attack: 0.0005,
        duration: 0.014,
        freq: 740 * pitchFactor,
        endFreq: 420 * pitchFactor,
        q: 1.7,
        peakGain: 0.24 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: bottomTime,
        attack: 0.0004,
        duration: 0.007,
        freq: 1480 * pitchFactor,
        q: 2.4,
        peakGain: 0.11 * velJitter,
      });
    } else {
      // Upstroke: Subtle tactile leaf return + warm polycarbonate top-out
      const leafPassTime = now + 0.006;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: leafPassTime,
        attack: 0.0008,
        duration: 0.0065,
        freq: 760 * pitchFactor,
        q: 2.2,
        peakGain: 0.065 * velJitter,
      });

      const topOutTime = now + 0.019 + Math.random() * 0.0015;
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0007,
        duration: 0.025,
        type: 'sine',
        startFreq: 184 * pitchFactor,
        endFreq: 78 * pitchFactor,
        peakGain: 0.23 * velJitter,
      });
      triggerModalResonator(ctx, dest, {
        startTime: topOutTime,
        attack: 0.0005,
        duration: 0.014,
        type: 'triangle',
        startFreq: 345 * pitchFactor,
        endFreq: 152 * pitchFactor,
        peakGain: 0.12 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        attack: 0.0005,
        duration: 0.011,
        freq: 1120 * pitchFactor,
        endFreq: 680 * pitchFactor,
        q: 2.0,
        peakGain: 0.16 * velJitter,
      });
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: topOutTime,
        attack: 0.0003,
        duration: 0.005,
        freq: 2050 * pitchFactor,
        q: 2.8,
        peakGain: 0.075 * velJitter,
      });
    }
  }
}
