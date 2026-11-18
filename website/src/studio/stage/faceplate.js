// The faceplate for any layout, cut the way the sixteen module faceplates are.
//
// Every dimension is measured from the extracted module faceplates
// (public/assets/faceplate-NN.glb), in millimetres in the board frame: PCB
// centre at X/Z = 0, PCB top at Y = 0, +Z toward the bottom row. The plate is
// 1.5 mm thick with 7.8 mm corners and sits flush with the top of the case.
// Keys get 14 mm square cutouts, encoders 7.5 mm holes, pots 7 mm holes over a
// 14 mm square pocket 1 mm deep, and faders a 68 × 2.1 mm slot. Eight blind
// 2.1 mm holes, 1 mm deep, take the magnets underneath.
//
// The cutouts follow the module faceplates exactly, with one exception: some
// of them (4, 8, 9, 11 and 13–16) put the encoder holes 0.72 mm lower than
// the PCB footprint. These follow modules 2, 5 and 6, which centre them on
// the encoders as the studio seats them.
import * as THREE from "three";
import { isFaderRow } from "../layout.js";

export const PLATE = { width: 90.6, depth: 105.6, corner: 7.8, bottom: 7.05, top: 8.55, pocket: 8.05 };
const KEY = { x: [-28.995, -9.95, 9.105, 28.16], z: [-19.72, -0.67, 18.38, 37.43], size: 14 };
const ENCODER = { x: [-28.55, -9.48, 9.59, 28.66], z: -19.47, d: 7.5 };
const POT = { x: [-28.6, -9.55, 9.5, 28.55], z: 36.1, d: 7 };
const FADER = { x: 0.24, z: [null, -1, 17.83, 36.9], w: 68, h: 2.1 };
const MAGNET = {
  at: [[-43.95, -41], [-43.95, 0], [-43.95, 41], [43.95, -41], [43.95, 0], [43.95, 41], [0, -51.4], [0, 51.4]],
  d: 2.1,
};
const CIRCLE_SEGMENTS = 32;
const CORNER_SEGMENTS = 8;
const UV_SCALE = 0.08; // the source pipeline's box UVs: 80 per metre
const SMOOTH = Math.cos(THREE.MathUtils.degToRad(30));

// What a layout cuts through the plate. `pocket` is the recess below a pot.
export function cutouts(rows) {
  const out = [];
  rows.forEach((cells, row) => {
    if (isFaderRow(cells)) {
      out.push({ type: "fader", shape: "rect", x: FADER.x, z: FADER.z[row], w: FADER.w, h: FADER.h });
      return;
    }
    cells.forEach((type, col) => {
      if (type === "key") out.push({ type, shape: "rect", x: KEY.x[col], z: KEY.z[row], w: KEY.size, h: KEY.size });
      else if (type === "encoder") out.push({ type, shape: "circle", x: ENCODER.x[col], z: ENCODER.z, d: ENCODER.d });
      else if (type === "pot")
        out.push({
          type,
          shape: "circle",
          x: POT.x[col],
          z: POT.z,
          d: POT.d,
          pocket: { shape: "rect", x: KEY.x[col], z: KEY.z[row], w: KEY.size, h: KEY.size },
        });
    });
  });
  return out;
}

const rect = ({ x, z, w, h }) => [
  [x - w / 2, z - h / 2],
  [x + w / 2, z - h / 2],
  [x + w / 2, z + h / 2],
  [x - w / 2, z + h / 2],
];
const circle = ({ x, z, d }) =>
  Array.from({ length: CIRCLE_SEGMENTS }, (_, i) => {
    const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
    return [x + (d / 2) * Math.cos(a), z + (d / 2) * Math.sin(a)];
  });
const loop = (c) => (c.shape === "rect" ? rect(c) : circle(c));

function outline() {
  const r = PLATE.corner;
  const cx = PLATE.width / 2 - r;
  const cz = PLATE.depth / 2 - r;
  const points = [];
  [[cx, cz], [-cx, cz], [-cx, -cz], [cx, -cz]].forEach(([x, z], k) => {
    for (let i = 0; i <= CORNER_SEGMENTS; i++) {
      const a = ((k + i / CORNER_SEGMENTS) * Math.PI) / 2;
      points.push([x + r * Math.cos(a), z + r * Math.sin(a)]);
    }
  });
  return points;
}

// Earcut drops points that sit in line with their neighbours, and cutouts in
// a row line up, so its triangles can span a corner the walls meet. Split
// each triangle at any such point to keep the plate watertight.
function mend(points, tris) {
  const out = [];
  const queue = [...tris];
  next: while (queue.length) {
    const t = queue.pop();
    for (let k = 0; k < 3; k++) {
      const [a, b, o] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]];
      const [p, q] = [points[a], points[b]];
      const [dx, dz] = [q[0] - p[0], q[1] - p[1]];
      const length = Math.hypot(dx, dz);
      const r = points.findIndex(([x, z], i) => {
        if (i === a || i === b || i === o) return false;
        const along = ((x - p[0]) * dx + (z - p[1]) * dz) / length;
        return along > 1e-6 && along < length - 1e-6 && Math.abs((x - p[0]) * dz - (z - p[1]) * dx) / length < 1e-6;
      });
      if (r < 0) continue;
      queue.push([a, r, o], [r, b, o]);
      continue next;
    }
    out.push(t);
  }
  return out;
}

