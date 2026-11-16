// Socket outlines printed on the PCB like silkscreen. They only appear while a
// part is being carried or armed, and every change eases with a spring.
import * as THREE from "three";
import { MOTION, Spring } from "../spring.js";

export const TONE = {
  hidden: { color: 0xffffff, alpha: 0, fill: 0 },
  idle: { color: 0xe7efe9, alpha: 0.32, fill: 0.03 },
  open: { color: 0xe7efe9, alpha: 0.55, fill: 0.07 },
  occupied: { color: 0xe7efe9, alpha: 0.22, fill: 0 },
  target: { color: 0x5eead4, alpha: 1, fill: 0.2 },
  swap: { color: 0xfde68a, alpha: 0.9, fill: 0.12 },
  refuse: { color: 0xfca5a5, alpha: 0.9, fill: 0.1 },
  focus: { color: 0x5eead4, alpha: 0.85, fill: 0.05 },
};

function outlineTexture(w, h, radius) {
  const s = 4; // supersample
  const canvas = document.createElement("canvas");
  canvas.width = w * s;
  canvas.height = h * s;
  const ctx = canvas.getContext("2d");
  ctx.scale(s, s);
  ctx.beginPath();
  ctx.roundRect(2, 2, w - 4, h - 4, radius);
  // Fill alpha is driven separately (red channel = outline, green = fill).
  ctx.fillStyle = "rgb(0,255,0)";
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "rgb(255,0,0)";
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 color;
uniform float alpha;
uniform float fill;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.r * alpha + t.g * (1.0 - t.r) * fill;
  if (a < 0.002) discard;
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
}`;

class Marker {
  constructor(texture, w, h) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture }, color: { value: new THREE.Color() }, alpha: { value: 0 }, fill: { value: 0 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.alpha = new Spring(0, { ...MOTION.marker, precision: 2e-3 });
    this.fill = new Spring(0, { ...MOTION.marker, precision: 2e-3 });
    this.scale = new Spring(1, { ...MOTION.marker, precision: 1e-3 });
    this.color = new THREE.Color(0xffffff);
    this.goal = new THREE.Color(0xffffff);
    this.delay = 0;
    this.tone = "hidden";
  }
  set(tone, { delay = 0, scale = 1 } = {}) {
    const t = TONE[tone];
    if (tone !== this.tone) {
      this.tone = tone;
      this.delay = delay;
      // A newly targeted socket "tightens" onto the part from slightly wider.
      if (tone === "target" || tone === "swap" || tone === "refuse") this.scale.snap(this.scale.x * 1.12);
    }
    this.goal.setHex(t.color);
    this.alphaGoal = t.alpha;
    this.fillGoal = t.fill;
    this.scale.to(scale);
  }
  step(dt) {
    if (this.delay > 0) {
      this.delay -= dt;
      return true;
    }
    this.alpha.to(this.alphaGoal ?? 0);
    this.fill.to(this.fillGoal ?? 0);
    let busy = this.alpha.step(dt) | this.fill.step(dt) | this.scale.step(dt);
    const k = 1 - Math.exp(-dt * 18);
    this.color.lerp(this.goal, k);
    const u = this.material.uniforms;
    u.color.value.copy(this.color);
    u.alpha.value = Math.max(0, this.alpha.x);
    u.fill.value = Math.max(0, this.fill.x);
    this.mesh.scale.setScalar(this.scale.x);
    this.mesh.visible = this.alpha.x > 0.004 || this.fill.x > 0.004;
    if (Math.abs(this.color.r - this.goal.r) + Math.abs(this.color.g - this.goal.g) > 0.01) busy = true;
    return Boolean(busy);
  }
}

export class Markers {
  constructor(parent, socketPosition) {
    this.group = new THREE.Group();
    parent.add(this.group);
    const small = outlineTexture(96, 96, 14);
    const wide = outlineTexture(420, 96, 14);
    this.key = [];
    this.fader = [];
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 4; col++) {
        const m = new Marker(small, 0.0182, 0.0182);
        m.slot = { row, col };
        this.key.push(m);
        this.group.add(m.mesh);
      }
    for (let row = 1; row < 4; row++) {
      const m = new Marker(wide, 0.0796, 0.0182);
      m.slot = { row, col: 0 };
      const p = socketPosition("fader", row, 0);
      m.mesh.position.set(p.x, 0.0003, p.z);
      this.fader.push(m);
      this.group.add(m.mesh);
    }
    // Expanding ring when a part seats.
    this.pulses = [];
    this.pulseTextures = { small, wide };
    this.socketPosition = socketPosition;
  }
  // Key-sized markers sit where the given type would mount.
  layout(type) {
    for (const m of this.key) {
      const p = this.socketPosition(type === "fader" ? "key" : type, m.slot.row, m.slot.col);
      m.mesh.position.set(p.x, 0.0003, p.z);
    }
  }
  all() {
    return [...this.key, ...this.fader];
  }
  pulse(type, at) {
    const wide = type === "fader";
    const m = new Marker(wide ? this.pulseTextures.wide : this.pulseTextures.small, wide ? 0.0796 : 0.0182, wide ? 0.0182 : 0.0182);
    m.mesh.position.set(at.x, 0.0004, at.z);
    m.alpha.configure(0.5, 0);
    m.scale.configure(0.55, 0);
    m.set("target");
    m.alpha.snap(0.7);
    m.scale.snap(1);
    m.alphaGoal = 0;
    m.fillGoal = 0;
    m.scale.to(wide ? 1.08 : 1.35);
    this.group.add(m.mesh);
    this.pulses.push(m);
  }
  step(dt) {
    let busy = false;
    for (const m of this.all()) busy = m.step(dt) || busy;
    this.pulses = this.pulses.filter((m) => {
      const alive = m.step(dt);
      if (!alive) {
        m.mesh.removeFromParent();
        m.material.dispose();
        m.mesh.geometry.dispose();
      }
      return alive;
    });
    return busy || this.pulses.length > 0;
  }
}
