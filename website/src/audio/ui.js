// UI sounds: explode, layer focus, module transition, dust, clicks.
import {
  createVoiceTarget,
  ensureAudioContext,
  pinkNoiseBuffer,
  ownAudioSource,
  triggerModalResonator,
  triggerNoiseBurst,
} from './engine.js';

export function playExplodeSound(isExploding) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.002;
  const dest = createVoiceTarget(ctx, 0);

  if (isExploding) {
    // 1. Initial enclosure magnetic latch release click
    triggerModalResonator(ctx, dest, {
      startTime: now,
      duration: 0.022,
      type: 'triangle',
      startFreq: 320,
      endFreq: 110,
      peakGain: 0.16,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      duration: 0.01,
      freq: 1650,
      endFreq: 920,
      q: 2.8,
      peakGain: 0.14,
    });

    // 2. Smooth pneumatic air-cushion expansion sweep
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now + 0.015,
      attack: 0.08,
      duration: 0.48,
      filterType: 'bandpass',
      freq: 320,
      endFreq: 980,
      q: 1.9,
      peakGain: 0.065,
    });

    // 3. Five staggered precision hardware layer separation ticks
    const layerSteps = [0.035, 0.095, 0.16, 0.23, 0.305];
    layerSteps.forEach((delay, idx) => {
      const t = now + delay;
      const p = 1 + idx * 0.11;
      const pan = ((idx % 2 === 0 ? 1 : -1) * 0.16);
      const layerDest = createVoiceTarget(ctx, pan);
      triggerNoiseBurst(ctx, layerDest, {
        color: 'pink',
        startTime: t,
        duration: 0.006,
        freq: 1350 * p,
        q: 3.2,
        peakGain: 0.075,
      });
      triggerModalResonator(ctx, layerDest, {
        startTime: t,
        duration: 0.012,
        type: 'sine',
        startFreq: 260 * p,
        endFreq: 115 * p,
        peakGain: 0.055,
      });
    });
  } else {
    // Collapse: reverse pneumatic glide + staggered magnetic lock + solid case seat thock
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.05,
      duration: 0.36,
      filterType: 'bandpass',
      freq: 920,
      endFreq: 280,
      q: 1.8,
      peakGain: 0.06,
    });

    const lockSteps = [0.08, 0.16, 0.24, 0.32];
    lockSteps.forEach((delay, idx) => {
      const t = now + delay;
      const p = 1.35 - idx * 0.09;
      triggerNoiseBurst(ctx, dest, {
        color: 'pink',
        startTime: t,
        duration: 0.0055,
        freq: 1280 * p,
        q: 3.0,
        peakGain: 0.065,
      });
    });

    // Final assembly lock thock
    const seatTime = now + 0.38;
    triggerModalResonator(ctx, dest, {
      startTime: seatTime,
      duration: 0.038,
      type: 'sine',
      startFreq: 158,
      endFreq: 56,
      peakGain: 0.24,
    });
    triggerModalResonator(ctx, dest, {
      startTime: seatTime,
      duration: 0.02,
      type: 'triangle',
      startFreq: 295,
      endFreq: 120,
      peakGain: 0.12,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: seatTime,
      duration: 0.012,
      freq: 880,
      endFreq: 480,
      q: 2.0,
      peakGain: 0.15,
    });
  }
}

let lastLayerFocusSoundTime = 0;

export function playLayerFocusSound(active = true) {
  const perfNow = performance.now();
  if (perfNow - lastLayerFocusSoundTime < 45) return;
  lastLayerFocusSoundTime = perfNow;

  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, 0);
  const pitch = active ? 1.06 : 0.92;

  triggerNoiseBurst(ctx, dest, {
    color: 'pink',
    startTime: now,
    attack: 0.0003,
    duration: 0.005,
    freq: 1950 * pitch,
    q: 3.6,
    peakGain: 0.085,
  });
  triggerModalResonator(ctx, dest, {
    startTime: now,
    attack: 0.0004,
    duration: 0.009,
    type: 'sine',
    startFreq: 420 * pitch,
    endFreq: 180 * pitch,
    peakGain: 0.065,
  });
}

