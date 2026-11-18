import test from "node:test";
import assert from "node:assert/strict";
import { cssSpring, Spring, springConfig, stepSpring } from "../src/studio/spring.js";

// Reference: semi-implicit Euler with a tiny step.
function reference(x, v, goal, omega, zeta, t) {
  const h = 1e-5;
  for (let s = 0; s < t; s += h) {
    v += (-omega * omega * (x - goal) - 2 * zeta * omega * v) * h;
    x += v * h;
  }
  return [x, v];
}

test("closed-form steps match a fine numerical integration in every damping regime", () => {
  for (const bounce of [-0.5, 0, 0.3]) {
    const { omega, zeta } = springConfig(0.4, bounce);
    const [x, v] = stepSpring(1, 2, 0, omega, zeta, 0.05);
    const [rx, rv] = reference(1, 2, 0, omega, zeta, 0.05);
    assert.ok(Math.abs(x - rx) < 1e-3, `x for bounce ${bounce}`);
    assert.ok(Math.abs(v - rv) < 1e-2, `v for bounce ${bounce}`);
  }
});

test("motion is identical at any frame rate", () => {
  for (const bounce of [0, 0.2]) {
    const at = (hz) => {
      const s = new Spring(0, { duration: 0.5, bounce }).to(1);
      for (let i = 0; i < hz * 0.2; i++) s.step(1 / hz);
      return s.x;
    };
    assert.ok(Math.abs(at(30) - at(240)) < 1e-9);
    assert.ok(Math.abs(at(60) - at(120)) < 1e-9);
  }
});

test("a huge frame can't explode", () => {
  const s = new Spring(0, { duration: 0.2, bounce: 0.3 }).to(1);
  s.step(10);
  assert.ok(Math.abs(s.x - 1) < 1e-6);
});

test("bounce 0 never overshoots; positive bounce does", () => {
  const peak = (bounce) => {
    const s = new Spring(0, { duration: 0.4, bounce }).to(1);
    let max = 0;
    for (let i = 0; i < 240; i++) {
      s.step(1 / 120);
      max = Math.max(max, s.x);
    }
    return max;
  };
  assert.ok(peak(0) <= 1 + 1e-9);
  assert.ok(peak(0.3) > 1.03, "ζ = 0.7 overshoots by about 4.6%");
});

test("retargeting keeps velocity instead of stopping dead", () => {
  const s = new Spring(0, { duration: 0.4 }).to(1);
  for (let i = 0; i < 6; i++) s.step(1 / 60);
  const v = s.velocity[0];
  assert.ok(v > 0);
  s.to(-1);
  assert.equal(s.velocity[0], v);
  s.step(1 / 240);
  assert.ok(s.velocity[0] > 0, "it decelerates through its momentum, no instant reversal");
});

test("settles exactly on its target and reports rest", () => {
  const s = new Spring([0, 0], { duration: 0.3 }).to(0.01, -0.02);
  let frames = 0;
  while (s.step(1 / 60)) frames++;
  assert.deepEqual([...s.value], [0.01, -0.02]);
  assert.ok(frames < 60, "a 0.3 s spring is at rest within a second");
});

test("CSS easing is generated from the same spring", () => {
  const { easing, duration } = cssSpring(0.4, 0);
  assert.match(easing, /^linear\(0, /);
  assert.ok(easing.endsWith(", 1)"));
  assert.ok(duration > 300 && duration < 1200);
});
