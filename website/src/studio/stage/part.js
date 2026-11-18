// One component on (or above) the board, driven entirely by springs.
//
// Coordinates are board-local metres: PCB top at y = 0, socket origins at the
// component's mounting point. The object hierarchy is
//   object (position)  →  pivot (lean, at the top of the part)  →  model
// so a carried part leans from where a hand would hold it, not from its pins.
import * as THREE from "three";
import { MOTION, Spring } from "../spring.js";
import { materialsOf } from "./assets.js";

const PIVOT_HEIGHT = { key: 0.015, encoder: 0.022, pot: 0.022, fader: 0.012 };
const KEY_TRAVEL = 0.0035;
const FADER_TRAVEL = 0.06;
const CAP_LIFT = 0.006; // caps rise this far as they fade off

export class Part {
  constructor(type, template) {
    this.type = type;
    this.object = new THREE.Group();
    this.pivot = new THREE.Group();
    this.model = template.clone(true);
    const h = PIVOT_HEIGHT[type];
    this.pivot.position.y = h;
    this.model.position.y = -h;
    this.pivot.add(this.model);
    this.object.add(this.pivot);
    this.object.userData.part = this;

    // Moving geometry for Play (keycap + stem, knob, fader handle + cap).
    this.moving = new THREE.Group();
    const movers = this.model.children.filter((c) => c.name.startsWith("moving"));
    if (type === "encoder" || type === "pot") {
      // Rotate knobs around their own axis.
      const box = new THREE.Box3();
      movers.forEach((m) => box.expandByObject(m));
      const c = box.getCenter(new THREE.Vector3());
      this.moving.position.set(c.x, 0, c.z);
      movers.forEach((m) => m.position.sub(new THREE.Vector3(c.x, 0, c.z)));
    }
    movers.forEach((m) => this.moving.add(m));
    this.model.add(this.moving);
    this.restMoving = this.moving.position.clone();
    this.caps = [];
    this.model.traverse((o) => o.userData.cap && this.caps.push(o));
    for (const c of this.caps) c.userData.restY = c.position.y;

    const box = new THREE.Box3().setFromObject(this.model);
    this.size = box.getSize(new THREE.Vector3());
    this.height = box.max.y + h; // top of the part above its mounting point
    // An invisible box makes small parts easy to grab.
    const hit = new THREE.Mesh(
      new THREE.BoxGeometry(this.size.x + 0.003, this.size.y + 0.003, this.size.z + 0.003),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    box.getCenter(hit.position);
    hit.position.y -= h;
    hit.userData.owner = this;
    this.hit = hit;
    this.pivot.add(hit);

    this.pos = new Spring([0, 0, 0], { ...MOTION.seat, precision: 2e-6 });
    this.raise = new Spring(0, { ...MOTION.hover, precision: 2e-6 }); // hover/preview rise
    this.lean = new Spring([0, 0], { ...MOTION.tilt, precision: 1e-4 });
    this.alpha = new Spring(1, { ...MOTION.fade, precision: 2e-3 });
    this.scale = new Spring(1, { ...MOTION.fade, precision: 1e-4 });
    // Play controls.
    this.press = new Spring(0, { ...MOTION.keyUp, precision: 1e-6 });
    this.turn = new Spring(0, { ...MOTION.detent, precision: 1e-4 });
    this.slide = new Spring(0, { ...MOTION.detent, precision: 1e-6 });
    this.cap = new Spring(1, { ...MOTION.seat, precision: 2e-3 });
    this.capDelay = 0;

    // Vertical "fall" toward the board. While falling, gravity rather than a
    // spring owns y so there is a definite moment of contact.
    this.fall = null;
    this.tracked = false;
    this.own = false;
    this.opacity = 1;
    this.capOpacity = 1;
    this.slot = null;
    this.onSettled = null;
  }

  get position() {
    return this.object.position;
  }

  place(x, y, z) {
    this.pos.snap(x, y, z);
    this.fall = null;
    this.apply();
    return this;
  }

  // Drop onto the board from the current height. `onContact(speed)` fires at
  // the instant it touches, which is when sound and haptics belong.
  land(x, z, { onContact, duration } = {}) {
    const y = this.pos.y;
    const vy = this.pos.velocity[1];
    const height = Math.max(0, y);
    // Heavier-feeling than a spring: accelerate into the socket and stop.
    const t = duration ?? 0.12 + height * 6;
    // height = -vy·t + ½·g·t²  (vy ≤ 0 is already falling)
    const v0 = Math.min(vy, 0);
    const g = Math.max(0.05, (2 * (height + v0 * t)) / (t * t));
    this.fall = { g, vy: v0, onContact };
    this.pos.configure(Math.max(0.16, t * 1.05), 0).to(x, 0, z);
  }

  // Lean (radians) toward a pendulum pose; [0, 0] is upright.
  setLean(x, z) {
    this.lean.to(x, z);
  }

  setOpacity(alpha) {
    this.alpha.to(alpha);
  }

  // Put the cap/knob on or lift it off, optionally after `delay` seconds.
  showCaps(show, delay = 0) {
    this.capGoal = show ? 1 : 0;
    this.capDelay = delay;
    if (!delay) this.cap.to(this.capGoal);
  }

  ownMaterials() {
    if (this.own) return;
    this.own = true;
    this.model.traverse((o) => {
      if (!o.isMesh && !o.isLineSegments) return;
      if (o === this.hit) return;
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
      for (const m of materialsOf(o)) m.userData.base = { opacity: m.opacity, transparent: m.transparent };
    });
  }

  applyOpacity(alpha, cap) {
    if (Math.abs(alpha - this.opacity) < 1e-3 && Math.abs(cap - this.capOpacity) < 1e-3) return;
    this.opacity = alpha;
    this.capOpacity = cap;
    for (const c of this.caps) {
      c.visible = cap > 0.004;
      c.position.y = c.userData.restY + (1 - cap) * CAP_LIFT;
    }
    // Materials stay shared until something is actually part-transparent.
    if (!this.own && alpha > 0.999 && (cap < 0.004 || cap > 0.999)) return;
    this.ownMaterials();
    this.model.traverse((o) => {
      if ((!o.isMesh && !o.isLineSegments) || o === this.hit) return;
      const a = o.userData.cap ? alpha * cap : alpha;
      for (const m of materialsOf(o)) {
        const base = m.userData.base;
        const transparent = a < 0.999 || base.transparent;
        if (m.transparent !== transparent) m.needsUpdate = true;
        m.transparent = transparent;
        m.opacity = base.opacity * a;
        if (o.isMesh) o.castShadow = a > 0.5 && !base.transparent;
      }
    });
  }

  step(dt) {
    let busy = false;
    if (this.fall) {
      // Horizontal: spring. Vertical: constant acceleration until contact.
      const f = this.fall;
      const y0 = this.pos.value[1];
      this.pos.step(dt);
      f.vy -= f.g * dt;
      const y = y0 + f.vy * dt;
      this.pos.value[1] = Math.max(0, y);
      if (y <= 0) {
        const speed = -f.vy;
        this.fall = null;
        this.pos.value[1] = 0;
        this.pos.velocity[1] = 0;
        this.pos.target[1] = 0;
        f.onContact?.(speed);
      } else {
        this.pos.velocity[1] = f.vy;
        busy = true;
      }
    } else if (this.tracked) {
      // The hand owns x/z while carrying; only height is sprung.
      const [x, , z] = this.pos.value;
      const [vx, , vz] = this.pos.velocity;
      busy = this.pos.step(dt);
      this.pos.value[0] = x;
      this.pos.value[2] = z;
      this.pos.velocity[0] = vx;
      this.pos.velocity[2] = vz;
    } else busy = this.pos.step(dt);
    busy = this.raise.step(dt) | busy;
    busy = this.lean.step(dt) | busy;
    busy = this.alpha.step(dt) | busy;
    busy = this.scale.step(dt) | busy;
    busy = this.press.step(dt) | busy;
    busy = this.turn.step(dt) | busy;
    busy = this.slide.step(dt) | busy;
    if (this.capDelay > 0) {
      this.capDelay -= dt;
      if (this.capDelay <= 0) this.cap.to(this.capGoal);
      busy = true;
    }
    busy = this.cap.step(dt) | busy;
    this.apply();
    if (!busy && this.onSettled) {
      const done = this.onSettled;
      this.onSettled = null;
      done(this);
    }
    return Boolean(busy);
  }

  apply() {
    const [x, y, z] = this.pos.value;
    this.object.position.set(x, y + this.raise.x, z);
    this.pivot.rotation.set(this.lean.value[0], 0, this.lean.value[1]);
    this.object.scale.setScalar(this.scale.x);
    this.applyOpacity(Math.max(0, Math.min(1, this.alpha.x)), Math.max(0, Math.min(1, this.cap.x)));
    this.object.visible = this.alpha.x > 0.004;
    // Play motions.
    if (this.type === "key") this.moving.position.y = this.restMoving.y - this.press.x * KEY_TRAVEL;
    else if (this.type === "fader") this.moving.position.x = this.restMoving.x + this.slide.x * FADER_TRAVEL;
    else this.moving.rotation.y = -this.turn.x;
  }

  dispose() {
    this.object.removeFromParent();
    if (!this.own) return;
    this.model.traverse((o) => {
      if (o.isMesh || o.isLineSegments) materialsOf(o).forEach((m) => m.dispose());
    });
  }
}

export { KEY_TRAVEL, FADER_TRAVEL };
