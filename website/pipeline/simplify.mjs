// Error-bounded mesh simplification that is visually lossless at site zoom levels.
// The textured case and faceplate are left untouched: their UVs carry the matte
// texture and prepare.js derives the seam lines from their exact edges.
//
// Run (from website/): node pipeline/simplify.mjs <in.glb> <out.glb> [error]
//
// `error` is a fraction of each mesh radius. This bounds simplification error,
// not screen-space appearance. Review silhouettes, seams and knurling at close zoom.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, simplifyPrimitive, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const PROTECTED_NODES = /^Layer_(BaseCase|Faceplate)/;

const [input, output, errorArg = '0.0001'] = process.argv.slice(2);
if (!input || !output) {
  console.error('usage: node pipeline/simplify.mjs <in.glb> <out.glb> [error]');
  process.exit(1);
}
const error = Number(errorArg);
assert(Number.isFinite(error) && error > 0 && error <= 0.01, 'error must be finite and in (0, 0.01]');
assert(resolve(input) !== resolve(output), 'Input and output must differ');

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const doc = await io.read(input);
// Simplify in float space; optimize.sh re-quantizes afterwards
await doc.transform(dequantize());

const root = doc.getRoot();
const protectedMeshes = new Set(
  root
    .listNodes()
    .filter((node) => PROTECTED_NODES.test(node.getName()) && node.getMesh())
    .map((node) => node.getMesh()),
);

assert(protectedMeshes.size >= 2, 'Protected case and faceplate meshes were not found');
let before = 0;
let after = 0;
const triangles = (prim) => (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
for (const mesh of root.listMeshes()) {
  if (protectedMeshes.has(mesh)) continue;
  for (const prim of mesh.listPrimitives()) {
    before += triangles(prim);
    weldPrimitive(prim);
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0, error, lockBorder: false });
    after += triangles(prim);
  }
}

await io.write(output, doc);
console.log(`Simplified ${input}: ${before} -> ${after} triangles (error ${error})`);
