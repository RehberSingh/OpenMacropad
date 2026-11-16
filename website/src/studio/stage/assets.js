// Loads the extracted OpenMacropad assets and gives them the original viewer's
// material response.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

const BASE = `${import.meta.env.BASE_URL}studio/`;
export const IVORY = "Bambu Matte Ivory White (PLA)";
export const materialsOf = (o) => (Array.isArray(o.material) ? o.material : [o.material]);

// Material recipes from website/src/models/prepare.js in the source project.
function tune(material, mesh, anisotropy) {
  if ("envMapIntensity" in material) material.envMapIntensity = 0.7;
  switch (material.name.startsWith("Keycap Print") ? "Keycap Print" : material.name) {
    case IVORY:
      material.color.setRGB(0.84, 0.81, 0.75);
      material.envMapIntensity = 0.2;
      material.roughness = 0.95;
      material.metalness = 0;
      for (const map of [material.map, material.normalMap]) {
        if (!map) continue;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = anisotropy;
      }
      if (material.normalMap) material.normalScale.set(0.48, 0.48);
      break;
    case "Resin Printer Black":
      material.color.setRGB(0.024, 0.024, 0.027);
      material.roughness = 0.88;
      material.metalness = 0;
      material.envMapIntensity = 0.22;
      break;
    case "Switch Upper Housing Translucent":
      material.transparent = true;
      material.opacity = 0.36;
      material.depthWrite = false;
      // Coplanar with the lower housing; push it back so the opaque face wins.
      material.polygonOffset = true;
      material.polygonOffsetFactor = 1;
      material.polygonOffsetUnits = 1;
      material.roughness = 0.12;
      material.envMapIntensity = 1.4;
      mesh.castShadow = false;
      break;
    case "PCB Soldermask Green":
      // Deeper than the viewer's value: there the PCB is hidden by the case,
      // here it is the work surface.
      material.color.setRGB(0.014, 0.06, 0.036);
      material.roughness = 0.4;
      material.metalness = 0.04;
      material.envMapIntensity = 0.85;
      break;
    case "Gold ENIG":
      material.color.setRGB(0.94, 0.76, 0.26);
      material.roughness = 0.18;
      material.metalness = 1;
      material.envMapIntensity = 1.3;
      break;
    case "Keycap Print":
      // The ook keycap's printed bodies, in their designed colours.
      material.envMapIntensity = 0.25;
      break;
    case "MX Stem Blue":
      material.color.setRGB(0.01, 0.46, 0.92);
      material.roughness = 0.35;
      material.metalness = 0;
      material.envMapIntensity = 0.6;
      break;
  }
}

function prepare(root, anisotropy) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    // Printed tops (keycap, knobs, fader cap) can be taken off in the studio.
    if (o.name.startsWith("moving_cap")) o.userData.cap = true;
    for (const m of materialsOf(o)) tune(m, o, anisotropy);
  });
  root.traverse((o) => {
    if (o.isMesh && materialsOf(o).some((m) => m.name === IVORY)) addCreases(o);
  });
  return root;
}

// The original viewer draws faint creases along the matte case's edges.
export function addCreases(mesh) {
  const lines = new THREE.LineSegments(
    new THREE.EdgesGeometry(mesh.geometry, 26),
    new THREE.LineBasicMaterial({ color: 0x827b6e, transparent: true, opacity: 0.42, depthWrite: false }),
  );
  lines.raycast = () => {};
  lines.userData.crease = true;
  mesh.add(lines);
}

// Loaded once and shared: the studio and the viewer's custom modules both
// build from these templates.
let loading = null;
export function loadAssets(renderer) {
  loading ??= fetchAssets(renderer).catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

// Socket positions and the sixteen modules' layouts.
let catalogLoad = null;
export function loadCatalog() {
  catalogLoad ??= fetch(`${BASE}catalog.json`)
    .then((response) => {
      if (!response.ok) throw new Error("The component catalog could not be loaded.");
      return response.json();
    })
    .catch((error) => {
      catalogLoad = null;
      throw error;
    });
  return catalogLoad;
}

async function fetchAssets(renderer) {
  const catalog = await loadCatalog();
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const load = async (name) => prepare((await loader.loadAsync(`${BASE}${name}`)).scene, anisotropy);

  // Keys come with stock keycaps and with the ook (owl) keycap.
  const names = ["board", "case", "key", "key-owl", "encoder", "pot", "fader"];
  const scenes = await Promise.all(names.map((n) => load(`${n}.glb`)));
  const templates = Object.fromEntries(names.map((n, i) => [n, scenes[i]]));

  return { catalog, templates, modules: catalog.modules };
}