// Triangle soup with flat or smoothed normals and box-projected UVs.
class Mesher {
  positions = [];
  normals = [];
  uvs = [];

  vertex([x, y, z], [nx, ny, nz]) {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    const [ax, ay, az] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
    const [u, v] = ay >= ax && ay >= az ? [x, z] : az >= ax ? [x, y] : [z, y];
    this.uvs.push(u * UV_SCALE, v * UV_SCALE);
  }

  // A horizontal face at height y, facing up or down.
  face(contour, holes, y, up) {
    const points = [contour, ...holes].flat();
    const tris = THREE.ShapeUtils.triangulateShape(
      contour.map(([x, z]) => new THREE.Vector2(x, z)),
      holes.map((h) => h.map(([x, z]) => new THREE.Vector2(x, z))),
    );
    const normal = [0, up ? 1 : -1, 0];
    for (const [a, b, c] of mend(points, tris)) {
      const [A, B, C] = [points[a], points[b], points[c]];
      const ny = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]);
      for (const p of ny > 0 === up ? [A, B, C] : [A, C, B]) this.vertex([p[0], y, p[1]], normal);
    }
  }

  // Vertical walls around a convex loop, facing out of it or into it.
  wall(points, y0, y1, outward) {
    const n = points.length;
    const centre = points.reduce(([sx, sz], [x, z]) => [sx + x / n, sz + z / n], [0, 0]);
    const facing = points.map((p, i) => {
      const q = points[(i + 1) % n];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      let m = [(q[1] - p[1]) / len, -(q[0] - p[0]) / len];
      const away = m[0] * ((p[0] + q[0]) / 2 - centre[0]) + m[1] * ((p[1] + q[1]) / 2 - centre[1]) > 0;
      if (away !== outward) m = [-m[0], -m[1]];
      return m;
    });
    // Curves shade smooth; corners stay sharp.
    const blend = (a, b) => {
      if (a[0] * b[0] + a[1] * b[1] < SMOOTH) return [a[0], 0, a[1]];
      const l = Math.hypot(a[0] + b[0], a[1] + b[1]);
      return [(a[0] + b[0]) / l, 0, (a[1] + b[1]) / l];
    };
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const q = points[(i + 1) % n];
      const m = facing[i];
      const np = blend(m, facing[(i + n - 1) % n]);
      const nq = blend(m, facing[(i + 1) % n]);
      const [pB, qB, qT, pT] = [[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]];
      // (qB − pB) × (qT − pB) faces (−dz, dx); wind the quad to match `m`.
      const wound = -(q[1] - p[1]) * m[0] + (q[0] - p[0]) * m[1] > 0;
      const quad = wound
        ? [[pB, np], [qB, nq], [qT, nq], [pB, np], [qT, nq], [pT, np]]
        : [[pB, np], [qT, nq], [qB, nq], [pB, np], [pT, np], [qT, nq]];
      for (const [v, nrm] of quad) this.vertex(v, nrm);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// The plate's geometry in millimetres, with every cut for `rows`.
export function faceplateGeometry(rows) {
  const { bottom, top, pocket } = PLATE;
  const cuts = cutouts(rows);
  const through = cuts.filter((c) => !c.pocket).map(loop);
  const pots = cuts.filter((c) => c.pocket);
  const magnets = MAGNET.at.map(([x, z]) => circle({ x, z, d: MAGNET.d }));
  const edge = outline();
  const m = new Mesher();

  m.face(edge, [...through, ...pots.map(loop)], top, true);
  m.face(edge, [...through, ...pots.map((c) => loop(c.pocket)), ...magnets], bottom, false);
  m.wall(edge, bottom, top, true);
  for (const hole of through) m.wall(hole, bottom, top, false);
  for (const c of pots) {
    m.face(loop(c.pocket), [loop(c)], pocket, false);
    m.wall(loop(c.pocket), bottom, pocket, false);
    m.wall(loop(c), pocket, top, false);
  }
  for (const hole of magnets) {
    m.face(hole, [], pocket, false);
    m.wall(hole, bottom, pocket, false);
  }
  return m.geometry();
}

// A faceplate model in the board frame (metres), in the case's material.
// `finish` dresses the mesh the way loaded assets are (creases).
export function buildFaceplate(rows, material, finish) {
  const mesh = new THREE.Mesh(faceplateGeometry(rows), material);
  mesh.name = "static_faceplate";
  mesh.scale.setScalar(0.001);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  finish?.(mesh);
  const model = new THREE.Group();
  model.name = "faceplate";
  model.add(mesh);
  return model;
}
