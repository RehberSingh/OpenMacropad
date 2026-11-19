// The 3D board: scene graph, document reconciliation, Build-mode carrying,
// Play-mode controls and the frame loop.
//
// Motion principles (see README "Motion"):
// - Direct manipulation is 1:1. A carried part sits exactly under the pointer;
//   springs only add things the hand can't: lift, lean, socket attraction.
// - Velocity is never thrown away. Releasing a part hands the pointer's
//   velocity to the spring that takes over, so motion never stalls or jumps.
// - Weight, not bounce. Parts accelerate into sockets and stop on contact;
//   sound, haptics and the board's tiny give all happen at that instant.
// - Restraint. No squash, no spin, no overshoot on things that are heavy.
import * as THREE from "three";
import { gsap } from "gsap";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { ACCEPTS, allowed, isFaderRow, occupied, parts as listParts, verdict as dropVerdict } from "../layout.js";
import { MOTION, Spring } from "../spring.js";
import { playAlign, playLift, playRefuse, playRemove, playSeat } from "../cues.js";
import { playSwitchSound } from "../../audio/switch.js";
import { playHoot } from "../../audio/owl.js";
import { playEncoderDetentSound, playEndStopSound, playFaderSlideGrain, playControlTouchSound } from "../../audio/controls.js";
import { triggerHaptic } from "../../core/util.js";
import { motionReduced } from "../../core/motion.js";
import { createRenderer, createStudio, radialTexture, ShadowTracker } from "./renderer.js";
import { CameraRig } from "./camera.js";
import { addCreases, loadAssets, materialsOf } from "./assets.js";
import { crumble } from "./crumble.js";
import { buildFaceplate } from "./faceplate.js";
import { Part } from "./part.js";
import { Markers } from "./markers.js";

