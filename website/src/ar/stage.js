// The AR scene: a table on the real surface (or a virtual one over the camera
// feed), copies of the modules standing on it, the footprint of the one being
// carried and the seams of joined modules. Draws with the viewer's renderer.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { extents } from './board.js';

// A carried module floats this high, and a picked one sits up a little
const CARRY_LIFT_M = 0.014;
const SELECT_LIFT_M = 0.003;
// Frames in a row a surface has to be found before the table settles on it
const SURFACE_FRAMES = 12;
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(0xffffff);
// Parts sealed inside an assembled case: a phone never needs to draw them
const HIDDEN_MATERIALS = new Set(['PCB Soldermask Green', 'Gold ENIG', 'Switch Lower Housing Black', 'MX Stem Blue', 'MX Stem Purple', 'MX Stem Red']);

const COLORS = { snapped: 0x2dd4bf, free: 0xffffff, invalid: 0xf87171, selected: 0x2dd4bf, remove: 0xf87171 };

function radialTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.42)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.16)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// A rounded outline the size of a case, flat on the table
function outlineGeometry(w, d, line = 0.0022, radius = 0.008) {
  const rounded = (shape, hw, hd, r) => {
    shape.moveTo(-hw + r, -hd);
    shape.lineTo(hw - r, -hd);
    shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
    shape.lineTo(hw, hd - r);
    shape.quadraticCurveTo(hw, hd, hw - r, hd);
    shape.lineTo(-hw + r, hd);
    shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
    shape.lineTo(-hw, -hd + r);
    shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
    return shape;
  };
  const pad = 0.003;
  const outer = rounded(new THREE.Shape(), w / 2 + pad, d / 2 + pad, radius + pad);
  outer.holes.push(rounded(new THREE.Path(), w / 2 + pad - line, d / 2 + pad - line, radius + pad - line));
  const geometry = new THREE.ShapeGeometry(outer, 6);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

// A module's copy, flat on its base as on a desk and never exploded, without
// the parts the closed case hides. It neither casts nor catches shadows: a
// rounded box in its place casts them (see shadowProxy), which keeps the shadow
// pass to a few hundred triangles however many modules stand on the table.
export function copyModel(record) {
  const groups = Object.values(record.explodeGroups || {});
  const groupPositions = groups.map((group) => group.position.clone());
  const stems = (record.stemEntries || []).map(({ mesh, basePos }) => [mesh, mesh.position.clone(), basePos]);
  groups.forEach((group) => group.position.set(0, 0, 0));
  stems.forEach(([mesh, , base]) => mesh.position.copy(base));
  const copy = record.root.clone(true);
  groups.forEach((group, i) => group.position.copy(groupPositions[i]));
  stems.forEach(([mesh, position]) => mesh.position.copy(position));
  copy.position.copy(record.flat.rootPosition);
  copy.rotation.set(0, 0, 0);
  const hidden = [];
  copy.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.every((material) => HIDDEN_MATERIALS.has(material?.name))) hidden.push(object);
    object.castShadow = false;
    object.receiveShadow = false;
  });
  hidden.forEach((object) => object.removeFromParent());
  return copy;
}

const proxyMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

// Casts a module's shadow on the table without drawing anything itself
function shadowProxy(record) {
  const { size, height } = record.flat;
  const tall = Math.max(size.y, height * 0.8);
  const box = new THREE.Mesh(new RoundedBoxGeometry(size.x * 0.97, tall, size.z * 0.97, 2, 0.006), proxyMaterial);
  box.position.y = tall / 2;
  box.castShadow = true;
  return box;
}

const damp = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const dampAngle = (current, target, rate, dt) => {
  const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + delta * (1 - Math.exp(-rate * dt));
};

export class ArStage {
  constructor(renderer, environment) {
    this.renderer = renderer;
    this.mode = 'camera';
    this.instances = new Map();
    this.seams = new Map();
    this.carried = null;
    this.selected = null;
    this.reduceMotion = false;
    this.onSurface = null;
    this.onSeat = null;

    const scene = (this.scene = new THREE.Scene());
    scene.environment = environment;
    scene.environmentIntensity = 0.45;

    // Camera feed mode looks at a virtual table; XR brings its own camera
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / Math.max(window.innerHeight, 1), 0.005, 30);
    this.orbit = { yaw: 0, pitch: 0.92, distance: 0.55, target: new THREE.Vector3() };
    this.orbitGoal = null;
    this.shadowCount = -1;

    const table = (this.table = new THREE.Group());
    table.name = 'ar_table';
    scene.add(table);

