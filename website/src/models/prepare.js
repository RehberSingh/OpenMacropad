// Turns a loaded GLB into a module record: materials, footprint, explode groups.
import * as THREE from 'three';
import { renderer } from '../core/scene.js';
import { DEG2RAD } from '../core/util.js';
import { installDissolve } from '../hub/snap.js';
import { buildInteractiveParts, meshMeta } from './interactive-parts.js';

function centerModel(root) {
  // Hover in the middle, tilted up ~26 degrees toward the viewer like a phone/hardware ad
  root.position.set(0, 0, 0);
  root.rotation.set(26 * DEG2RAD, 0, 0);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());

  root.position.sub(center);
  root.updateMatrixWorld(true);

  return new THREE.Box3().setFromObject(root);
}

function measureFlatFootprint(root, explodeGroups) {
  // Lay the model flat (untilted) to find where its case sits on a tabletop
  const tiltedPosition = root.position.clone();
  const tiltedRotation = root.rotation.clone();
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const full = new THREE.Box3().setFromObject(root);
  const footprint = new THREE.Box3();
  [explodeGroups?.baseCase, explodeGroups?.faceplate].forEach((group) => {
    if (group) footprint.union(new THREE.Box3().setFromObject(group, true));
  });
  const box = footprint.isEmpty() ? full : footprint;

  root.position.copy(tiltedPosition);
  root.rotation.copy(tiltedRotation);
  root.updateMatrixWorld(true);

  const center = box.getCenter(new THREE.Vector3());
  return {
    // Root offset that centres the case on its holder with the bottom at y = 0
    rootPosition: new THREE.Vector3(-center.x, -box.min.y, -center.z),
    size: box.getSize(new THREE.Vector3()),
    height: full.max.y - box.min.y,
  };
}