const TILT = THREE.MathUtils.degToRad(26);
const CARRY = 0.014; // carried height above the PCB (m)
const HOVER = 0.0045; // height while held over a socket it will drop into
const MAGNET = 0.009; // attraction radius; under half the 19 mm socket pitch
const LEAN = 0.9; // radians of lean per m/s of carried speed
const LEAN_MAX = 0.18;
// On touch the carried part rides this far (CSS px) above the fingertip, so
// the finger never hides it or the socket under it.
export const TOUCH_REACH = 72;
const CASE = { x: 0.0461, z: 0.0536 };
const PLATE_WAIT = 0.15; // seconds the parts must be still before it sets down
// The base and faceplate come and go in two beats: they fly in from out of
// the frame and slow to a stop where the viewer's exploded view holds them
// (models/explode.js), then seat along its axis; going off, the reverse.
// Each beat starts and ends at rest, so the turn between them never jerks.
// Nothing fades.
const EXPLODE = { base: new THREE.Vector3(-0.026, -0.044, -0.005), plate: new THREE.Vector3(0.013, 0.034, 0.003) };
const ASSEMBLE = 0.95;
const MAKE_WAY = 0.48; // the faceplate stepping aside for a carried part
const FLY = 0.48; // of a move's time spent flying in or out of the frame
const flyIn = gsap.parseEase("power3.out");
const flyOut = gsap.parseEase("power3.in");
const seatEase = gsap.parseEase("power2.inOut");
const ENCODER_DETENT = (Math.PI * 2) / 20;
const POT_RANGE = THREE.MathUtils.degToRad(135);
const key = (row, col) => `${row}:${col}`;
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Studio {
  constructor(container, callbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.renderer = createRenderer(container);
    this.canvas = this.renderer.domElement;
    this.stage = createStudio(this.renderer);
    this.scene = this.stage.scene;
    this.rig = new CameraRig(this.canvas);
    this.camera = this.rig.camera;
    this.shadows = new ShadowTracker(this.renderer, this.scene);

    this.root = new THREE.Group(); // presentation tilt
    this.root.rotation.x = TILT;
    this.body = new THREE.Group(); // gives slightly on impact
    this.partsGroup = new THREE.Group();
    this.root.add(this.body);
    this.scene.add(this.root);
    this.give = new Spring([0, 0, 0], { ...MOTION.settle, precision: 1e-6 }); // dy, rotX, rotZ

    this.caseOn = true;
    this.calm = 0; // seconds since any part last moved
    this.parts = new Map(); // "row:col" → Part (faders use col 0)
    this.leaving = new Set(); // parts animating off the board
    this.snapAway = true; // parts off the board crumble to dust (Settings: Thanos snap)
    this.plateSeated = null; // setCase waiting for the faceplate
    this.tasks = new Map(); // part → per-frame script for a multi-stage motion
    this.doc = null;
    this.mode = "build";
    this.tool = null;
    this.drag = null;
    this.press = null;
    this.hovered = null;
    this.cursor = { row: 0, col: 0 };
    this.focused = false;
    this.selected = null;
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.renderCount = 0;
    this.dirty = true;
    this.caps = false;
    this.owl = false; // ook keycaps instead of the stock ones

    this.bindPointer();
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      callbacks.graphics?.(false);
    });
    this.canvas.addEventListener("webglcontextrestored", () => {
      this.stage.buildEnvironment();
      this.shadows.invalidate();
      this.dirty = true;
      callbacks.graphics?.(true);
    });
    this.clock = new THREE.Clock();
    this.setRunning(true);
  }

  // The viewer's reduced-motion setting and the system's both apply.
  get still() {
    return motionReduced();
  }

  // The frame loop stops while the studio is closed.
  setRunning(on) {
    this.clock.getDelta();
    this.renderer.setAnimationLoop(on ? () => this.frame(Math.min(this.clock.getDelta(), 1 / 15)) : null);
    this.dirty = true;
  }

  // ------------------------------------------------------------------ assets
  async load() {
    this.assets = await loadAssets(this.renderer);
    const { templates, catalog } = this.assets;
    this.sockets = catalog.sockets;
    // Copies: the viewer's custom modules are built from the templates too.
    this.boardModel = templates.board.clone(true);
    this.caseModel = templates.case.clone(true);
    this.body.add(this.boardModel, this.caseModel, this.partsGroup);
    this.base = new Layer(this.caseModel, EXPLODE.base, -1);
    // Faceplates are cut in the case's material.
    this.ivory = materialsOf(this.caseModel.getObjectByProperty("isMesh", true))[0];
    this.plate = new Layer(new THREE.Group(), EXPLODE.plate, 1);
    this.plate.cut = null;
    this.plate.snap(0);
    this.body.add(this.plate.model);
    this.markers = new Markers(this.body, (t, r, c) => this.socketFor(t, r, c));

    // A soft shadow under a carried part tells its height from any angle.
    this.carryShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: radialTexture([[0, 0.55], [0.45, 0.22], [1, 0]]),
        transparent: true,
        depthWrite: false,
        opacity: 0,
      }),
    );
    this.carryShadow.rotation.x = -Math.PI / 2;
    this.carryShadow.renderOrder = 1;
    this.body.add(this.carryShadow);
    this.dirty = true;
  }

  socket(type, row, col) {
    const s = this.sockets;
    const v =
      type === "fader" ? s.fader[Math.max(0, row - 1)] : type === "key" ? s.key[row * 4 + col] : s[type][col];
    return new THREE.Vector3(v[0], 0, v[1]);
  }
  // Where a part of `type` sits for row/col, falling back to the key grid.
  socketFor(type, row, col) {
    if (type === "fader") return row > 0 ? this.socket("fader", row, 0) : this.rowCenter(row);
    return this.socket(allowed(row, type) ? type : "key", row, col);
  }
  rowCenter(row) {
    return this.socket("key", row, 0).add(this.socket("key", row, 3)).multiplyScalar(0.5);
  }

  template(type, owl = this.owl) {
    return this.assets.templates[type === "key" && owl ? "key-owl" : type];
  }

  makePart(type) {
    const part = new Part(type, this.template(type));
    if (!this.caps) part.cap.snap(0);
    this.partsGroup.add(part.object);
    return part;
  }

  // ---------------------------------------------------------------- document
  // Bring the board to `doc`. `hint.carried` adopts a carried part for a
  // socket; everything else is matched by type and proximity, so an undone
  // move travels back instead of vanishing and reappearing.
  sync(doc, hint = {}) {
    const previous = this.doc;
    this.doc = doc;
    const animate = hint.animate !== false && Boolean(previous || hint.intro) && !this.still;
    const wanted = listParts(doc);
    const current = new Map(this.parts);
    const next = new Map();
    const pending = [];

    const adopt = hint.carried;
    for (const w of wanted) {
      const k = key(w.row, w.col);
      if (adopt && k === key(adopt.to.row, adopt.to.col) && w.type === adopt.part.type) {
        next.set(k, adopt.part);
        continue;
      }
      const p = current.get(k);
      if (p && p.type === w.type && !(adopt && k === key(adopt.to.row, adopt.to.col))) {
        next.set(k, p);
        current.delete(k);
      } else pending.push(w);
    }
    // Pair leftovers by type and distance: these parts travel.
    const travels = [];
    for (const w of [...pending]) {
      const dest = this.socket(w.type, w.row, w.col);
      let best = null;
      let bestD = Infinity;
      for (const [k, p] of current) {
        if (p.type !== w.type) continue;
        const d = p.position.distanceTo(dest);
        if (d < bestD) [best, bestD] = [k, d];
      }
      if (best === null) continue;
      const p = current.get(best);
      current.delete(best);
      pending.splice(pending.indexOf(w), 1);
      next.set(key(w.row, w.col), p);
      travels.push([p, w]);
    }

    this.parts = next;
    for (const [k, p] of next) {
      const [row, col] = k.split(":").map(Number);
      p.slot = { row, col };
      p.raise.to(0);
    }

    if (adopt) this.seatCarried(adopt.part, adopt.to);
    for (const [p, w] of travels) this.travel(p, w, animate);
    const quiet = pending.length > 2;
    const order = (w) => w.row + w.col;
    pending
      .sort((a, b) => order(a) - order(b))
      .forEach((w, i) => this.appear(w, animate ? i * 0.032 : 0, quiet, animate));
    let j = 0;
    for (const p of current.values()) this.vanish(p, animate ? j++ * 0.02 : 0, animate);

    if (this.selected && !this.parts.has(key(this.selected.row, this.selected.col))) this.selected = null;
    this.refreshMarkers();
    this.dirty = true;
  }

  // A carried part released over its socket: glide in and drop.
  seatCarried(part, to) {
    this.unscript(part);
    const dest = this.socket(part.type, to.row, to.col);
    part.tracked = false;
    part.setLean(0, 0);
    part.setOpacity(1);
    part.land(dest.x, dest.z, { onContact: (speed) => this.contact(part, speed) });
  }

  // A part moving between sockets on its own: rise, carry across, set down.
  travel(part, w, animate) {
    this.unscript(part);
    const dest = this.socket(w.type, w.row, w.col);
    if (!animate) return part.place(dest.x, 0, dest.z);
    const start = part.position.clone();
    const distance = Math.hypot(dest.x - start.x, dest.z - start.z);
    part.fall = null;
    part.pos.configure(MOTION.travel.duration, 0).to(dest.x, Math.min(0.011, 0.004 + distance * 0.18), dest.z);
    this.script(part, () => {
      const left = Math.hypot(dest.x - part.pos.x, dest.z - part.pos.z);
      if (left > distance * 0.38) return true;
      part.land(dest.x, dest.z, { onContact: (speed) => this.contact(part, speed, { quiet: true }) });
      return false;
    });
  }

  appear(w, delay, quiet, animate) {
    const part = this.makePart(w.type);
    const dest = this.socket(w.type, w.row, w.col);
    this.parts.set(key(w.row, w.col), part);
    part.slot = { row: w.row, col: w.col };
    if (!animate) return part.place(dest.x, 0, dest.z);
    part.place(dest.x, 0.012, dest.z);
    part.alpha.snap(0);
    part.object.visible = false;
    let wait = delay;
    this.script(part, (dt) => {
      wait -= dt;
      if (wait > 0) return true;
      part.alpha.configure(0.16, 0).to(1);
      part.land(dest.x, dest.z, {
        duration: 0.2,
        onContact: (speed) => {
          part.alpha.configure(MOTION.fade.duration, 0);
          this.contact(part, speed, { quiet });
        },
      });
      return false;
    });
  }

  vanish(part, delay = 0, animate = true) {
    this.leaving.add(part);
    if (!animate) {
      this.leaving.delete(part);
      return part.dispose();
    }
    let wait = delay;
    this.script(part, (dt) => {
      wait -= dt;
      if (wait > 0) return true;
      part.fall = null;
      if (this.snapAway && !this.still) {
        this.crumble(part);
        return true;
      }
      part.pos.configure(0.3, 0).to(part.pos.x, 0.01, part.pos.z);
      part.setOpacity(0);
      part.scale.to(0.97);
      part.onSettled = () => {
        this.leaving.delete(part);
        part.dispose();
      };
      return false;
    });
  }

  // Give a part a multi-stage motion, replacing any it already had, so a
  // quick undo/redo never leaves two scripts steering one part.
  script(part, fn) {
    part.onSettled = null;
    this.tasks.set(part, fn);
  }
  unscript(part) {
    this.tasks.delete(part);
    part.onSettled = null;
  }

  // The instant a part touches the PCB.
  contact(part, speed, { quiet = false } = {}) {
    const strength = Math.min(1, speed / 0.16);
    const p = part.position;
    playSeat(part.type, p.x, quiet ? strength * 0.5 : strength);
    if (!quiet) {
      triggerHaptic(8);
      this.markers.pulse(part.type, p);
    }
    // The board gives a fraction of a millimetre and rocks back.
    const mass = { key: 1, encoder: 1.1, pot: 1.1, fader: 1.6 }[part.type];
    const k = (quiet ? 0.35 : 1) * speed * mass;
    this.give.kick(-0.055 * k, 0.6 * k * (p.z / 0.05), -0.6 * k * (p.x / 0.0425));
    this.shadows.invalidate();
  }

  // ------------------------------------------------------------- appearance
  theme(dark) {
    this.stage.theme(dark);
    this.dirty = true;
  }
  // The faceplate comes and goes with the case. Resolves once both are
  // seated (or gone); `instant` skips the motion.
  setCase(visible, { instant = false } = {}) {
    this.caseOn = visible;
    this.dirty = true;
    if (!this.base) return Promise.resolve();
    if (instant || this.still) {
      this.base.snap(visible ? 1 : 0);
      if (!visible) this.plate.snap(0);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.base.go(visible ? 1 : 0, ASSEMBLE, this.awayDirection(), () => {
        if (!visible) return resolve();
        // Seated: the board takes its weight with a soft knock.
        playSeat("fader", 0, 0.45);
        this.give.kick(-0.004, 0, 0);
        // The plate follows the base in; done once it seats as well
        // (stepPlates), or can't. Already on, it is done now.
        if (this.plate.to === 1 && !this.plate.moving) return resolve();
        this.plateSeated?.();
        this.plateSeated = resolve;
      });
    });
  }

  // Up the screen in board coordinates, as far as it takes to leave the
  // frame from where the camera is now.
  awayDirection() {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.root.updateMatrixWorld(true);
    const q = new THREE.Quaternion();
    this.root.getWorldQuaternion(q);
    up.applyQuaternion(q.invert()).normalize();
    const distance = this.camera.position.distanceTo(this.rig.controls.target);
    const half = distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    return up.multiplyScalar(half + 0.075);
  }
  // Keycaps, knobs and fader caps. They come off in a quick ripple across
  // the board, the way a hand would work through it, rather than all at once.
  setCaps(show) {
    this.caps = show;
    for (const [key, part] of this.parts) {
      const [row, col] = key.split(":").map(Number);
      part.showCaps(show, this.still ? 0 : (row * 4 + col) * 0.018);
    }
    for (const part of this.leaving) part.showCaps(show);
    this.drag?.part?.showCaps(show);
    this.dirty = true;
  }

  // Swap every key's keycap between the stock cap and the ook (owl) cap. Keys
  // keep their sockets and Play state; only the model under them changes.
  setOwl(owl) {
    if (owl === this.owl) return;
    this.owl = owl;
    if (!this.assets) return;
    if (this.drag?.type === "key") this.cancel();
    for (const [k, old] of this.parts) {
      if (old.type !== "key") continue;
      const part = this.makePart("key");
      part.place(...old.pos.value);
      part.slot = old.slot;
      part.cap.snap(old.cap.x);
      part.capGoal = old.capGoal;
      part.press.snap(old.press.x);
      this.tasks.delete(old);
      old.dispose();
      this.parts.set(k, part);
      if (this.hovered === old) this.hovered = null;
    }
    this.dirty = true;
  }

  // The case carries a faceplate cut for the layout. It steps aside while a
  // part is carried or a socket is being chosen, and when the layout changes
  // under it; once the parts are still, it comes back cut for the new layout
  // and seats with a soft knock.
  stepPlates(dt) {
    const plate = this.plate;
    const cut = this.doc && JSON.stringify(this.doc.rows);
    const keep = this.caseOn && !this.drag?.lifted && !(this.mode === "build" && this.tool);
    const seated = () => {
      this.plateSeated?.();
      this.plateSeated = null;
    };
    // Waited for by setCase; it won't come while the case is off or a part
    // is in the way
    if (!keep) seated();
    if (plate.to === 1 && (!keep || plate.cut !== cut)) plate.go(0, this.base.moving ? ASSEMBLE : MAKE_WAY, this.awayDirection());
    const away = plate.to === 0 && plate.p <= 0;
    // In once the base has reached its exploded place: the base seats as
    // the faceplate arrives over it.
    const baseIn = this.base.to === 1 && (this.base.p >= 0.5 || !this.base.moving);
    if (cut && keep && away && baseIn && (this.calm >= PLATE_WAIT || this.base.moving)) {
      if (plate.cut !== cut) this.cutPlate(cut);
      plate.go(1, this.base.moving ? ASSEMBLE : MAKE_WAY, this.awayDirection(), () => {
        // Seated: one soft knock and the board takes the weight.
        playSeat("fader", 0, 0.7);
        this.give.kick(-0.006, 0, 0);
        seated();
      });
    }
    return plate.step(dt);
  }
  // A faceplate cut for `cut`, in place of the last one.
  cutPlate(cut) {
    const plate = this.plate;
    plate.model.children.forEach((old) => {
      old.removeFromParent();
      old.traverse((o) => {
        o.geometry?.dispose();
        if (o.isLineSegments) o.material.dispose();
      });
    });
    plate.model.add(buildFaceplate(this.doc.rows, this.ivory, addCreases));
    plate.cut = cut;
  }

  // ------------------------------------------------------------------ modes
  setMode(mode) {
    this.cancel();
    this.mode = mode;
    this.setTool(null);
    this.hover(null);
    this.canvas.style.cursor = "";
    this.refreshMarkers();
  }
  setTool(type) {
    this.tool = type;
    this.preview = null;
    this.canvas.style.cursor = type ? "copy" : "";
    if (type) this.revealFrom(null);
    this.refreshMarkers();
  }
  select(slot) {
    this.selected = slot;
    this.refreshMarkers();
  }
  setFocus(focused) {
    this.focused = focused;
    this.refreshMarkers();
  }
  moveCursor(slot) {
    this.cursor = slot;
    const d = this.drag;
    if (d?.keyboard) {
      const col = d.type === "fader" ? 0 : slot.col;
      const dest = this.socketFor(d.type, slot.row, col);
      d.target = { slot: { row: slot.row, col }, verdict: dropVerdict(this.doc, d.type, slot.row, col, d.from), pull: 1 };
      d.part.pos.configure(MOTION.seat.duration, 0).to(dest.x, CARRY, dest.z);
      this.previewTarget();
    }
    this.refreshMarkers();
  }

  // ----------------------------------------------------------------- frame
  frame(dt) {
    if (this.still) dt = 10; // reduced motion: every spring lands this frame
    if (this.hoverEvent) {
      this.hover(this.hoverEvent);
      this.hoverEvent = null;
    }
    let busy = this.rig.step(dt);
    if (this.drag?.lifted && !this.drag.keyboard) this.track(dt);
    for (const [part, task] of this.tasks) if (!task(dt)) this.tasks.delete(part);
    let moving = this.tasks.size > 0;
    for (const p of this.parts.values()) moving = p.step(dt) || moving;
    for (const p of this.leaving) moving = p.step(dt) || moving;
    this.calm = moving ? 0 : this.calm + dt;
    busy = moving || busy;
    if (this.markers) busy = this.markers.step(dt) || busy;
    busy = this.stepBoard(dt) || busy;
    if (!busy && !this.dirty) return;
    this.dirty = false;
    this.scene.updateMatrixWorld();
    this.shadows.update();
    this.renderer.render(this.scene, this.camera);
    this.renderCount++;
  }

  stepBoard(dt) {
    let busy = this.give.step(dt);
    const [dy, rx, rz] = this.give.value;
    this.body.position.y = dy;
    this.body.rotation.set(rx, 0, rz);
    if (this.base) {
      busy = this.base.step(dt) || busy;
      busy = this.stepPlates(dt) || busy;
    }
    // Carried-part shadow.
    const d = this.drag;
    const s = this.carryShadow;
    if (s) {
      const p = d?.lifted ? d.part : null;
      const target = p ? Math.max(0, 0.32 - p.position.y * 9) : 0;
      s.material.opacity += (target - s.material.opacity) * (1 - Math.exp(-dt * 20));
      s.visible = s.material.opacity > 0.005;
      if (p) {
        const spread = 1 + p.position.y * 40;
        const w = (p.type === "fader" ? 0.082 : 0.019) * spread;
        s.scale.set(w, (p.type === "fader" ? 0.02 : 0.019) * spread, 1);
        s.position.set(p.position.x, 0.0002, p.position.z);
      }
      if (s.visible) busy = true;
    }
    return Boolean(busy);
  }

  // ------------------------------------------------------------ picking
  ray(clientX, clientY) {
    const b = this.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - b.left) / b.width) * 2 - 1, -((clientY - b.top) / b.height) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, this.camera);
    return this.raycaster.ray;
  }
  // Board-local point under the pointer on a plane `height` above the PCB.
  planePoint(clientX, clientY, height = 0) {
    const ray = this.ray(clientX, clientY);
    this.root.updateMatrixWorld(true);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -height).applyMatrix4(this.root.matrixWorld);
    const hit = ray.intersectPlane(plane, new THREE.Vector3());
    return hit ? this.root.worldToLocal(hit) : null;
  }
  onBoard(p, margin = 0.004) {
    return Math.abs(p.x) < CASE.x + margin && Math.abs(p.z) < CASE.z + margin;
  }
  // Precise hits on real geometry win; the generous boxes only prefilter and
  // catch near misses on small parts.
  pick(clientX, clientY) {
    this.ray(clientX, clientY);
    this.scene.updateMatrixWorld();
    const boxes = this.raycaster.intersectObjects(
      [...this.parts.values()].map((p) => p.hit),
      false,
    );
    if (!boxes.length) return null;
    let best = null;
    for (const box of boxes) {
      const part = box.object.userData.owner;
      const hit = this.raycaster.intersectObject(part.model, true).find((h) => h.object.isMesh && h.object.visible && h.object !== part.hit);
      if (hit && (!best || hit.distance < best.hit.distance)) best = { part, hit };
    }
    const chosen = best ?? { part: boxes[0].object.userData.owner, hit: boxes[0] };
    return { part: chosen.part, point: this.root.worldToLocal(chosen.hit.point.clone()) };
  }
  partAt(row, col) {
    const cells = this.doc.rows[row];
    return this.parts.get(key(row, isFaderRow(cells) ? 0 : col)) ?? null;
  }

  // Nearest socket for `type` to board point `p`, the nearest legal one, and
  // how strongly it attracts.
  resolve(p, type, from) {
    let near = null;
    let nearD = Infinity;
    let best = null;
    let bestD = Infinity;
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < (type === "fader" ? 1 : 4); col++) {
        const q = this.socketFor(type, row, col);
        const d =
          type === "fader"
            ? Math.hypot(Math.max(0, Math.abs(p.x - q.x) - 0.03), p.z - q.z)
            : Math.hypot(p.x - q.x, p.z - q.z);
        const slot = { row, col };
        if (d < nearD) [near, nearD] = [slot, d];
        const v = dropVerdict(this.doc, type, row, col, from);
        if ((ACCEPTS.has(v) || v === "same") && allowed(row, type) && d < bestD) [best, bestD] = [{ slot, v, q }, d];
      }
    const pull = best ? smoothstep(MAGNET, MAGNET * 0.3, bestD) : 0;
    if (best && pull > 0) return { slot: best.slot, verdict: best.v, pull, at: best.q };
    const inCell = nearD < 0.0095;
    return {
      slot: inCell ? near : null,
      verdict: inCell ? dropVerdict(this.doc, type, near.row, near.col, from) : null,
      pull: 0,
      at: null,
    };
  }

  // ---------------------------------------------------------------- pointer
  bindPointer() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => this.down(e), true);
    // Hover picking is a raycast against real geometry: do it once per frame.
    c.addEventListener("pointermove", (e) => {
      if (!this.drag && !this.press) this.hoverEvent = e;
    });
    c.addEventListener("pointerleave", () => {
      this.hoverEvent = null;
      this.hover(null);
    });
    window.addEventListener("pointermove", (e) => this.move(e));
    window.addEventListener("pointerup", (e) => this.up(e));
    window.addEventListener("pointercancel", (e) => this.up(e, true));
    window.addEventListener("blur", () => this.cancel());
    c.addEventListener("dblclick", (e) => {
      if (!this.pick(e.clientX, e.clientY)) this.view("hero");
    });
  }

  down(e) {
    if (e.button !== 0 || !this.doc || !this.markers) return;
    if (this.drag) {
      // A second finger: give up the part and let the camera have the pinch.
      if (e.pointerType === "touch") this.cancel();
      return;
    }
    const hit = this.pick(e.clientX, e.clientY);
    if (this.mode === "play") {
      if (!hit) return;
      e.stopImmediatePropagation();
      this.playDown(hit.part, e);
      return;
    }
    if (!hit && !this.tool) return; // background: orbit
    e.stopImmediatePropagation();
    this.rig.anim = null;
    this.rig.controls.enabled = false;
    const tool = hit ? null : this.tool;
    this.drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      touch: e.pointerType === "touch",
      reach: e.pointerType === "touch" ? new Spring(0, { ...MOTION.lift, precision: 0.05 }) : null,
      type: hit ? hit.part.type : tool,
      part: hit?.part ?? null,
      from: hit ? { ...hit.part.slot } : null,
      grab: hit ? hit.point : null,
      lifted: false,
      tap: !hit,
    };
  }

  // Start carrying a new part from the tray.
  beginTray(type, e) {
    if (!this.markers || this.mode !== "build") return;
    this.cancel();
    this.setTool(null);
    this.rig.anim = null;
    this.rig.controls.enabled = false;
    this.drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      touch: e.pointerType === "touch",
      reach: e.pointerType === "touch" ? new Spring(0, { ...MOTION.lift, precision: 0.05 }) : null,
      type,
      part: null,
      from: null,
      grab: null,
      lifted: false,
      tray: true,
    };
  }

  move(e) {
    const d = this.drag;
    if (this.press && this.press.id === e.pointerId) return this.playMove(e);
    if (!d || d.id !== e.pointerId || d.keyboard) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.lifted) {
      const threshold = d.touch ? 8 : 4;
      if (Math.hypot(d.x - d.startX, d.y - d.startY) < threshold) return;
      if (d.tap) return; // tool mode taps don't drag
      this.lift();
    }
    this.dirty = true;
  }

  up(e, cancelled = false) {
    if (this.press && this.press.id === e.pointerId) return this.playUp();
    const d = this.drag;
    if (!d || d.id !== e.pointerId || d.keyboard) return;
    this.rig.controls.enabled = true;
    if (cancelled) return this.cancel();
    if (d.lifted) return this.release();
    this.drag = null;
    if (d.tray) return; // a click on a tray card arms it instead (handled by UI)
    if (d.part) {
      this.select({ ...d.from });
      this.callbacks.select?.({ ...d.from });
      return;
    }
    // Tap with a tool armed: place at the tapped socket.
    const p = this.planePoint(e.clientX, e.clientY, 0);
    if (!p || !this.onBoard(p, 0)) return this.callbacks.select?.(null);
    const r = this.resolve(p, d.type, null);
    if (r.slot) this.placeNew(d.type, r.slot);
  }

  hover(e) {
    if (!this.doc || !this.markers) return;
    const hit = e && e.pointerType !== "touch" ? this.pick(e.clientX, e.clientY) : null;
    const part = hit?.part ?? null;
    if (this.mode === "play") {
      this.canvas.style.cursor = part ? (part.type === "key" ? "pointer" : "grab") : "";
      return;
    }
    if (this.tool) {
      const p = e && this.planePoint(e.clientX, e.clientY, 0);
      const r = p && this.onBoard(p, 0) ? this.resolve(p, this.tool, null) : null;
      const next = r?.slot ? { slot: r.slot, verdict: r.verdict } : null;
      if (JSON.stringify(next) !== JSON.stringify(this.preview)) {
        this.preview = next;
        this.refreshMarkers();
      }
      return;
    }
    if (part === this.hovered) return;
    this.hovered?.raise.to(0);
    this.hovered = part;
    part?.raise.configure(MOTION.hover.duration, 0).to(0.0012);
    this.canvas.style.cursor = part ? "grab" : "";
  }

  // --------------------------------------------------------------- carrying
  lift() {
    const d = this.drag;
    d.lifted = true;
    this.hover(null);
    this.setTool(null);
    let part = d.part;
    let grabHeight;
    if (part) {
      this.unscript(part);
      this.parts.delete(key(d.from.row, d.from.col));
      this.leaving.add(part);
      grabHeight = THREE.MathUtils.clamp(d.grab.y, 0.002, part.height);
      d.offset = new THREE.Vector2(part.position.x - d.grab.x, part.position.z - d.grab.z);
      playLift(part.type, part.position.x);
    } else {
      part = d.part = this.makePart(d.type);
      this.leaving.add(part);
      grabHeight = part.height * 0.6;
      d.offset = new THREE.Vector2(0, 0);
      const p = this.planePoint(d.x, d.y, grabHeight + CARRY) ?? new THREE.Vector3();
      part.place(p.x, CARRY, p.z);
      // Materialise under the pointer rather than popping in.
      part.alpha.snap(0).to(1);
      part.scale.snap(0.92).to(1);
    }
    part.raise.to(0);
    part.fall = null;
    part.tracked = true;
    part.pos.configure(MOTION.lift.duration, 0);
    part.pos.target[1] = CARRY;
    d.grabHeight = grabHeight;
    d.velocity = new THREE.Vector2();
    d.lastXZ = null;
    d.target = null;
    d.liftGoal = CARRY;
    // Slide out from under the finger as it lifts.
    d.reach?.to(TOUCH_REACH);
    this.revealFrom(part.position);
    this.callbacks.carrying?.(d.type, true);
    triggerHaptic(5);
    this.track(0);
  }

  // Pin the carried part to the pointer, add magnet/lean, update the target.
  track(dt) {
    const d = this.drag;
    const part = d.part;
    // Two readings of the pointer: where the grabbed point is now, at the
    // part's current height (so it never leaves the cursor, even mid-lift),
    // and where it would be with the part seated. Sockets are chosen from the
    // second, so aiming isn't thrown off by the parallax of the lift.
    // On touch the part slides out from under the finger, and the point it
    // is held by eases from where it was grabbed down to its foot, so what
    // sits just above the fingertip is exactly what lands in the socket.
    if (d.reach?.step(dt)) this.dirty = true;
    const t = d.reach ? d.reach.x / TOUCH_REACH : 0;
    const py = d.y - (d.reach?.x ?? 0);
    const held = d.grabHeight * (1 - t);
    const raw = this.planePoint(d.x, py, held + part.pos.y + part.raise.x);
    const aim = this.planePoint(d.x, py, held);
    if (!raw || !aim) return;
    raw.x += d.offset.x * (1 - t);
    raw.z += d.offset.y * (1 - t);
    aim.x += d.offset.x * (1 - t);
    aim.z += d.offset.y * (1 - t);
    const offBoard = !this.onBoard(aim, 0.006);
    const r = offBoard ? { slot: null, verdict: null, pull: 0, at: null } : this.resolve(aim, d.type, d.from);
    // Attraction toward a legal socket. It is a pure function of the pointer
    // (no spring), so it can't lag or jitter, and it fades to zero before the
    // midpoint between sockets, so it never jumps from one to the next.
    const x = r.at ? raw.x + (r.at.x - raw.x) * r.pull : raw.x;
    const z = r.at ? raw.z + (r.at.z - raw.z) * r.pull : raw.z;
    // Hover lower over a socket it will drop into.
    d.liftGoal = CARRY + (HOVER - CARRY) * r.pull;
    part.pos.target[1] = d.liftGoal;
    if (dt > 0) {
      if (d.lastXZ) {
        const k = 1 - Math.exp(-dt * 22);
        d.velocity.x += ((x - d.lastXZ.x) / dt - d.velocity.x) * k;
        d.velocity.y += ((z - d.lastXZ.y) / dt - d.velocity.y) * k;
      }
      d.lastXZ = new THREE.Vector2(x, z);
      // Lean like something held from above: the base trails the motion.
      const lean = (v) => THREE.MathUtils.clamp(v * LEAN, -LEAN_MAX, LEAN_MAX);
      if (this.still) part.setLean(0, 0);
      else part.setLean(lean(d.velocity.y), -lean(d.velocity.x));
    }
    part.pos.value[0] = x;
    part.pos.value[2] = z;
    part.pos.target[0] = x;
    part.pos.target[2] = z;
    part.pos.velocity[0] = d.velocity.x;
    part.pos.velocity[2] = d.velocity.y;
    part.apply();

    const changed =
      r.slot?.row !== d.target?.slot?.row || r.slot?.col !== d.target?.slot?.col || r.verdict !== d.target?.verdict;
    const locked = r.pull > 0.6;
    if (locked && (!d.locked || changed) && r.verdict !== "same") {
      playAlign(x);
      triggerHaptic(3);
    }
    d.locked = locked;
    if (!offBoard) d.visited = true;
    // A new part still on its way from the tray needs no "cancel" warning.
    const away = offBoard ? (d.from ? "remove" : d.visited ? "cancel" : null) : null;
    if (offBoard !== d.offBoard) {
      d.offBoard = offBoard;
      // Off the board a placed part will be removed: let it look tentative.
      part.setOpacity(offBoard ? 0.45 : 1);
      this.callbacks.carryState?.(away);
    }
    d.target = r.slot ? r : null;
    if (changed) {
      this.previewTarget();
      this.refreshMarkers();
      this.callbacks.carryState?.(offBoard ? away : r.verdict, r.slot, d.type);
    }
  }

  // Show what else a drop would move: swapped parts rise to make way,
  // replaced ones turn translucent.
  previewTarget() {
    const d = this.drag;
    const affected = new Map();
    if (d?.target?.slot && (d.target.verdict === "swap" || d.target.verdict === "replace")) {
      const { row, col } = d.target.slot;
      for (const [k, p] of this.parts) {
        const [r, c] = k.split(":").map(Number);
        if (r !== row) continue;
        if (d.type === "fader" || p.type === "fader" || c === col) affected.set(p, d.target.verdict);
      }
    }
    for (const p of this.parts.values()) {
      const v = affected.get(p);
      p.raise.configure(MOTION.hover.duration, 0).to(v === "swap" ? 0.003 : v === "replace" ? 0.0015 : 0);
      p.setOpacity(v === "replace" ? 0.4 : 1);
    }
  }

  release() {
    const d = this.drag;
    const part = d.part;
    this.drag = null;
    part.tracked = false;
    this.callbacks.carrying?.(d.type, false);
    this.callbacks.carryState?.(null);
    const t = d.target;
    if (d.offBoard) {
      if (d.from) {
        this.throwAway(part);
        playRemove(part.position.x);
        this.commit(removeAt(this.doc, d.from), { label: "Removed", kind: "remove", type: d.type });
      } else this.dismiss(part);
    } else if (t?.slot && ACCEPTS.has(t.verdict)) {
      this.leaving.delete(part);
      const col = d.type === "fader" ? 0 : t.slot.col;
      const next = this.drop(d.type, t.slot.row, col, d.from);
      this.commit(next, {
        carried: { part, to: { row: t.slot.row, col } },
        label: t.verdict === "replace" ? "Replaced" : t.verdict === "swap" ? "Swapped" : d.from ? "Moved" : "Added",
        kind: t.verdict,
        type: d.type,
      });
    } else {
      if (t?.slot && t.verdict !== "same") {
        playRefuse(part.position.x);
        this.callbacks.refused?.(d.type, t.slot, t.verdict);
      }
      this.returnHome(part, d);
    }
    this.previewTarget();
    this.refreshMarkers();
  }

  drop(type, row, col, from) {
    return this.callbacks.drop(type, row, col, from);
  }
  commit(next, info) {
    this.callbacks.commit(next, info);
  }

  // Cancelled or refused: the part glides back with the hand's momentum.
  returnHome(part, d) {
    if (!d.from) return this.dismiss(part);
    const home = this.socket(part.type, d.from.row, d.from.col);
    this.unscript(part);
    part.setLean(0, 0);
    part.setOpacity(1);
    part.pos.configure(MOTION.home.duration, 0).to(home.x, part.pos.y, home.z);
    const start = Math.hypot(home.x - part.pos.x, home.z - part.pos.z);
    this.script(part, () => {
      const left = Math.hypot(home.x - part.pos.x, home.z - part.pos.z);
      if (left > Math.max(0.0012, start * 0.3)) return true;
      part.land(home.x, home.z, { onContact: (speed) => this.contact(part, speed, { quiet: true }) });
      return false;
    });
    this.leaving.delete(part);
    this.parts.set(key(d.from.row, d.from.col), part);
    part.slot = { ...d.from };
  }

  // A new part that wasn't placed recedes and fades.
  dismiss(part) {
    this.unscript(part);
    this.leaving.add(part);
    part.setLean(0, 0);
    if (this.snapAway && !this.still) return this.crumble(part);
    part.setOpacity(0);
    part.scale.to(0.92);
    part.pos.configure(0.3, 0).to(part.pos.x, part.pos.y + 0.004, part.pos.z);
    part.onSettled = () => {
      this.leaving.delete(part);
      part.dispose();
    };
  }

  // Released off the board: keep the throw's momentum while it fades.
  throwAway(part) {
    this.unscript(part);
    part.setLean(0, 0);
    const [vx, , vz] = part.pos.velocity;
    if (this.snapAway && !this.still) return this.crumble(part, new THREE.Vector3(vx, 0, vz));
    const coast = 0.18; // seconds of momentum carried into the rest point
    part.pos.configure(0.45, 0).to(part.pos.x + vx * coast, part.pos.y + 0.006, part.pos.z + vz * coast);
    part.setOpacity(0);
    part.scale.to(0.94);
    part.onSettled = () => {
      this.leaving.delete(part);
      part.dispose();
    };
  }
  // Off the board as dust, the way a module unplugged from the hub goes. It
  // stops where it is; the wind carries its dust away from the board, up,
  // and on along any throw (`push`, board space, m/s).
  crumble(part, push = null) {
    part.place(...part.pos.value);
    part.setOpacity(1);
    part.scale.snap(part.scale.x);
    this.root.updateMatrixWorld(true);
    const at = part.object.getWorldPosition(new THREE.Vector3());
    const out = at.clone().sub(this.body.getWorldPosition(new THREE.Vector3())).setY(0);
    if (out.lengthSq() < 1e-8) out.set(1, 0, 0);
    const wind = out.normalize().multiplyScalar(0.022).add(new THREE.Vector3(0, 0.018, 0));
    if (push) wind.addScaledVector(push.applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion())), 0.3);
    const dust = crumble(part, this.scene, { renderer: this.renderer, camera: this.camera }, wind);
    this.script(part, (dt) => {
      // The shadow crumbles with it, though nothing moves
      this.shadows.invalidate();
      if (dust.step(dt)) return true;
      dust.dispose();
      this.leaving.delete(part);
      part.dispose();
      return false;
    });
  }


  cancel() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.rig.controls.enabled = true;
    if (d.lifted) {
      d.part.tracked = false;
      this.callbacks.carrying?.(d.type, false);
      this.callbacks.carryState?.(null);
      this.returnHome(d.part, d);
      this.previewTarget();
    }
    this.refreshMarkers();
  }

  // Tap/keyboard placement of a new part: it drops in from above.
  placeNew(type, slot) {
    const col = type === "fader" ? 0 : slot.col;
    const v = dropVerdict(this.doc, type, slot.row, col);
    if (!ACCEPTS.has(v)) {
      playRefuse(this.socketFor(type, slot.row, col).x);
      this.callbacks.refused?.(type, slot, v);
      this.flashRefuse(type, slot);
      return false;
    }
    const part = this.makePart(type);
    const dest = this.socket(type, slot.row, col);
    part.place(dest.x, 0.016, dest.z);
    part.alpha.snap(0).configure(0.14, 0).to(1);
    const next = this.drop(type, slot.row, col, null);
    this.commit(next, {
      carried: { part, to: { row: slot.row, col } },
      label: v === "replace" ? "Replaced" : "Added",
      kind: v,
      type,
    });
    return true;
  }

  flashRefuse(type, slot) {
    const m = type === "fader" && slot.row > 0 ? this.markers.fader[slot.row - 1] : this.markers.key[slot.row * 4 + slot.col];
    m.set("refuse");
    setTimeout(() => this.refreshMarkers(), 450);
  }

  // Keyboard: pick up the part under the cursor / put it down.
  carry(slot) {
    const part = this.partAt(slot.row, slot.col);
    if (!part) return false;
    this.cancel();
    const from = { ...part.slot };
    this.unscript(part);
    this.parts.delete(key(from.row, from.col));
    this.leaving.add(part);
    part.fall = null;
    part.pos.configure(MOTION.lift.duration, 0).to(part.pos.x, CARRY, part.pos.z);
    playLift(part.type, part.position.x);
    this.drag = { keyboard: true, part, type: part.type, from, lifted: true, target: null };
    this.revealFrom(part.position);
    this.moveCursor(slot);
    return true;
  }
  putDown() {
    const d = this.drag;
    if (!d?.keyboard) return;
    this.drag = null;
    const t = d.target;
    if (t && ACCEPTS.has(t.verdict)) {
      this.leaving.delete(d.part);
      const next = this.drop(d.type, t.slot.row, t.slot.col, d.from);
      this.commit(next, { carried: { part: d.part, to: t.slot }, label: "Moved", kind: t.verdict, type: d.type });
    } else {
      if (t && t.verdict !== "same") playRefuse(d.part.position.x);
      this.returnHome(d.part, d);
    }
    this.previewTarget();
    this.refreshMarkers();
  }

  // ---------------------------------------------------------------- markers
  // Markers appear as a ripple spreading from where the part was picked up.
  revealFrom(origin) {
    this.revealOrigin = origin ? origin.clone() : null;
    this.revealing = true;
  }

  refreshMarkers() {
    if (!this.markers || !this.doc) return;
    this.dirty = true;
    const d = this.drag?.lifted ? this.drag : null;
    const type = d?.type ?? (this.mode === "build" ? this.tool : null);
    const target = d ? d.target : this.preview;
    this.markers.layout(type ?? "key");
    const isTarget = (row, col) =>
      target?.slot && target.slot.row === row && (type === "fader" || target.slot.col === col);
    const toneFor = (v) => (v === "swap" || v === "replace" ? "swap" : ACCEPTS.has(v) || v === "same" ? "target" : "refuse");
    const reveal = this.revealing;
    this.revealing = false;
    const delayFor = (m) => {
      if (!reveal || !this.revealOrigin) return reveal ? 0.02 * (m.slot.row + m.slot.col) : 0;
      const p = m.mesh.position;
      return Math.hypot(p.x - this.revealOrigin.x, p.z - this.revealOrigin.z) * 2.2;
    };
    const fromHere = (row, col) => d?.from && d.from.row === row && (d.type === "fader" || d.from.col === col);
    for (const m of this.markers.key) {
      const { row, col } = m.slot;
      let tone = "hidden";
      if (this.mode !== "build") tone = "hidden";
      else if (!type) {
        const focus = this.focused && this.cursor.row === row && this.cursor.col === col && !isFaderRow(this.doc.rows[row]);
        const sel = this.selected && this.selected.row === row && this.selected.col === col;
        tone = focus || sel ? "focus" : "hidden";
      } else if (type === "fader") tone = target?.slot?.row === 0 && row === 0 ? "refuse" : "hidden";
      else if (isTarget(row, col)) tone = toneFor(target.verdict);
      else if (!allowed(row, type)) tone = "hidden";
      else tone = occupied(this.doc, type, row, col) && !fromHere(row, col) ? "occupied" : "open";
      m.set(tone, { delay: m.tone === "hidden" ? delayFor(m) : 0 });
    }
    for (const m of this.markers.fader) {
      const { row } = m.slot;
      let tone = "hidden";
      if (this.mode !== "build") tone = "hidden";
      else if (!type) {
        const fader = isFaderRow(this.doc.rows[row]);
        const focus = this.focused && fader && this.cursor.row === row;
        const sel = fader && this.selected?.row === row;
        tone = focus || sel ? "focus" : "hidden";
      } else if (type !== "fader") tone = isTarget(row, 0) && isFaderRow(this.doc.rows[row]) ? toneFor(target.verdict) : "hidden";
      else if (isTarget(row, 0)) tone = toneFor(target.verdict);
      else tone = occupied(this.doc, "fader", row, 0) && !fromHere(row, 0) ? "occupied" : "open";
      m.set(tone, { delay: m.tone === "hidden" ? delayFor(m) : 0 });
    }
  }

  // ------------------------------------------------------------------- play
  playDown(part, e) {
    this.rig.controls.enabled = false;
    const center = part.position.clone();
    this.root.localToWorld(center);
    center.project(this.camera);
    const b = this.canvas.getBoundingClientRect();
    const sx = b.left + ((center.x + 1) / 2) * b.width;
    const sy = b.top + ((1 - center.y) / 2) * b.height;
    this.press = { id: e.pointerId, part, sx, sy, angle: Math.atan2(e.clientY - sy, e.clientX - sx), x: e.clientX, y: e.clientY };
    const p = part;
    const def = { name: `Key_${p.slot.row * 4 + p.slot.col + 1}`, switchVariant: "blue" };
    if (p.type === "key") {
      p.press.configure(MOTION.keyDown.duration, 0).to(1);
      playSwitchSound(def, "down", p.object);
      if (this.caps && this.owl) playHoot(p.slot.row, p.slot.col, p.position.x); // only the owl keycap hoots
      triggerHaptic(6);
      this.callbacks.played?.(p.slot, "key", 1);
    } else {
      playControlTouchSound(p.type, "down", p.object);
      if (p.type === "fader") {
        const q = this.planePoint(e.clientX, e.clientY, 0.012);
        this.press.startX = q?.x ?? 0;
        this.press.startValue = p.slide.x;
      }
      this.canvas.style.cursor = "grabbing";
    }
    this.dirty = true;
  }

  playMove(e) {
    const s = this.press;
    const p = s.part;
    if (p.type === "key") return;
    if (p.type === "fader") {
      const q = this.planePoint(e.clientX, e.clientY, 0.012);
      if (!q) return;
      const prev = p.slide.x;
      const limits = faderLimits(p);
      let v = s.startValue + (q.x - s.startX) / 0.06;
      if (v < limits[0] || v > limits[1]) {
        if (!s.atStop) playEndStopSound("fader", p.object);
        s.atStop = true;
        v = THREE.MathUtils.clamp(v, limits[0], limits[1]);
      } else s.atStop = false;
      p.slide.snap(v);
      const speed = Math.min(1, (Math.abs(v - prev) * 60) / 1.5);
      if (speed > 0.02) playFaderSlideGrain(speed, p.object);
      this.callbacks.played?.(p.slot, "fader", (v - limits[0]) / (limits[1] - limits[0]));
    } else {
      const angle = Math.atan2(e.clientY - s.sy, e.clientX - s.sx);
      let delta = angle - s.angle;
      if (delta > Math.PI) delta -= Math.PI * 2;
      if (delta < -Math.PI) delta += Math.PI * 2;
      s.angle = angle;
      const before = p.turn.x;
      let v = before + delta;
      if (p.type === "pot") {
        if (v > POT_RANGE || v < -POT_RANGE) {
          if (!s.atStop) playEndStopSound("pot", p.object);
          s.atStop = true;
          v = THREE.MathUtils.clamp(v, -POT_RANGE, POT_RANGE);
        } else s.atStop = false;
        p.turn.snap(v);
        this.callbacks.played?.(p.slot, "pot", (v + POT_RANGE) / (2 * POT_RANGE));
      } else {
        p.turn.snap(v);
        const a = Math.floor(before / ENCODER_DETENT);
        const b = Math.floor(v / ENCODER_DETENT);
        if (a !== b) {
          playEncoderDetentSound({ name: "Enc" }, Math.sign(b - a), p.object);
          triggerHaptic(3);
          this.callbacks.played?.(p.slot, "encoder", Math.sign(b - a));
        }
      }
    }
    this.dirty = true;
  }

  playUp() {
    const s = this.press;
    this.press = null;
    this.rig.controls.enabled = true;
    const p = s.part;
    if (p.type === "key") {
      p.press.configure(MOTION.keyUp.duration, MOTION.keyUp.bounce).to(0);
      playSwitchSound({ name: `Key_${p.slot.row * 4 + p.slot.col + 1}`, switchVariant: "blue" }, "up", p.object);
      this.callbacks.played?.(p.slot, "key", 0);
    } else {
      playControlTouchSound(p.type, "up", p.object);
      // Encoders settle into the nearest detent.
      if (p.type === "encoder") p.turn.configure(MOTION.detent.duration, MOTION.detent.bounce).to(Math.round(p.turn.x / ENCODER_DETENT) * ENCODER_DETENT);
    }
    this.canvas.style.cursor = "";
    this.dirty = true;
  }

  pressKey(slot, down) {
    const p = this.partAt(slot.row, slot.col);
    if (!p || p.type !== "key") return false;
    p.press.configure(down ? MOTION.keyDown.duration : MOTION.keyUp.duration, down ? 0 : MOTION.keyUp.bounce).to(down ? 1 : 0);
    playSwitchSound({ name: `Key_${slot.row * 4 + slot.col + 1}`, switchVariant: "blue" }, down ? "down" : "up", p.object);
    if (down && this.caps && this.owl) playHoot(slot.row, slot.col, p.position.x);
    this.dirty = true;
    return true;
  }

  // ----------------------------------------------------------------- camera
  view(name) {
    this.cancel();
    this.rig.show(name, { instant: this.still });
    this.callbacks.viewChanged?.(name);
    this.dirty = true;
  }
  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.rig.resize(width, height);
    this.dirty = true;
  }
  projectSlot(row, col, type = "key") {
    this.scene.updateMatrixWorld();
    const p = this.root.localToWorld(this.socketFor(type, row, col)).project(this.camera);
    const b = this.canvas.getBoundingClientRect();
    return { x: b.left + ((p.x + 1) / 2) * b.width, y: b.top + ((1 - p.y) / 2) * b.height };
  }

  // Product shots of each component for the tray: studio-lit, at an angle
  // that shows each part's finishes, and framed tightly on the part itself.
  thumbnails(size = { w: 240, h: 180 }, caps = this.caps, owl = this.owl) {
    const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(2);
    r.setSize(size.w, size.h);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    // The board's environment map lives in the main WebGL context and can't
    // be shared with this one, so the shots get their own studio.
    const pmrem = new THREE.PMREMGenerator(r);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    const scene = new THREE.Scene();
    scene.environment = env.texture;
    scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight(0xfffdf8, 0x8a8478, 0.45));
    const key = new THREE.DirectionalLight(0xfffcf5, 1.5);
    key.position.set(-1, 2.2, 2);
    scene.add(key);
    const cam = new THREE.PerspectiveCamera(22, size.w / size.h, 0.001, 2);
    // [azimuth, elevation] per part, radians.
    const angles = { key: [-0.55, 0.62], encoder: [-0.5, 0.42], pot: [-0.45, 0.42], fader: [-0.42, 0.5] };
    const out = {};
    for (const type of ["key", "encoder", "pot", "fader"]) {
      const model = this.template(type, owl).clone(true);
      model.traverse((o) => o.userData.cap && (o.visible = caps));
      scene.add(model);
      const box = new THREE.Box3();
      model.traverseVisible((o) => o.isMesh && box.expandByObject(o));
      frame(cam, box, ...angles[type], 0.92);
      r.render(scene, cam);
      out[type] = r.domElement.toDataURL("image/png");
      scene.remove(model);
    }
    env.dispose();
    pmrem.dispose();
    r.dispose();
    return out;
  }
}

