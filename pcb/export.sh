#!/usr/bin/env bash
# Fabrication files for the module and hub PCBs, from the KiCad projects here:
# gerbers and drill files (one zip per board, ready for JLCPCB or any fab), the
# bill of materials, pick-and-place positions and the schematic as a PDF.
#
#   pcb/export.sh            (needs KiCad 8 or later; finds kicad-cli on PATH
#                             or in the usual macOS / Windows install folders)
#
# Run it after changing a board, and commit what it writes to pcb/*/fab/.
# The JLCPCB SMT assembly files (*-jlcpcb-bom.csv with LCSC part numbers and
# *-jlcpcb-cpl.csv) come from the JLCPCB KiCad plugin and are not made here.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"

find_cli() {
  if command -v kicad-cli >/dev/null 2>&1; then command -v kicad-cli; return; fi
  for candidate in \
    "/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli" \
    "/c/Program Files/KiCad/"*/bin/kicad-cli.exe; do
    if [ -x "$candidate" ]; then echo "$candidate"; return; fi
  done
  echo "kicad-cli not found: install KiCad (https://www.kicad.org) or put kicad-cli on PATH" >&2
  exit 1
}
cli_path="$(find_cli)"
# KiCad's bundled fontconfig warns about Homebrew's font config on every call
cli() { "$cli_path" "$@" 2> >(grep -v '^Fontconfig warning' >&2); }

export_board() {
  local dir="$1" name="$2"
  local fab="$here/$dir/fab"
  local tmp
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  mkdir -p "$fab" "$tmp/gerbers"

  echo "== $dir ($name)"
  cli pcb export gerbers --board-plot-params -o "$tmp/gerbers/" "$here/$dir/$name.kicad_pcb" >/dev/null
  cli pcb export drill --format excellon --excellon-separate-th --generate-map --map-format pdf \
    -o "$tmp/gerbers/" "$here/$dir/$name.kicad_pcb" >/dev/null
  rm -f "$fab/$name-gerbers.zip"
  (cd "$tmp/gerbers" && zip -q -X -D "$fab/$name-gerbers.zip" ./*)

  cli pcb export pos --format csv --units mm --exclude-dnp \
    -o "$fab/$name-positions.csv" "$here/$dir/$name.kicad_pcb" >/dev/null
  cli sch export bom \
    --fields 'Reference,Value,Footprint,${QUANTITY},${DNP}' \
    --labels 'Reference,Value,Footprint,Qty,DNP' \
    --group-by 'Value,Footprint' --ref-range-delimiter '' \
    -o "$fab/$name-bom.csv" "$here/$dir/$name.kicad_sch" >/dev/null
  cli sch export pdf -o "$here/$dir/$name-schematic.pdf" "$here/$dir/$name.kicad_sch" >/dev/null
  ls -1 "$fab" "$here/$dir/$name-schematic.pdf"
}

export_board module Macropad_PCB_1
export_board hub Main_Hub
