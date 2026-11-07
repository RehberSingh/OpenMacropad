#!/usr/bin/env bash
# Produce a separate candidate. Never replace checked-in source assets here.
set -euo pipefail
MODEL="${1:?usage: npm run optimize -- \"<Model Name>\" [candidate.glb]}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
IN="public/models/${MODEL}.glb"
OUT="${2:-public/models/${MODEL}.candidate.glb}"
if [[ "$OUT" == "$IN" || -e "$OUT" ]]; then
  echo "Refusing to overwrite an existing file: $OUT" >&2
  exit 1
fi
CLI="$ROOT/node_modules/.bin/gltf-transform"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
"$CLI" dedup "$IN" "$TMP/dedup.glb"
"$CLI" prune "$TMP/dedup.glb" "$TMP/prune.glb"
node pipeline/simplify.mjs "$TMP/prune.glb" "$TMP/simplify.glb"
"$CLI" meshopt "$TMP/simplify.glb" "$TMP/candidate.glb" --level medium --quantize-normal 10 --quantize-position 16
node pipeline/validate-model.mjs "$IN" "$TMP/candidate.glb" "public/models/${MODEL}.json"
# Exclusive copy fails if another process created OUT while processing.
node --input-type=module -e 'import {copyFile,constants} from "node:fs"; copyFile(process.argv[1],process.argv[2],constants.COPYFILE_EXCL,(error)=>{if(error)throw error;});' "$TMP/candidate.glb" "$OUT"
echo "Candidate: $OUT (review before adoption; source unchanged)"
