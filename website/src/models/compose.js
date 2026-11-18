// Builds a custom module's 3D model from the Layout Studio's parts, arranged
// like an exported assembly so prepare.js treats it as any other module:
// Layer_* explode layers, and Key_NN / Enc_NN / Pot_NN / Fader_NN controls
// with a parts list that says how each one moves.
import * as THREE from 'three';
import { renderer } from '../core/scene.js';
import { isFaderRow } from '../studio/layout.js';
import { buildFaceplate } from '../studio/stage/faceplate.js';
import { loadAssets, materialsOf } from '../studio/stage/assets.js';

const PREFIX = { key: 'Key', encoder: 'Enc', pot: 'Pot', fader: 'Fader' };
// The studio's parts sit around the board's centre with the PCB's top at y = 0.
// Exported assemblies put the PCB's back-left corner at the origin and the
// base case on y = 0, and the exploded view's callouts are anchored in that
// frame (callouts.js), so the composed module moves into it.
const ASSEMBLY_OFFSET = new THREE.Vector3(0.0425, 0.0085, -0.05);
const KEY_MOTION = { kind: 'translate', axis: '-y', travel_mm: 3.5, duration: 0.08 };
const MOTION = {
  encoder: { kind: 'rotate', axis: 'y', mode: 'drag', detents: false, limit_deg: null },
  pot: { kind: 'rotate', axis: 'y', mode: 'drag', limit_deg: [0, 270] },
  fader: { kind: 'translate', axis: 'x', travel_mm: 60, duration: 0.15 },
};

// A deep copy with materials of its own: the studio keeps using the templates,
// and the viewer recolours and fades its copies. Geometry and textures stay
// shared, and marked so disposing the copy leaves them alone.
function copy(object) {
  const clone = object.clone(true);
  clone.traverse((o) => {
    // prepare.js draws the case creases itself.
    [...o.children].filter((c) => c.userData.crease).forEach((c) => c.removeFromParent());
    if (o.geometry) o.geometry.userData.shared = true;
    if (!o.material) return;
    o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
    for (const m of materialsOf(o))
      for (const value of Object.values(m)) if (value?.isTexture) value.userData.shared = true;
  });
  return clone;
}

// Where a part of `type` sits at row/col on the PCB (board frame, metres).
function socket(sockets, type, row, col) {
  const v = type === 'fader' ? sockets.fader[row - 1] : type === 'key' ? sockets.key[row * 4 + col] : sockets[type][col];
  return new THREE.Vector3(v[0], 0, v[1]);
}

// One component split into what moves (a control node) and what doesn't (the
// switches layer). Knobs turn about their own axis; a fader's handle rests at
// the middle of its travel, which is where the viewer measures it from.
function placePart(template, type, at, name, switches) {
  const part = copy(template);
  const movers = part.children.filter((c) => c.name.startsWith('moving'));
  const node = new THREE.Group();
  node.name = name;
  node.position.copy(at);
  const centre = new THREE.Box3();
  movers.forEach((m) => centre.expandByObject(m));
  const c = centre.getCenter(new THREE.Vector3());
  if (type === 'encoder' || type === 'pot') node.position.add(new THREE.Vector3(c.x, 0, c.z));
  movers.forEach((m) => {
    if (type === 'encoder' || type === 'pot') m.position.sub(new THREE.Vector3(c.x, 0, c.z));
    if (type === 'fader') m.position.x -= c.x;
    node.add(m);
  });
  part.position.copy(at);
  switches.add(part);
  return node;
}

// Rows are the Layout Studio's: four sockets per row, or ['fader'] for a row
// one fader spans. Returns the root to hand to prepareModelRecord and its
// parts data (the shape of public/models/*.json).
export async function composeCustomModule(rows, { name, owl = false } = {}) {
  const { templates, catalog } = await loadAssets(renderer);
  const root = new THREE.Group();
  root.name = name;

  const pcb = copy(templates.board);
  pcb.name = 'Layer_PCB';
  const base = copy(templates.case);
  base.name = 'Layer_BaseCase';
  const ivory = materialsOf(base.getObjectByProperty('isMesh', true))[0];
  const faceplate = buildFaceplate(rows, ivory.clone());
  faceplate.name = 'Layer_Faceplate';
  const switches = new THREE.Group();
  switches.name = 'Layer_Switches';
  root.add(base, pcb, switches, faceplate);

  const counts = { key: 0, encoder: 0, pot: 0, fader: 0 };
  const interactive = [];
  const add = (type, row, col) => {
    const number = ++counts[type];
    const id = `${PREFIX[type]}_${String(number).padStart(2, '0')}`;
    const template = templates[type === 'key' && owl ? 'key-owl' : type];
    root.add(placePart(template, type, socket(catalog.sockets, type, row, col), id, switches));
    const definition = { name: id, type, row, col };
    if (type === 'key') {
      Object.assign(definition, {
        motion: KEY_MOTION,
        switchVariant: 'blue',
        switchFeel: 'clicky',
        switchLabel: 'Outemu Blue (Clicky)',
      });
      if (owl) definition.owl = true;
    } else definition.motion = MOTION[type];
    interactive.push(definition);
  };
  rows.forEach((cells, row) => {
    if (isFaderRow(cells)) add('fader', row, 0);
    else cells.forEach((type, col) => type && add(type, row, col));
  });

  root.children.forEach((child) => child.position.add(ASSEMBLY_OFFSET));

  const data = {
    model: name,
    sourceUnits: 'm',
    upAxis: '+Y',
    explodeLayers: true,
    interactive,
  };
  return { root, data };
}

// The ook keycap's printed colours are matte; prepare.js gives every material
// the viewer's default reflections, so put the keycap's back.
export function finishCustomRecord(record) {
  record.root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of materialsOf(o)) if (m.name.startsWith('Keycap Print')) m.envMapIntensity = 0.25;
  });
}