export function playModuleTransitionSound(direction = 1, duration = 0.78) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.002;
  const dirSign = direction >= 0 ? 1 : -1;
  const startPan = dirSign * 0.22;
  const endPan = -dirSign * 0.12;

  const startDest = createVoiceTarget(ctx, startPan);
  const endDest = createVoiceTarget(ctx, endPan);

  // Subtle initial carriage release click
  triggerNoiseBurst(ctx, startDest, {
    color: 'pink',
    startTime: now,
    duration: 0.007,
    freq: dirSign > 0 ? 1480 : 1320,
    q: 2.8,
    peakGain: 0.09,
  });
  triggerModalResonator(ctx, startDest, {
    startTime: now,
    duration: 0.014,
    type: 'sine',
    startFreq: dirSign > 0 ? 240 : 215,
    endFreq: 95,
    peakGain: 0.08,
  });

  // Soft studio air carriage glide matching the 3D arc
  triggerNoiseBurst(ctx, startDest, {
    color: 'brown',
    startTime: now + 0.02,
    attack: duration * 0.32,
    duration: Math.min(0.46, duration * 0.65),
    filterType: 'bandpass',
    freq: 260,
    endFreq: dirSign > 0 ? 480 : 380,
    q: 1.6,
    peakGain: 0.055,
  });

  // Gentle arrival index detent settle
  const settleTime = now + duration * 0.72;
  triggerModalResonator(ctx, endDest, {
    startTime: settleTime,
    duration: 0.024,
    type: 'sine',
    startFreq: 168,
    endFreq: 68,
    peakGain: 0.11,
  });
  triggerNoiseBurst(ctx, endDest, {
    color: 'pink',
    startTime: settleTime,
    duration: 0.008,
    freq: 940,
    q: 2.4,
    peakGain: 0.065,
  });
}

// Sandy crumble for a module turning to dust: a hiss that swells and drifts up
// in pitch, with scattered grain ticks thinning out as it blows away
export function playDustSound(duration = 1.4, pan = 0) {
  const ctx = ensureAudioContext();
  if (!ctx || !pinkNoiseBuffer) return;

  const now = ctx.currentTime + 0.002;
  const dest = createVoiceTarget(ctx, pan);
  const tail = duration + 0.5;

  const src = ctx.createBufferSource();
  src.buffer = pinkNoiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(900, now);
  filter.frequency.exponentialRampToValueAtTime(4200, now + tail);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.00001, now);
  gain.gain.linearRampToValueAtTime(0.05, now + duration * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.00001, now + tail);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  ownAudioSource(dest, src, [src, filter, gain]);
  src.start(now, Math.random() * 0.2);
  src.stop(now + tail + 0.01);

  for (let i = 0; i < 46; i++) {
    triggerNoiseBurst(ctx, dest, {
      color: 'white',
      startTime: now + Math.pow(Math.random(), 1.4) * duration,
      duration: 0.004 + Math.random() * 0.006,
      freq: 2400 + Math.random() * 3600,
      q: 4,
      peakGain: 0.015 + Math.random() * 0.025,
    });
  }
}

export function playUiClickSound(variant = 'toggle', active = true) {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.001;
  const dest = createVoiceTarget(ctx, 0);
  const pitch = active ? 1.05 : 0.94;

  if (variant === 'drawer') {
    // Tactile studio latch + soft glass card slide
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      duration: 0.006,
      freq: 1720 * pitch,
      q: 3.0,
      peakGain: 0.11,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      duration: 0.016,
      type: 'triangle',
      startFreq: 340 * pitch,
      endFreq: 135 * pitch,
      peakGain: 0.095,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now + 0.01,
      attack: 0.03,
      duration: 0.16,
      filterType: 'bandpass',
      freq: active ? 420 : 680,
      endFreq: active ? 760 : 340,
      q: 1.8,
      peakGain: 0.038,
    });
  } else {
    // Crisp precision micro-switch button click
    triggerNoiseBurst(ctx, dest, {
      color: 'white',
      startTime: now,
      attack: 0.0003,
      duration: 0.0042,
      freq: 3200 * pitch,
      q: 4.2,
      peakGain: 0.11,
    });
    triggerNoiseBurst(ctx, dest, {
      color: 'pink',
      startTime: now,
      attack: 0.0004,
      duration: 0.0065,
      freq: 1450 * pitch,
      q: 2.5,
      peakGain: 0.1,
    });
    triggerModalResonator(ctx, dest, {
      startTime: now,
      duration: 0.012,
      type: 'sine',
      startFreq: 280 * pitch,
      endFreq: 112 * pitch,
      peakGain: 0.09,
    });
  }
}
