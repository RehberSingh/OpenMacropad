#!/usr/bin/env bash
# Safe GLB optimisation: keeps every node (interactive parts stay separate).
# Do NOT use `gltf-transform optimize` here: its defaults flatten the scene
# and join named meshes, which destroyed the key/knob nodes.
set -euo pipefail

MODEL="${1:?usage: pipeline/optimize.sh \"<Model Name>\"}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

IN="public/models/${MODEL}.glb"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

gltf-transform dedup "$IN" "$TMP/dedup.glb"
gltf-transform prune "$TMP/dedup.glb" "$TMP/prune.glb"
gltf-transform meshopt "$TMP/prune.glb" "$TMP/opt.glb" --level high --quantize-position 16
mv "$TMP/opt.glb" "$IN"

echo "Optimized: $IN ($(du -h "$IN" | cut -f1))"