    scene.add(new THREE.HemisphereLight(0xfffdf8, 0x6b6558, 0.9));
    const key = (this.key = new THREE.DirectionalLight(0xfffcf5, 2.2));
    key.position.set(-0.35, 0.8, 0.45);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0002;
    key.shadow.normalBias = 0.0004;
    key.shadow.radius = 4;
    table.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xeef2f8, 0.5);
    fill.position.set(0.4, 0.3, 0.3);
    table.add(fill);
    this.fitShadow(null);

    // The real surface catches the modules' shadows
    const catcher = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 4),
      new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.32, depthWrite: false }),
    );
    catcher.rotation.x = -Math.PI / 2;
    catcher.receiveShadow = true;
    catcher.renderOrder = -2;
    table.add(catcher);

    this.contactTexture = radialTexture();
    this.contactMaterial = new THREE.MeshBasicMaterial({ map: this.contactTexture, transparent: true, depthWrite: false });
    this.contactGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

    // Where to drop modules while the table is empty or something is carried
    const pad = (this.pad = new THREE.Group());
    const padRing = new THREE.Mesh(
      new THREE.RingGeometry(0.15, 0.1535, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    const padFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.15, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false }),
    );
    pad.add(padFill, padRing);
    pad.position.y = 0.0004;
    pad.renderOrder = -1;
    table.add(pad);

    // XR: the found surface, before the table settles on it
    const reticle = (this.reticle = new THREE.Group());
    reticle.add(
      new THREE.Mesh(
        new THREE.RingGeometry(0.045, 0.052, 64).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }),
      ),
      new THREE.Mesh(
        new THREE.CircleGeometry(0.006, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }),
      ),
    );
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);

    this.footprint = new THREE.Mesh(
      outlineGeometry(0.09, 0.1),
      new THREE.MeshBasicMaterial({ color: COLORS.free, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.footprint.position.y = 0.0006;
    this.footprint.visible = false;
    this.footprint.renderOrder = -1;
    table.add(this.footprint);
    this.footprintSize = '';

    this.seamGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.seamMaterial = new THREE.MeshBasicMaterial({ color: COLORS.snapped, transparent: true, opacity: 0.9, toneMapped: false });

    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this.time = 0;
    this.xr = { refSpace: null, hitSource: null, hits: 0, locked: false, view: null };
  }

  // ------------------------------------------------------------------ modes
  setMode(mode) {
    this.mode = mode;
    this.table.visible = mode === 'camera';
    this.reticle.visible = false;
    Object.assign(this.xr, { hits: 0, locked: false, view: null });
    if (mode === 'camera') this.table.position.set(0, 0, 0);
  }

  async startXR(session) {
    const renderer = this.renderer;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    // At most twice CSS resolution, as the viewer draws: phones are often 3× or more
    renderer.xr.setFramebufferScaleFactor(Math.min(1, 2 / (window.devicePixelRatio || 1)));
    await renderer.xr.setSession(session);
    this.xr.refSpace = renderer.xr.getReferenceSpace();
    const viewer = await session.requestReferenceSpace('viewer');
    this.xr.hitSource = await session.requestHitTestSource({ space: viewer });
    this.setMode('xr');
  }

  stopXR() {
    this.xr.hitSource?.cancel?.();
    this.xr.hitSource = null;
    this.xr.refSpace = null;
    this.renderer.xr.enabled = false;
  }

  // Look for a new surface; the table and its modules move onto it when found
  rescan() {
    if (this.mode !== 'xr') return;
    this.xr.locked = false;
    this.xr.hits = 0;
    this.onSurface?.('searching');
  }

  get surfaceLocked() {
    return this.mode === 'camera' || this.xr.locked;
  }

  // Settle the table where the reticle is, its front toward the viewer
  lockSurface() {
    if (this.mode !== 'xr' || !this.reticle.visible) return false;
    const at = new THREE.Vector3().setFromMatrixPosition(this.reticle.matrix);
    const eye = this.xr.view ? new THREE.Vector3().setFromMatrixPosition(this.xr.view.world) : at.clone().add(new THREE.Vector3(0, 0, 1));
    this.table.position.copy(at);
    this.table.rotation.set(0, Math.atan2(eye.x - at.x, eye.z - at.z), 0);
    this.table.visible = true;
    this.reticle.visible = false;
    this.xr.locked = true;
    this.onSurface?.('locked');
    return true;
  }

  // -------------------------------------------------------------- pointers
  // A ray through a point on screen, in world space
  ray(clientX, clientY) {
    const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    if (this.mode === 'xr') {
      const view = this.xr.view;
      if (!view) return null;
      const near = new THREE.Vector3(ndc.x, ndc.y, -1).applyMatrix4(view.inverseProjection).applyMatrix4(view.world);
      const far = new THREE.Vector3(ndc.x, ndc.y, 1).applyMatrix4(view.inverseProjection).applyMatrix4(view.world);
      this.raycaster.set(near, far.sub(near).normalize());
    } else {
      this.raycaster.setFromCamera(ndc, this.camera);
    }
    return this.raycaster.ray;
  }

  // Where a point on screen meets the table, in the table's own coordinates
  tablePoint(clientX, clientY) {
    if (!this.surfaceLocked) return null;
    const ray = this.ray(clientX, clientY);
    if (!ray) return null;
    this.table.updateMatrixWorld();
    const normal = UP.clone().applyQuaternion(this.table.getWorldQuaternion(new THREE.Quaternion()));
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, this.table.getWorldPosition(new THREE.Vector3()));
    const hit = ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    // Far-off points near the horizon are no use for placing
    if (hit.distanceTo(ray.origin) > 6) return null;
    const local = this.table.worldToLocal(hit);
    return { x: local.x, z: local.z };
  }

  // The module under a point on screen
  pick(clientX, clientY) {
    if (!this.surfaceLocked || !this.ray(clientX, clientY)) return null;
    const holders = [...this.instances.values()].filter((i) => !i.leaving).map((i) => i.holder);
    const hit = this.raycaster.intersectObjects(holders, true)[0];
    let object = hit?.object;
    while (object && !object.userData.arKey) object = object.parent;
    return object?.userData.arKey ?? null;
  }

  // ------------------------------------------------------------- instances
  add(piece, record, { carried = false, from = null } = {}) {
    const holder = new THREE.Group();
    holder.userData.arKey = piece.key;
    const proxy = shadowProxy(record);
    holder.add(copyModel(record), proxy);
    const contact = new THREE.Mesh(this.contactGeometry, this.contactMaterial);
    contact.position.y = 0.0003;
    contact.renderOrder = -1;
    this.table.add(contact);
    const start = from ?? piece;
    const instance = {
      key: piece.key,
      holder,
      contact,
      proxy,
      piece: { ...piece },
      height: record.flat.size.y,
      x: start.x,
      z: start.z,
      y: carried ? CARRY_LIFT_M : 0.05,
      rotY: -piece.rot * (Math.PI / 2),
      scale: carried ? 1 : 0.6,
      leaving: false,
      airborne: !carried,
    };
    holder.position.set(instance.x, instance.y, instance.z);
    holder.rotation.y = instance.rotY;
    holder.scale.setScalar(instance.scale);
    this.table.add(holder);
    this.instances.set(piece.key, instance);
    this.syncContact(instance);
    if (carried) this.carry(piece.key);
    return instance;
  }

  remove(key) {
    const instance = this.instances.get(key);
    if (!instance) return;
    instance.leaving = true;
    if (this.carried === key) this.carry(null);
    if (this.selected === key) this.select(null);
  }

  clearAll() {
    [...this.instances.keys()].forEach((key) => this.remove(key));
  }

  // Where a module rests (or is held), turned by quarter turns
  place(piece) {
    const instance = this.instances.get(piece.key);
    if (!instance) return;
    if (this.carried !== piece.key && instance.piece.x === piece.x && instance.piece.z === piece.z && instance.piece.rot === piece.rot) return;
    instance.piece = { ...piece };
    if (this.carried !== piece.key) instance.airborne = true;
    this.syncContact(instance);
  }

  // Let go of the carried module: it settles where it lands
  drop(piece) {
    const instance = this.instances.get(piece.key);
    if (this.carried === piece.key) this.carry(null);
    if (!instance) return;
    instance.piece = { ...piece };
    instance.airborne = true;
    this.syncContact(instance);
  }

  syncContact(instance) {
    const e = extents(instance.piece);
    instance.contact.scale.set(e.hw * 2 * 1.35, 1, e.hd * 2 * 1.35);
  }

  carry(key) {
    this.carried = key;
    const instance = key && this.instances.get(key);
    this.footprint.visible = Boolean(instance);
    if (instance) this.showFootprint(instance.piece, 'free');
  }

  // The outline under a carried module: teal where it joins another, red where it can't go
  showFootprint(piece, tone) {
    const e = extents(piece);
    const size = `${e.hw.toFixed(4)}:${e.hd.toFixed(4)}`;
    if (size !== this.footprintSize) {
      this.footprint.geometry.dispose();
      this.footprint.geometry = outlineGeometry(e.hw * 2, e.hd * 2);
      this.footprintSize = size;
    }
    this.footprint.position.x = piece.x;
    this.footprint.position.z = piece.z;
    this.footprint.material.color.setHex(COLORS[tone] ?? COLORS.free);
    this.footprint.visible = true;
  }

  hideFootprint() {
    this.footprint.visible = false;
  }

  select(key) {
    this.selected = key;
    const instance = key && this.instances.get(key);
    if (instance && !this.carried) this.showFootprint(instance.piece, 'selected');
    else if (!this.carried) this.hideFootprint();
  }

  // Glowing seams between joined modules, a flash on the new ones
  setJoins(links) {
    const seen = new Set();
    for (const link of links) {
      const id = `${link.a}|${link.b}|${link.along}`;
      seen.add(id);
      const a = this.instances.get(link.a);
      const b = this.instances.get(link.b);
      const top = Math.min(a?.height ?? 0.02, b?.height ?? 0.02) + 0.0007;
      let seam = this.seams.get(id);
      if (!seam) {
        const mesh = new THREE.Mesh(this.seamGeometry, this.seamMaterial.clone());
        mesh.renderOrder = 2;
        this.table.add(mesh);
        seam = { mesh, born: this.time };
        this.seams.set(id, seam);
      }
      const length = link.length * 0.62;
      seam.mesh.position.set(link.x, top, link.z);
      seam.mesh.scale.set(link.along === 'x' ? length : 0.0014, 0.0008, link.along === 'z' ? length : 0.0014);
    }
    for (const [id, seam] of this.seams) {
      if (seen.has(id)) continue;
      this.table.remove(seam.mesh);
      seam.mesh.material.dispose();
      this.seams.delete(id);
    }
  }

  // Frames the camera-feed view on the assembly, gliding there unless `instant`
  frame(box, { instant = false } = {}) {
    if (!box) return;
    const goal = {
      target: new THREE.Vector3(box.cx, 0, box.cz),
      distance: THREE.MathUtils.clamp(Math.max(box.w, box.d * 1.4) * 2.4, 0.32, 2.4),
    };
    if (instant) {
      this.orbit.target.copy(goal.target);
      this.orbit.distance = goal.distance;
      this.orbitGoal = null;
    } else {
      this.orbitGoal = goal;
    }
  }

  // Whether the whole assembly is on screen, clear of the carousel and top bar
  inView(box) {
    if (!box || this.mode !== 'camera') return true;
    this.updateOrbit();
    this.camera.updateMatrixWorld();
    const corner = new THREE.Vector3();
    for (const [x, z] of [[box.minX, box.minZ], [box.maxX, box.minZ], [box.minX, box.maxZ], [box.maxX, box.maxZ]]) {
      corner.set(x, 0.02, z).project(this.camera);
      if (Math.abs(corner.x) > 0.92 || corner.y < -0.42 || corner.y > 0.8) return false;
    }
    return true;
  }

  fitShadow(box) {
    const span = box ? Math.max(box.w, box.d) * 0.75 + 0.08 : 0.25;
    const cx = box?.cx ?? 0;
    const cz = box?.cz ?? 0;
    const cam = this.key.shadow.camera;
    Object.assign(cam, { left: -span, right: span, top: span, bottom: -span, near: 0.05, far: 3 });
    cam.updateProjectionMatrix();
    this.key.target.position.set(cx, 0, cz);
    this.key.position.set(cx - 0.35, 0.8, cz + 0.45);
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ------------------------------------------------------------------ frame
  update(xrFrame) {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.time += dt;
    if (this.mode === 'xr' && xrFrame) this.trackXR(xrFrame);
    if (this.mode === 'camera') this.updateOrbit(dt);

    // The shadow pass only runs again when a module moved, turned or came and went
    let moved = this.instances.size !== this.shadowCount;
    this.shadowCount = this.instances.size;
    const fast = this.reduceMotion ? 60 : 45;
    const settle = this.reduceMotion ? 60 : 16;
    for (const [key, instance] of this.instances) {
      const { holder, piece } = instance;
      const carried = this.carried === key;
      const lift = carried ? CARRY_LIFT_M : this.selected === key ? SELECT_LIFT_M : 0;
      const targetScale = instance.leaving ? 0 : 1;
      instance.x = damp(instance.x, piece.x, carried ? fast : settle, dt);
      instance.z = damp(instance.z, piece.z, carried ? fast : settle, dt);
      instance.rotY = dampAngle(instance.rotY, -piece.rot * (Math.PI / 2), settle, dt);
      instance.scale = damp(instance.scale, targetScale, instance.leaving ? 14 : 12, dt);
      instance.y = damp(instance.y, instance.leaving ? 0.02 : lift, carried ? fast : 14, dt);
      // Seated: the case reaching the table after a drop
      if (instance.airborne && !carried && !instance.leaving && Math.hypot(instance.x - piece.x, instance.z - piece.z) < 0.002 && instance.y < lift + 0.0015) {
        instance.airborne = false;
        this.onSeat?.(key);
      }
      const p = holder.position;
      if (Math.abs(p.x - instance.x) + Math.abs(p.y - instance.y) + Math.abs(p.z - instance.z) > 1e-5
        || Math.abs(holder.rotation.y - instance.rotY) > 1e-4 || Math.abs(holder.scale.x - instance.scale) > 1e-4) moved = true;
      holder.position.set(instance.x, instance.y, instance.z);
      holder.rotation.y = instance.rotY;
      holder.scale.setScalar(Math.max(instance.scale, 0.0001));
      instance.contact.position.set(instance.x, 0.0003, instance.z);
      instance.contact.rotation.y = instance.rotY;
      instance.contact.visible = instance.scale > 0.2;
      if (instance.leaving && instance.scale < 0.02) {
        this.table.remove(holder, instance.contact);
        instance.proxy.geometry.dispose();
        this.instances.delete(key);
      }
    }

    if (this.selected && !this.carried) {
      const instance = this.instances.get(this.selected);
      if (instance) this.showFootprint({ ...instance.piece, x: instance.x, z: instance.z }, 'selected');
    }
    for (const seam of this.seams.values()) {
      const age = this.time - seam.born;
      const flash = this.reduceMotion ? 0 : Math.max(0, 1 - age / 0.9);
      seam.mesh.material.opacity = 0.75 + flash * 0.25;
      seam.mesh.material.color.setHex(COLORS.snapped).lerp(WHITE, flash * 0.8);
    }
    if (moved) this.renderer.shadowMap.needsUpdate = true;
    this.pad.visible = this.surfaceLocked && (this.instances.size === 0 || Boolean(this.carried));
    this.renderer.render(this.scene, this.camera);
  }

  updateOrbit(dt = 0) {
    const goal = this.orbitGoal;
    if (goal && dt) {
      const rate = this.reduceMotion ? 60 : 5;
      this.orbit.target.lerp(goal.target, 1 - Math.exp(-rate * dt));
      this.orbit.distance = damp(this.orbit.distance, goal.distance, rate, dt);
      if (this.orbit.target.distanceTo(goal.target) < 0.0005 && Math.abs(this.orbit.distance - goal.distance) < 0.001) this.orbitGoal = null;
    }
    const { yaw, pitch, distance, target } = this.orbit;
    this.camera.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * distance,
      target.y + Math.sin(pitch) * distance,
      target.z + Math.cos(yaw) * Math.cos(pitch) * distance,
    );
    this.camera.lookAt(target);
  }

  resize(width, height) {
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
  }

  trackXR(frame) {
    const refSpace = this.xr.refSpace;
    const pose = refSpace && frame.getViewerPose(refSpace);
    const view = pose?.views[0];
    if (view) {
      this.xr.view ??= { world: new THREE.Matrix4(), inverseProjection: new THREE.Matrix4() };
      this.xr.view.world.fromArray(view.transform.matrix);
      this.xr.view.inverseProjection.fromArray(view.projectionMatrix).invert();
    }
    if (this.xr.locked || !this.xr.hitSource) return;
    const hit = frame.getHitTestResults(this.xr.hitSource)[0];
    const hitPose = hit?.getPose(refSpace);
    // Only level surfaces: tables and floors, not walls
    const o = hitPose?.transform.orientation;
    // The surface normal's height: the y of the pose's up axis
    const level = o && 1 - 2 * (o.x * o.x + o.z * o.z) > 0.85;
    if (!level) {
      if (this.reticle.visible) this.onSurface?.('searching');
      this.reticle.visible = false;
      this.xr.hits = 0;
      return;
    }
    const p = hitPose.transform.position;
    this.reticle.matrix.makeTranslation(p.x, p.y, p.z);
    if (!this.reticle.visible) this.onSurface?.('found');
    this.reticle.visible = true;
    if (++this.xr.hits >= SURFACE_FRAMES) this.lockSurface();
  }

  dispose() {
    this.clearAll();
    for (const instance of this.instances.values()) this.table.remove(instance.holder, instance.contact);
    this.instances.clear();
    this.setJoins([]);
  }
}
