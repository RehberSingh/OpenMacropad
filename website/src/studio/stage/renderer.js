// Renderer, studio lighting, floor shadow and the on-demand frame loop.
// Lighting, exposure and material response follow the OpenMacropad viewer.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export function createRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // The shadow pass is the most expensive part of a frame: redraw it only when
  // a caster moved (see ShadowTracker).
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.domElement.setAttribute("aria-hidden", "true");
  container.appendChild(renderer.domElement);
  return renderer;
}

export function createStudio(renderer) {
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;
  scene.environmentIntensity = 0.35;

  let envTarget;
  const buildEnvironment = () => {
    const generator = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const previous = envTarget;
    envTarget = generator.fromScene(room, 0.04);
    scene.environment = envTarget.texture;
    previous?.dispose();
    room.dispose();
    generator.dispose();
  };
  buildEnvironment();

  const hemi = new THREE.HemisphereLight(0xfffdf8, 0x706b60, 0.48);
  const key = new THREE.DirectionalLight(0xfffcf5, 2.35);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.00012;
  key.shadow.normalBias = 0.0002;
  key.shadow.radius = 3;
  const fill = new THREE.DirectionalLight(0xeef2f8, 0.55);
  const rim = new THREE.DirectionalLight(0xffffff, 0.65);
  scene.add(hemi, key, key.target, fill, rim);

  const maxDim = 0.12;
  const extent = maxDim * 1.35;
  key.position.set(-maxDim * 1.35, maxDim * 2.5, maxDim * 1.9);
  Object.assign(key.shadow.camera, {
    left: -extent, right: extent, top: extent, bottom: -extent, near: maxDim * 0.01, far: maxDim * 12,
  });
  key.shadow.camera.updateProjectionMatrix();
  fill.position.set(maxDim * 1.6, maxDim * 0.9, maxDim * 0.9);
  rim.position.set(maxDim * 0.3, maxDim * 2.0, -maxDim * 1.8);
  key.updateMatrixWorld();
  key.target.updateMatrixWorld();

  // Floor: a shadow catcher plus a soft contact gradient, drawn before models.
  const floorY = -0.072;
  const beneath = (material) =>
    Object.assign(material, {
      transparent: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.6),
    beneath(new THREE.ShadowMaterial({ color: 0x18181b, opacity: 0.1 })),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = floorY;
  ground.receiveShadow = true;
  ground.renderOrder = -1;
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    beneath(new THREE.MeshBasicMaterial({ map: radialTexture([[0, 0.24], [0.5, 0.1], [1, 0]]), opacity: 0.85 })),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = floorY + 0.0002;
  contact.scale.set(0.17, 0.17, 1);
  contact.renderOrder = -2;
  scene.add(ground, contact);

  function theme(dark) {
    hemi.color.setHex(dark ? 0xcbd5e1 : 0xfffdf8);
    hemi.groundColor.setHex(dark ? 0x0f172a : 0x706b60);
    hemi.intensity = dark ? 0.34 : 0.48;
    key.intensity = dark ? 2.15 : 2.35;
    fill.intensity = dark ? 0.38 : 0.55;
    rim.color.setHex(dark ? 0x93c5fd : 0xffffff);
    rim.intensity = dark ? 1.45 : 0.65;
    ground.material.opacity = dark ? 0.35 : 0.1;
    ground.material.color.setHex(dark ? 0 : 0x18181b);
    contact.material.opacity = dark ? 1 : 0.85;
  }

  return { scene, lights: { hemi, key, fill, rim }, ground, contact, theme, buildEnvironment };
}

// A radial alpha gradient texture: [[stop, alpha], ...].
export function radialTexture(stops, size = 256) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, alpha] of stops) g.addColorStop(at, `rgba(24,24,27,${alpha})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Re-render the shadow map only when a visible caster moved, appeared or
// disappeared. Comparing world matrices is far cheaper than a depth pass.
export class ShadowTracker {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.cache = new WeakMap();
    this.frame = 0;
    this.count = -1;
  }
  invalidate() {
    this.renderer.shadowMap.needsUpdate = true;
  }
  update() {
    this.frame++;
    let moved = false;
    let count = 0;
    this.scene.traverseVisible((o) => {
      if (!o.isMesh || !o.castShadow) return;
      count++;
      const e = o.matrixWorld.elements;
      const cached = this.cache.get(o);
      if (!cached) {
        this.cache.set(o, { m: Float64Array.from(e), frame: this.frame });
        moved = true;
        return;
      }
      if (cached.frame !== this.frame - 1) moved = true;
      cached.frame = this.frame;
      for (let i = 0; i < 16; i++) {
        if (Math.abs(cached.m[i] - e[i]) > (i >= 12 ? 0.00005 : 0.0005)) {
          moved = true;
          cached.m.set(e);
          break;
        }
      }
    });
    if (count !== this.count) {
      this.count = count;
      moved = true;
    }
    if (moved) this.invalidate();
  }
}
