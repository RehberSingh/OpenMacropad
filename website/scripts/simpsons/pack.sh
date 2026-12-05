#!/bin/sh
# Compress the Simpsons theme GLBs identically to Tsukiyo: dedup, light simplify, then meshopt.
# pipeline/simpsons/module-N.raw.glb -> public/themes/simpsons/module-N.glb
set -e
cd "$(dirname "$0")/../.."
T="node_modules/.bin/gltf-transform"
OUT=public/themes/simpsons
mkdir -p "$OUT"
for raw in pipeline/simpsons/module-*.raw.glb; do
  name=$(basename "${raw%.raw.glb}")
  tmp="pipeline/simpsons/$name"
  "$T" dedup "$raw" "$tmp.dedup.glb" >/dev/null
  "$T" simplify "$tmp.dedup.glb" "$tmp.simple.glb" --ratio 0 --error "${ERROR:-0.0004}" >/dev/null
  "$T" meshopt "$tmp.simple.glb" "$OUT/$name.glb" --level high --quantize-position 16 >/dev/null
  rm -f "$tmp.dedup.glb" "$tmp.simple.glb"
  echo "$OUT/$name.glb $(wc -c < "$OUT/$name.glb") bytes"
done
