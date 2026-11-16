// Damped springs, solved in closed form so motion is identical at 30, 60 or
// 120 Hz and can't blow up on a long frame (Ryan Juckett, "Damped Springs").
//
// Springs are described the way Apple's SwiftUI/UIKit springs are: a
// perceptual `duration` (seconds) and a `bounce` (-1..1). 0 is a smooth,
// critically damped settle; ~0.15 is barely-there life; >0.3 reads as bouncy.
// For mass 1: stiffness = (2π / duration)², so ω = 2π / duration, and
// damping ratio ζ = 1 - bounce (or 1 / (1 + bounce) when bounce < 0).
//
// Retargeting keeps the current velocity, so any motion can be interrupted or
// redirected mid-flight without a visible hitch.

const TAU = Math.PI * 2;

export function springConfig(duration = 0.4, bounce = 0) {
  const d = Math.max(1e-3, duration);
  const b = Math.min(0.95, Math.max(-0.95, bounce));
  return { omega: TAU / d, zeta: b >= 0 ? 1 - b : 1 / (1 + b) };
}

// Advance one spring dimension by dt toward `goal`. Returns [x, v].
export function stepSpring(x, v, goal, omega, zeta, dt) {
  const x0 = x - goal;
  if (zeta < 1 - 1e-4) {
    const oz = omega * zeta;
    const alpha = omega * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-oz * dt);
    const c = Math.cos(alpha * dt);
    const s = Math.sin(alpha * dt);
    const eos = (e * oz * s) / alpha;
    return [
      goal + x0 * (e * c + eos) + v * ((e * s) / alpha),
      x0 * (-e * s * alpha - oz * eos) + v * (e * c - eos),
    ];
  }
  if (zeta > 1 + 1e-4) {
    const za = -omega * zeta;
    const zb = omega * Math.sqrt(zeta * zeta - 1);
    const z1 = za - zb;
    const z2 = za + zb;
    const e1 = Math.exp(z1 * dt);
    const e2 = Math.exp(z2 * dt);
    const inv = 1 / (2 * zb);
    const e1o = e1 * inv;
    const e2o = e2 * inv;
    return [
      goal + x0 * (e1o * z2 - z2 * e2o + e2) + v * (-e1o + e2o),
      x0 * ((z1 * e1o - z2 * e2o + e2) * z2) + v * (-z1 * e1o + z2 * e2o),
    ];
  }
  const e = Math.exp(-omega * dt);
  const te = dt * e;
  const tef = te * omega;
  return [goal + x0 * (tef + e) + v * te, x0 * (-omega * tef) + v * (-tef + e)];
}

// A spring over `size` values sharing one configuration.
export class Spring {
  constructor(value, { duration = 0.4, bounce = 0, precision = 1e-5 } = {}) {
    const values = Array.isArray(value) ? value : [value];
    this.size = values.length;
    this.value = Float64Array.from(values);
    this.velocity = new Float64Array(this.size);
    this.target = Float64Array.from(values);
    this.precision = precision;
    this.configure(duration, bounce);
  }
  configure(duration, bounce = 0) {
    const { omega, zeta } = springConfig(duration, bounce);
    this.omega = omega;
    this.zeta = zeta;
    return this;
  }
  // Retarget; current velocity carries into the new motion.
  to(...target) {
    for (let i = 0; i < this.size; i++) this.target[i] = target[i];
    return this;
  }
  // Jump without animation.
  snap(...value) {
    for (let i = 0; i < this.size; i++) {
      this.value[i] = this.target[i] = value[i];
      this.velocity[i] = 0;
    }
    return this;
  }
  // Add velocity, e.g. an impact or a released throw.
  kick(...velocity) {
    for (let i = 0; i < this.size; i++) this.velocity[i] += velocity[i];
    return this;
  }
  get settled() {
    const p = this.precision;
    for (let i = 0; i < this.size; i++)
      if (Math.abs(this.value[i] - this.target[i]) > p || Math.abs(this.velocity[i]) > p * 8) return false;
    return true;
  }
  // Returns true while the spring is still moving.
  step(dt) {
    if (this.settled) {
      for (let i = 0; i < this.size; i++) {
        this.value[i] = this.target[i];
        this.velocity[i] = 0;
      }
      return false;
    }
    for (let i = 0; i < this.size; i++) {
      const [x, v] = stepSpring(this.value[i], this.velocity[i], this.target[i], this.omega, this.zeta, dt);
      this.value[i] = x;
      this.velocity[i] = v;
    }
    return true;
  }
  get x() {
    return this.value[0];
  }
  get y() {
    return this.value[1];
  }
  get z() {
    return this.value[2];
  }
}

// The same spring as a CSS `linear()` easing, so interface motion shares the
// 3D scene's physics. Returns { easing, duration } with duration in ms, cut
// once the motion is visually finished.
export function cssSpring(duration = 0.4, bounce = 0, samples = 40) {
  const { omega, zeta } = springConfig(duration, bounce);
  const points = [];
  let x = 0;
  let v = 0;
  let t = 0;
  const dt = 1 / 240;
  const trace = [];
  while (t < 4) {
    trace.push(x);
    [x, v] = stepSpring(x, v, 1, omega, zeta, dt);
    t += dt;
    if (Math.abs(1 - x) < 1e-3 && Math.abs(v) < 1e-2) break;
  }
  trace.push(1);
  for (let i = 0; i <= samples; i++) {
    const at = trace[Math.round((i / samples) * (trace.length - 1))];
    points.push(+at.toFixed(4));
  }
  return { easing: `linear(${points.join(", ")})`, duration: Math.round(trace.length * dt * 1000) };
}

// The motion vocabulary. Everything in the studio moves with one of these, so
// related motions share a family resemblance. Bounce stays at or near zero:
// hardware is heavy and precise, and overshoot reads as toy-like.
export const MOTION = Object.freeze({
  lift: { duration: 0.32, bounce: 0 }, // picking a part up
  hover: { duration: 0.22, bounce: 0 }, // small "this is interactive" rises
  tilt: { duration: 0.42, bounce: 0.12 }, // lean from carried momentum
  seat: { duration: 0.3, bounce: 0 }, // gliding into a socket
  travel: { duration: 0.46, bounce: 0 }, // parts moving on their own
  settle: { duration: 0.34, bounce: 0.22 }, // board absorbing an impact
  home: { duration: 0.4, bounce: 0 }, // cancelled drag returning
  fade: { duration: 0.24, bounce: 0 }, // opacity
  marker: { duration: 0.26, bounce: 0 }, // socket indicators
  camera: { duration: 0.8, bounce: 0 }, // camera views
  keyDown: { duration: 0.05, bounce: 0 },
  keyUp: { duration: 0.11, bounce: 0.18 },
  detent: { duration: 0.12, bounce: 0.1 },
});