export function prepareModelRecord(modelId, index, holder, root, data) {
  const box = centerModel(root);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);
  const caseMeshes = [];
  let faceplateMaterial = null;

  root.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    const objectMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    objectMaterials.forEach((material) => {
      if (!material) return;
      if ('envMapIntensity' in material) material.envMapIntensity = 0.7;

      if (material.name === 'Bambu Matte Ivory White (PLA)') {
        material.color.setRGB(0.84, 0.81, 0.75);
        material.envMapIntensity = 0.2;
        material.roughness = 0.95;
        material.metalness = 0.0;
        if (material.map) {
          material.map.wrapS = THREE.RepeatWrapping;
          material.map.wrapT = THREE.RepeatWrapping;
          material.map.anisotropy = maxAniso;
          material.map.needsUpdate = true;
        }
        if (material.normalMap) {
          material.normalMap.wrapS = THREE.RepeatWrapping;
          material.normalMap.wrapT = THREE.RepeatWrapping;
          material.normalMap.anisotropy = maxAniso;
          material.normalScale.set(0.48, 0.48);
          material.normalMap.needsUpdate = true;
        }
        if (!faceplateMaterial) faceplateMaterial = material;
        if (object.geometry) caseMeshes.push(object);
      } else if (material.name === 'Resin Printer Black') {
        material.color.setRGB(0.024, 0.024, 0.027);
        material.roughness = 0.88;
        material.metalness = 0.0;
        material.envMapIntensity = 0.22;
      } else if (material.name === 'Switch Upper Housing Translucent') {
        material.transparent = true;
        material.opacity = 0.36;
        material.depthWrite = false;
        // Where the clear upper housing sits on the black lower housing the faces
        // are coplanar; nudge it back so the opaque face wins every frame
        material.polygonOffset = true;
        material.polygonOffsetFactor = 1;
        material.polygonOffsetUnits = 1;
        material.roughness = 0.12;
        material.envMapIntensity = 1.4;
        object.castShadow = false;
      } else if (material.name === 'PCB Soldermask Green') {
        material.color.setRGB(0.06, 0.24, 0.13);
        material.roughness = 0.42;
        material.metalness = 0.04;
        material.envMapIntensity = 0.55;
      } else if (material.name === 'Gold ENIG') {
        material.color.setRGB(0.94, 0.76, 0.26);
        material.roughness = 0.18;
        material.metalness = 1.0;
        material.envMapIntensity = 1.3;
      } else if (material.name === 'MX Stem Blue') {
        material.color.setRGB(0.01, 0.46, 0.92);
        material.roughness = 0.35;
        material.metalness = 0.0;
        material.envMapIntensity = 0.6;
      } else if (material.name === 'MX Stem Purple') {
        material.color.setRGB(0.48, 0.12, 0.78);
        material.roughness = 0.35;
        material.metalness = 0.0;
        material.envMapIntensity = 0.6;
      } else if (material.name === 'MX Stem Red') {
        material.color.setRGB(0.85, 0.14, 0.14);
        material.roughness = 0.35;
        material.metalness = 0.0;
        material.envMapIntensity = 0.6;
      }

      material.needsUpdate = true;
    });
  });

  // Add subtle architectural seam/crease definition to the matte case
  if (caseMeshes.length) {
    caseMeshes.forEach((mesh) => {
      const edgeMat = new THREE.LineBasicMaterial({
        color: 0x827b6e,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      const edgesGeo = new THREE.EdgesGeometry(mesh.geometry, 26);
      const lines = new THREE.LineSegments(edgesGeo, edgeMat);
      lines.raycast = () => {};
      mesh.add(lines);
      mesh.__edgeMaterial = edgeMat;
    });
  }

  const interactive = buildInteractiveParts(root, data, faceplateMaterial);

  let explodeGroups = null;
  let recordLayerEntries = null;
  const stemEntries = [];
  if (data.explodeLayers) {
    explodeGroups = {
      controls: new THREE.Group(),
      faceplate: new THREE.Group(),
      switches: new THREE.Group(),
      pcb: new THREE.Group(),
      baseCase: new THREE.Group(),
    };
    explodeGroups.controls.name = 'ExplodeGroup_Controls';
    explodeGroups.faceplate.name = 'ExplodeGroup_Faceplate';
    explodeGroups.switches.name = 'ExplodeGroup_Switches';
    explodeGroups.pcb.name = 'ExplodeGroup_PCB';
    explodeGroups.baseCase.name = 'ExplodeGroup_BaseCase';

    const interactiveNodeSet = new Set(interactive.interactiveNodes.values());
    const directChildren = [...root.children];
    directChildren.forEach((child) => {
      if (interactiveNodeSet.has(child) || /^(Key|Enc|Pot|Fader)_/.test(child.name)) {
        explodeGroups.controls.add(child);
        const scale = child.scale.clone();
        child.traverse((sub) => {
          if (!sub.isMesh) return;
          const mats = Array.isArray(sub.material) ? sub.material : [sub.material];
          if (
            mats.some(
              (m) =>
                m &&
                m.name &&
                (m.name.startsWith('MX Stem') ||
                  (child.name.startsWith('Fader_') &&
                    // The Layout Studio's fader lever is nickel plated (compose.js)
                    (m.name === 'Polished Silver' || m.name === 'Steel Satin' || m.name === 'Nickel Plated Steel'))),
            )
          ) {
            stemEntries.push({
              mesh: sub,
              basePos: sub.position.clone(),
              scale,
            });
          }
        });
      } else if (child.name.startsWith('Layer_Faceplate')) {
        explodeGroups.faceplate.add(child);
      } else if (child.name.startsWith('Layer_BaseCase')) {
        explodeGroups.baseCase.add(child);
      } else if (child.name.startsWith('Layer_PCB')) {
        explodeGroups.pcb.add(child);
      } else if (child.name.startsWith('Layer_Switches')) {
        explodeGroups.switches.add(child);
      }
    });

    root.add(
      explodeGroups.controls,
      explodeGroups.faceplate,
      explodeGroups.switches,
      explodeGroups.pcb,
      explodeGroups.baseCase,
    );

    const layerEntries = {
      controls: [],
      faceplate: [],
      switches: [],
      pcb: [],
      baseCase: [],
    };
    Object.entries(explodeGroups).forEach(([key, group]) => {
      group.traverse((obj) => {
        if (!obj.isMesh || obj.name.endsWith('_indicator')) return;
        const wasArray = Array.isArray(obj.material);
        const mats = (wasArray ? obj.material : [obj.material]).filter(Boolean);
        const clonedMats = mats.map((mat) => {
          if (meshMeta.has(obj)) return mat;
          return mat.clone();
        });
        if (!meshMeta.has(obj)) {
          obj.material = wasArray ? clonedMats : clonedMats[0];
        }
        const baseEmissive = clonedMats.map((m) => ({
          color: m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0),
          intensity: m.emissiveIntensity ?? 1,
        }));
        layerEntries[key].push({
          mesh: obj,
          materials: clonedMats,
          baseEmissive,
        });
      });
    });
    recordLayerEntries = layerEntries;
  }

  console.info(
    `[Macropad] Preloaded ${data.model}: ${interactive.interactiveMeshes.length} interactive mesh(es), ` +
      `bounds ${(size.x * 1000).toFixed(1)} × ${(size.y * 1000).toFixed(1)} × ` +
      `${(size.z * 1000).toFixed(1)} mm`,
  );

  return {
    id: modelId,
    index,
    holder,
    root,
    baseRootPosition: root.position.clone(),
    baseRootY: root.position.y,
    baseRootRotX: root.rotation.x,
    baseRootRotZ: root.rotation.z,
    data,
    size,
    maxDim,
    interactiveMeshes: interactive.interactiveMeshes,
    interactiveNodes: interactive.interactiveNodes,
    keycapMaterials: interactive.keycapMaterials || [],
    knobMaterials: interactive.knobMaterials || [],
    faderMaterials: interactive.faderMaterials || [],
    explodeGroups,
    flat: measureFlatFootprint(root, explodeGroups),
    layerEntries: recordLayerEntries,
    stemEntries,
    indicatorMaterials: interactive.indicatorMaterials || [],
    isExploded: false,
    explodeProgress: 0,
    dissolve: installDissolve(root),
  };
}