// Aim `cam` along the given angles and back it off until the box fills
// `fill` of the frame, then centre the box's silhouette in the frame.
function frame(cam, box, azimuth, elevation, fill) {
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const target = box.getCenter(new THREE.Vector3());
  const corners = [];
  for (let i = 0; i < 8; i++)
    corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
  const extent = () => {
    cam.position.copy(target).addScaledVector(dir, distance);
    cam.lookAt(target);
    cam.updateMatrixWorld();
    const lo = new THREE.Vector2(Infinity, Infinity);
    const hi = new THREE.Vector2(-Infinity, -Infinity);
    for (const c of corners) {
      const v = c.clone().project(cam);
      lo.min(v);
      hi.max(v);
    }
    return { lo, hi };
  };
  let distance = box.getSize(new THREE.Vector3()).length() * 2;
  for (let pass = 0; pass < 2; pass++) {
    let [near, far] = [distance * 0.05, distance * 20];
    for (let i = 0; i < 28; i++) {
      distance = (near + far) / 2;
      const { lo, hi } = extent();
      if (Math.max(-lo.x, hi.x, -lo.y, hi.y) > fill) near = distance;
      else far = distance;
    }
    distance = far;
    // Shift the aim so the silhouette, not the box centre, sits mid-frame.
    const { lo, hi } = extent();
    const shift = new THREE.Vector3((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, 0.5).unproject(cam);
    const centre = new THREE.Vector3(0, 0, 0.5).unproject(cam);
    target.add(shift.sub(centre));
  }
  extent();
}

function removeAt(doc, slot) {
  const next = { ...doc, rows: doc.rows.map((r) => [...r]) };
  if (isFaderRow(next.rows[slot.row])) next.rows[slot.row] = [null, null, null, null];
  else next.rows[slot.row][slot.col] = null;
  return next;
}

function faderLimits(part) {
  if (!part.faderLimits) {
    const box = new THREE.Box3();
    part.moving.children.forEach((c) => box.expandByObject(c));
    const knob = (box.min.x + box.max.x) / 2 - part.moving.position.x;
    const travel = 0.06;
    part.faderLimits = [(-travel / 2 - knob) / travel, (travel / 2 - knob) / travel];
  }
  return part.faderLimits;
}

// The base or the faceplate: seated at p = 1, out of the frame at p = 0.
// Coming off, it first parts along its exploded-view direction, then travels
// out of the frame; coming on, the reverse. Hidden only once out of frame.
// The base or the faceplate. `p` is where it is: 0 out of the frame, 0.5 in
// its exploded place, 1 seated.
class Layer {
  constructor(model, explode, side) {
    this.model = model;
    this.explode = explode;
    this.side = side; // +1 leaves up the screen, -1 down it
    this.away = new THREE.Vector3();
    this.p = 1;
    this.to = 1;
    this.legs = [];
    this.done = null;
  }
  get moving() {
    return this.legs.length > 0;
  }
  snap(p) {
    this.p = this.to = p;
    this.legs = [];
    this.done = null;
    this.apply();
  }
  // Head for p = `to` over `duration` (for the whole way), leaving or
  // arriving along `away`: a flight that slows to a stop in the exploded
  // place, and a seat along the exploded axis that eases in and out.
  go(to, duration, away, done = null) {
    // Aim afresh unless already on the way out of frame along the old aim.
    if (this.p <= 0 || this.p >= 0.5) this.away.copy(away).multiplyScalar(this.side);
    const fly = duration * FLY;
    const seat = duration - fly;
    const leg = (from, end, time, ease) => ({ from, to: end, time: time * Math.abs(end - from) * 2, ease, t: 0 });
    this.to = to;
    this.done = done;
    this.legs = [];
    if (to > this.p) {
      if (this.p < 0.5) this.legs.push(leg(this.p, 0.5, fly, flyIn));
      this.legs.push(leg(Math.max(this.p, 0.5), 1, seat, seatEase));
    } else if (to < this.p) {
      if (this.p > 0.5) this.legs.push(leg(this.p, 0.5, seat, seatEase));
      this.legs.push(leg(Math.min(this.p, 0.5), 0, fly, flyOut));
    }
    this.legs = this.legs.filter((l) => l.from !== l.to);
    if (!this.legs.length) this.finish();
  }
  finish() {
    const done = this.done;
    this.done = null;
    done?.();
  }
  step(dt) {
    const leg = this.legs[0];
    if (!leg) return false;
    leg.t = Math.min(1, leg.t + dt / Math.max(leg.time, 1e-3));
    this.p = leg.from + (leg.to - leg.from) * leg.ease(leg.t);
    if (leg.t >= 1) this.legs.shift();
    this.apply();
    if (!this.legs.length) this.finish();
    return true;
  }
  apply() {
    // Seated to exploded along the exploded axis; beyond that, out of frame.
    const p = this.p;
    if (p >= 0.5) this.model.position.copy(this.explode).multiplyScalar((1 - p) * 2);
    else this.model.position.copy(this.explode).addScaledVector(this.away, 1 - p * 2);
    this.model.visible = p > 0;
  }
}
