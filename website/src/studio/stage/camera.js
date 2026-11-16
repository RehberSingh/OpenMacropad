// Perspective camera, orbit controls and spring-driven view changes.
//
// View changes animate the camera's spherical coordinates rather than its
// position, so it swings around the board instead of cutting through it, and
// any touch on the canvas hands control straight back to the user.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { MOTION, Spring } from "../spring.js";

// Hero, top and side directions from the OpenMacropad viewer.
const VIEWS = {
  hero: new THREE.Vector3(-0.32, 0.44, 1.0),
  top: new THREE.Vector3(0, 0.9, 0.44),
  side: new THREE.Vector3(1.0, 0.12, 0.16),
};
const BOARD_SIZE = 0.108;
const BOARD_WIDTH = 0.1;

export class CameraRig {
  constructor(canvas) {
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.003, 10);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: true,
      dampingFactor: 0.085,
      rotateSpeed: 0.7,
      zoomSpeed: 0.8,
      enablePan: false,
      minPolarAngle: 0.03,
      maxPolarAngle: Math.PI * 0.62,
    });
    this.view = "hero";
    this.fit = 0.3;
    this.spherical = new THREE.Spherical();
    this.anim = null;
    this.controls.addEventListener("start", () => (this.anim = null));
  }

  // Fit the case's height, and on narrow screens its width too.
  fitDistance(width, height) {
    const aspect = width / Math.max(1, height);
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const tall = (BOARD_SIZE * 0.5) / t;
    const wide = (BOARD_WIDTH * 0.5) / (t * aspect);
    return Math.max(tall * 1.72, wide * 1.32);
  }

  resize(width, height) {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    const fit = this.fitDistance(width, height);
    if (!this.started) {
      this.started = true;
      this.camera.position.copy(VIEWS.hero).normalize().multiplyScalar(fit);
    } else {
      // Keep the user's relative zoom when the window changes.
      this.camera.position.multiplyScalar(fit / this.fit);
    }
    this.fit = fit;
    this.controls.minDistance = fit * 0.35;
    this.controls.maxDistance = fit * 3.5;
    this.controls.update();
  }

  // Swing to a named view. `instant` for reduced motion.
  show(view, { instant = false } = {}) {
    this.view = view;
    const goal = new THREE.Spherical().setFromVector3(VIEWS[view].clone().normalize().multiplyScalar(this.fit));
    const now = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    // Take the short way around.
    let theta = goal.theta;
    while (theta - now.theta > Math.PI) theta -= Math.PI * 2;
    while (theta - now.theta < -Math.PI) theta += Math.PI * 2;
    if (instant) {
      this.camera.position.setFromSpherical(goal);
      this.controls.update();
      this.anim = null;
      return;
    }
    this.anim = new Spring([now.radius, now.phi, now.theta], { ...MOTION.camera, precision: 1e-5 }).to(
      goal.radius,
      goal.phi,
      theta,
    );
  }

  step(dt) {
    let busy = false;
    if (this.anim) {
      busy = this.anim.step(dt);
      const [r, phi, theta] = this.anim.value;
      this.camera.position.setFromSpherical(this.spherical.set(r, phi, theta)).add(this.controls.target);
      if (!busy) this.anim = null;
    }
    // OrbitControls reports whether damping is still moving the camera.
    return this.controls.update() || busy;
  }
}
