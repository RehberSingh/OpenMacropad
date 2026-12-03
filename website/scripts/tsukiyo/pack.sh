#!/bin/sh
# Compress the Tsukiyo theme GLBs the way the module models ship: dedup (identical knobs and caps share
# one mesh), simplify lightly, then meshopt. pipeline/tsukiyo/module-N.raw.glb -> public/themes/tsukiyo/module-N.glb
set -e
cd "$(dirname "$0")/../.."
T="node_modules/.bin/gltf-transform"
OUT=public/themes/tsukiyo
mkdir -p "$OUT"
for raw in pipeline/tsukiyo/module-*.raw.glb; do
  name=$(basename "${raw%.raw.glb}")
  tmp="pipeline/tsukiyo/$name"
  "$T" dedup "$raw" "$tmp.dedup.glb" >/dev/null
  "$T" simplify "$tmp.dedup.glb" "$tmp.simple.glb" --ratio 0 --error "${ERROR:-0.0004}" >/dev/null
  "$T" meshopt "$tmp.simple.glb" "$OUT/$name.glb" --level high --quantize-position 16 >/dev/null
  rm -f "$tmp.dedup.glb" "$tmp.simple.glb"
  echo "$OUT/$name.glb $(wc -c < "$OUT/$name.glb") bytes"
done
