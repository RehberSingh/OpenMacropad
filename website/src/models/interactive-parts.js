// Finds keys, encoders, pots and faders in a loaded model and prepares them.
import * as THREE from 'three';

export const meshMeta = new WeakMap();
export const partStates = new WeakMap();

export function buildInteractiveParts(root, data, faceplateMaterial = null) {
  const modelInteractiveMeshes = [];
  const modelInteractiveNodes = new Map();
  const keycapMaterials = [];
  const knobMaterials = [];
  const faderMaterials = [];

  const definitions = new Map(
    (data.interactive || []).map((part) => {
      const cloned = { ...part };
      if ((data.id === 'macropad-2' || data.model?.includes('2')) && cloned.type === 'key') {
        cloned.switchVariant = 'blue';
        cloned.switchFeel = 'clicky';
        if (!cloned.switchLabel || cloned.switchLabel.includes('Red')) {
          cloned.switchLabel = 'Outemu Blue (Clicky)';
        }
      } else if ((data.id === 'macropad-3' || data.model?.includes('3')) && cloned.type === 'key') {
        cloned.switchVariant = 'purple';
        cloned.switchFeel = 'tactile';
        if (!cloned.switchLabel || cloned.switchLabel.includes('Red')) {
          cloned.switchLabel = 'Outemu Purple (Tactile)';
        }
      }
      return [cloned.name, cloned];
    }),
  );
  const indicatorNodes = [];

  root.traverse((object) => {
    if (!object.isMesh) return;

    let node = object;
    let definition = null;
    while (node) {
      if (definitions.has(node.name)) {
        definition = definitions.get(node.name);
        break;
      }
      node = node.parent;
    }
    if (!definition) return;

    const wasArray = Array.isArray(object.material);
    const sourceMaterials = wasArray ? object.material : [object.material];
    const materials = sourceMaterials.map((material) => material.clone());
    object.material = wasArray ? materials : materials[0];

    // Collect materials for custom color styling (Settings > Colors). The
    // owl keycap's printed colours are its own and stay as they are.
    if (definition.type === 'key') {
      materials.forEach((m) => {
        if (m && m.name === 'Resin Printer Black') {
          keycapMaterials.push(m);
        }
      });
    } else if (definition.type === 'encoder' || definition.type === 'pot') {
      materials.forEach((m) => {
        if (m && m.name === 'Resin Printer Black') {
          knobMaterials.push(m);
        }
      });
    } else if (definition.type === 'fader') {
      materials.forEach((m) => {
        if (m && m.name === 'Resin Printer Black') {
          faderMaterials.push(m);
        }
      });
    }

    const baseEmissive = materials.map((material) => ({
      color: material.emissive ? material.emissive.clone() : null,
      intensity: material.emissiveIntensity ?? 1,
    }));

    meshMeta.set(object, { node, definition, materials, baseEmissive });

    if (!partStates.has(node)) {
      partStates.set(node, {
        definition,
        basePosition: node.position.clone(),
        baseRotationY: node.rotation.y,
        meshes: [],
        isPressed: false,
        pressComplete: false,
        releaseQueued: false,
        activeTimeline: null,
      });
      modelInteractiveNodes.set(definition.name, node);
      if (definition.type === 'encoder' || definition.type === 'pot') {
        indicatorNodes.push(node);
      }
    }

    partStates.get(node).meshes.push(object);
    modelInteractiveMeshes.push(object);
  });

  // Add a short radial index line on the top face of each encoder/pot knob
  // extending from near the outer edge toward (but not reaching) the center,
  // using the exact same matte ivory material as the faceplate.
  let indicatorMaterial = null;
  if (indicatorNodes.length) {
    indicatorMaterial = faceplateMaterial
      ? faceplateMaterial.clone()
      : new THREE.MeshStandardMaterial({
          color: new THREE.Color(0.84, 0.81, 0.75),
          metalness: 0.0,
          roughness: 0.95,
          envMapIntensity: 0.2,
        });

    indicatorNodes.forEach((node) => {
      const state = partStates.get(node);
      if (!state || !state.meshes.length) return;

      // Find the primary knob mesh with the highest top surface in local space
      let knobMesh = state.meshes[0];
      let bestMaxY = -Infinity;
      state.meshes.forEach((mesh) => {
        if (!mesh.geometry) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox;
        if (bb && bb.max.y > bestMaxY) {
          bestMaxY = bb.max.y;
          knobMesh = mesh;
        }
      });

      if (!knobMesh.geometry) return;
      if (!knobMesh.geometry.boundingBox) {
        knobMesh.geometry.computeBoundingBox();
      }
      const bbox = knobMesh.geometry.boundingBox;
      if (!bbox || bbox.isEmpty()) return;

      const sizeX = bbox.max.x - bbox.min.x;
      const sizeY = bbox.max.y - bbox.min.y;
      const sizeZ = bbox.max.z - bbox.min.z;
      const outerRadius = Math.min(sizeX, sizeZ) * 0.5;
      if (outerRadius <= 0) return;

      const cx = (bbox.min.x + bbox.max.x) * 0.5;
      const cz = (bbox.min.z + bbox.max.z) * 0.5;
      const topY = bbox.max.y;

      // Radial line from near the outer top rim (just inside the top chamfer)
      // partway toward the center, stopping well before the center
      const rOuter = outerRadius * 0.8;
      const rInner = outerRadius * 0.34;
      const lineLength = rOuter - rInner;
      const rMid = (rOuter + rInner) * 0.5;
      const lineWidth = outerRadius * 0.095;
      const lineHeight = Math.max(sizeY * 0.015, outerRadius * 0.025);

      const lineGeometry = new THREE.BoxGeometry(
        lineWidth,
        lineHeight,
        lineLength,
      );
      const marker = new THREE.Mesh(lineGeometry, indicatorMaterial);
      marker.name = `${node.name}_indicator`;
      marker.position.set(cx, topY + lineHeight * 0.35, cz - rMid);
      marker.castShadow = false;
      marker.receiveShadow = true;
      marker.raycast = () => {};
      knobMesh.add(marker);
    });
  }

  return {
    interactiveMeshes: modelInteractiveMeshes,
    interactiveNodes: modelInteractiveNodes,
    keycapMaterials,
    knobMaterials,
    faderMaterials,
    indicatorMaterials: indicatorMaterial ? [indicatorMaterial] : [],
  };
}
