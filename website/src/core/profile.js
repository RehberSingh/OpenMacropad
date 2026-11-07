// Opt-in measurements (?debug). Keep full-quality rendering while profiling.
export function createFrameProfile(limit = 600) {
  const frames = [];
  let previous = null;
  return {
    record(time, cpuMs, renderer, scene, shadowUpdate) {
      if (previous !== null) {
        let particles = 0;
        scene.traverseVisible((object) => {
          if (object.isPoints) particles += object.geometry.attributes.position?.count || 0;
        });
        frames.push({ intervalMs: time - previous, cpuMs, particles, shadowUpdate, calls: renderer.info.render.calls });
        if (frames.length > limit) frames.shift();
      }
      previous = time;
    },
    reset() { frames.length = 0; previous = null; },
    snapshot() {
      const intervals = frames.map((frame) => frame.intervalMs).sort((a, b) => a - b);
      return { samples: frames.map((frame) => ({ ...frame })), medianMs: intervals[Math.floor(intervals.length / 2)] ?? null,
        p95Ms: intervals[Math.floor(intervals.length * 0.95)] ?? null,
        dpr: window.devicePixelRatio, viewport: [window.innerWidth, window.innerHeight] };
    },
  };
}
