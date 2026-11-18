// The faceplate the Layout Studio cuts for any layout. The comparison with
// the sixteen modules' real faceplates lives in the drag-and-drop layout
// generator project, which keeps those reference meshes; here the plate is
// checked for being whole and cut where the layout says.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLayout, parts } from "../src/studio/layout.js";
import { cutouts, faceplateGeometry, PLATE } from "../src/studio/stage/faceplate.js";

const catalog = JSON.parse(readFileSync(new URL("../public/studio/catalog.json", import.meta.url)));

function generatedTriangles(rows) {
  const p = faceplateGeometry(rows).getAttribute("position").array;
  const out = [];
  for (let i = 0; i < p.length; i += 9) out.push([0, 3, 6].map((k) => [p[i + k], p[i + k + 1], p[i + k + 2]]));
  return out;
}

// The outlines of the horizontal faces at height y: the plate's edge and
// every cutout, pocket and blind hole, as centre and size.
function outlines(triangles, y) {
  const key = ([x, , z]) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
  const edges = new Map();
  for (const tri of triangles) {
    if (!tri.every((p) => Math.abs(p[1] - y) < 0.01)) continue;
    for (let k = 0; k < 3; k++) {
      const [a, b] = [key(tri[k]), key(tri[(k + 1) % 3])].sort();
      edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
    }
  }
  const next = new Map();
  for (const [edge, n] of edges) {
    if (n !== 1) continue;
    const [a, b] = edge.split("|");
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const seen = new Set();
  const loops = [];
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const points = [];
    for (let at = start; at && !seen.has(at); at = next.get(at).find((n) => !seen.has(n))) {
      seen.add(at);
      points.push(at.split(",").map((n) => n / 100));
    }
    const xs = points.map((p) => p[0]);
    const zs = points.map((p) => p[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    loops.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, h: z1 - z0, round: points.length > 4 });
  }
  return loops;
}

test("every module's plate has one cut per part, where the layout puts it", () => {
  for (const m of catalog.modules) {
    const rows = createLayout(m.rows).rows;
    const top = outlines(generatedTriangles(rows), PLATE.top).filter((l) => l.w < PLATE.width - 1);
    assert.equal(top.length, parts({ rows }).length, m.name);
    for (const c of cutouts(rows)) {
      const w = c.shape === "rect" ? c.w : c.d;
      assert.ok(top.some((l) => Math.abs(l.x - c.x) < 0.05 && Math.abs(l.z - c.z) < 0.05 && Math.abs(l.w - w) < 0.05), `${m.name}: ${c.type} at ${c.x}, ${c.z}`);
    }
  }
});

test("the generated faceplate is a closed solid", () => {
  const rows = [["encoder", "key", null, "encoder"], ["fader"], ["key", "key", "key", "key"], ["pot", "key", null, "pot"]];
  const p = faceplateGeometry(rows).getAttribute("position").array;
  const key = (i) => `${p[i].toFixed(4)},${p[i + 1].toFixed(4)},${p[i + 2].toFixed(4)}`;
  const edges = new Map();
  for (let i = 0; i < p.length; i += 9)
    for (let k = 0; k < 3; k++) {
      const edge = `${key(i + k * 3)}>${key(i + ((k + 1) % 3) * 3)}`;
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  // Every edge is shared by exactly two faces, wound in opposite directions.
  for (const [edge, n] of edges) {
    const [a, b] = edge.split(">");
    assert.equal(n, 1, `edge ${edge} is used twice in one direction`);
    assert.equal(edges.get(`${b}>${a}`), 1, `edge ${edge} has no opposite face`);
  }
});
