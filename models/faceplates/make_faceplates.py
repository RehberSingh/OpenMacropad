"""Faceplates for Macropads 6-16, spliced from the rows of faceplates 1-5.

Every module uses the same PCB, and every faceplate has the same frame (outline,
magnet notches). They differ only in what each of the four rows is cut for, and
each kind of row already exists in a faceplate that has been printed:

    keys      any row      Module 1
    encoders  top row      Module 2
    pots      bottom row   Module 3
    fader     rows 2-4     Module 5

So a faceplate for any layout is Module 1 with each row band swapped for the
band from the faceplate that has that row. The top and bottom rows can mix keys
with encoders or pots (ADR 0006), so those are swapped a column at a time.
`--check` rebuilds 2-5 this way and compares them with the originals.

The STLs lie face down for printing: seen from above in a slicer, they show the
PCB's top view (KiCad x - 24.375, 153.73 - KiCad y), top row at high y. The
printed plate is turned over onto the case, which mirrors it left to right, so
the columns go in right to left. Only 14 and 15 are not symmetric.

    python -m venv .venv && .venv/bin/pip install manifold3d trimesh numpy
    .venv/bin/python make_faceplates.py            # writes Module 6-16 Faceplate.stl
    .venv/bin/python make_faceplates.py --check
"""

import json
import sys
from pathlib import Path

import manifold3d as m3d
import numpy as np
import trimesh

HERE = Path(__file__).resolve().parent
CATALOG = HERE.parents[1] / "website" / "public" / "studio" / "catalog.json"

# Row bands in STL y (mm), top row first. The gaps between the openings of
# neighbouring rows are 2-3 mm, and the bands meet in the middle of them.
BANDS = [(61.0, 81.0), (42.0, 61.0), (23.0, 42.0), (3.0, 23.0)]
# Inside the magnet notches and outer frame; wide enough for the fader pockets
# (x 4.36-82.36 at their widest)
X_RANGE = (3.5, 82.6)
# Columns meet in the 3 mm gaps between the key openings
COLUMNS = [(3.5, 23.95), (23.95, 43.0), (43.0, 62.05), (62.05, 82.6)]

DONORS = {
    "key": {0: 1, 1: 1, 2: 1, 3: 1},
    "encoder": {0: 2},
    "pot": {3: 3},
    "fader": {1: 5, 2: 5, 3: 5},
}


def load(n):
    mesh = trimesh.load(HERE / f"Module {n} Faceplate.stl")
    return m3d.Manifold(
        m3d.Mesh(
            vert_properties=np.asarray(mesh.vertices, dtype=np.float32),
            tri_verts=np.asarray(mesh.faces, dtype=np.uint32),
        )
    )


def box(row, xs=X_RANGE):
    y0, y1 = BANDS[row]
    x0, x1 = xs
    return m3d.Manifold.cube([x1 - x0, y1 - y0, 4.0]).translate([x0, y0, -1.0])


def splice(rows, plates):
    """rows: the four rows top first, as in catalog.json: four parts, or one fader"""
    out = plates[1]
    for row, parts in enumerate(rows):
        cells = [(parts[0], box(row))] if len(parts) == 1 else [
            (kind, box(row, COLUMNS[3 - col])) for col, kind in enumerate(parts)
        ]
        for kind, cell in cells:
            donor = DONORS[kind].get(row)
            if donor is None:
                raise ValueError(f"no faceplate has a {kind} in row {row + 1}")
            if donor != 1:
                out = (out - cell) + (plates[donor] ^ cell)
    return out


def save(manifold, path):
    mesh = manifold.to_mesh()
    trimesh.Trimesh(vertices=mesh.vert_properties[:, :3], faces=mesh.tri_verts).export(path)


def main():
    catalog = json.loads(CATALOG.read_text())
    layouts = {m["number"]: m["rows"] for m in catalog["modules"]}
    plates = {n: load(n) for n in (1, 2, 3, 5)}

    if "--check" in sys.argv:
        worst = 0.0
        for n in (2, 3, 4, 5):
            built = splice(layouts[n], plates)
            original = load(n)
            diff = (built - original).volume() + (original - built).volume()
            worst = max(worst, diff)
            print(f"Module {n}: {diff:.4f} mm³ differs (of {original.volume():.0f} mm³)")
        sys.exit(0 if worst < 0.5 else 1)

    for n in range(6, 17):
        path = HERE / f"Module {n} Faceplate.stl"
        save(splice(layouts[n], plates), path)
        print(f"wrote {path.name}  rows: {' / '.join(' '.join(r) for r in layouts[n])}")


if __name__ == "__main__":
    main()
