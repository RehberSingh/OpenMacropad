// Control nodes of shipped module GLBs, in metres: { "<n>": { "<node>": { t, s, prims: [{ material, min, max }] } } }
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { fileURLToPath } from 'node:url';
const models = fileURLToPath(new URL('../../public/models/', import.meta.url));
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const out = {};
for (const n of process.argv.slice(2)) {
  const doc = await io.read(`${models}Macropad ${n} Assembly.glb`);
  const nodes = {};
  for (const node of doc.getRoot().listScenes()[0].listChildren()) {
    const name = node.getName();
    if (!/^(Key|Enc|Pot|Fader)_|^Layer_(Faceplate|BaseCase)$/.test(name)) continue;
    const t = node.getTranslation(), s = node.getScale()[0];
    const prims = node.getMesh().listPrimitives().map((p) => {
      const pos = p.getAttribute('POSITION');
      const k = pos.getNormalized() ? s / 32767 : s;
      const mn = pos.getMin([]), mx = pos.getMax([]);
      return { material: p.getMaterial()?.getName(), min: mn.map((v, i) => t[i] + v * k), max: mx.map((v, i) => t[i] + v * k) };
    });
    nodes[name] = { t, s, normalized: node.getMesh().listPrimitives()[0].getAttribute('POSITION').getNormalized(), prims };
  }
  out[n] = nodes;
}
console.log(JSON.stringify(out));
