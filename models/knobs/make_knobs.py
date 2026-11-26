#!/usr/bin/env python3
"""Make the printable encoder and potentiometer knobs.

    python3 -m venv .venv && .venv/bin/pip install manifold3d numpy
    .venv/bin/python make_knobs.py            # writes the STLs next to this file

All heights are measured from the floor of the Base Case, the same frame as
the Fusion assemblies (website/Models/Macropad N Assembly.fbx):

    faceplate top   17.10   (Base Case rim, faceplate is flush with it)
    keycap skirt    20.60   at rest, 16.6 when pressed (4 mm travel)
    bushing top     20.00   (M7 thread on both parts)
    encoder shaft   6 mm D, 4.43 flat from 23.0 to 33.16
    pot shaft       6 mm D, 4.50 flat from 22.0 to 33.54

Width limits come from Macropad_PCB_1, where the controls sit on the 19.05 mm
key grid:
    pot shaft    -> next keycap centre 17.57 mm  (keycap edge at 8.57)
    encoder      -> next keycap centre 18.60 mm  (keycap edge at 9.60)
    knob         -> next knob          19.05 mm

The knobs are printed upside down: the flat top goes on the bed, so the bore
and the nut recess open upwards and nothing needs support.
"""

import math
import os
import struct
import sys

import numpy as np
from manifold3d import CrossSection, Manifold, set_circular_segments

set_circular_segments(160)

HERE = os.path.dirname(os.path.abspath(__file__))

# ---- shared stack-up (case-floor frame, mm) ---------------------------------
FACEPLATE_TOP = 17.10
KNOB_BOTTOM = 18.70  # 1.6 mm above the faceplate, 1.1 mm when an encoder is pushed
KNOB_TOP = 35.50  # same top height for both knobs so a mixed row lines up
BUSHING_TOP = 20.00

# ---- fit for ABS -------------------------------------------------------------
# Printed holes come out ~0.1-0.2 mm small; ABS also shrinks as it cools.
# Print bore_test.stl first and move BORE_ADJUST if the knob is loose/tight.
BORE_ADJUST = 0.0
BORE_D = 6.20  # 6.00 shaft
BORE_FLAT = 4.60  # 4.43-4.50 across the flat

KNOBS = {
    "encoder_knob": dict(
        od=16.0,  # knurl peaks; 1.6 mm from the keycap, 3 mm between knobs
        shaft_top=33.16,
        flat_start=23.0,
        recess_d=12.4,  # clears an M7 panel nut (2 mm thick) and its corners
        ridges=36,
    ),
    "pot_knob": dict(
        od=15.0,  # the keycap edge is only 8.57 mm from a pot shaft
        shaft_top=33.54,
        flat_start=22.0,
        recess_d=12.0,
        ridges=32,
    ),
}

KNURL_DEPTH = 0.55
TOP_CHAMFER = 0.8  # on the bed when printing; also hides elephant's foot
BOTTOM_CHAMFER = 0.4
RECESS_TOP = 21.50  # 1.5 mm over the bushing, still 1.0 mm when pushed
POINTER_W = 0.9
POINTER_DEPTH = 0.6


def knurl_section(r_out, depth, n):
    """Straight knurl: n flat-topped ridges with V-ish valleys."""
    r_in = r_out - depth
    pts = []
    # fractions of one pitch: valley, flank up, ridge top, flank down
    marks = [(0.00, r_in), (0.15, r_in), (0.35, r_out), (0.65, r_out), (0.85, r_in)]
    pitch = 2 * math.pi / n
    for i in range(n):
        for f, r in marks:
            a = (i + f) * pitch
            pts.append((r * math.cos(a), r * math.sin(a)))
    return CrossSection([pts])


def revolve_profile(rz):
    return Manifold.revolve(CrossSection([rz]), 160)


def d_bore(height, d, flat):
    """D-shaped prism; the flat faces +Y, the same side as the pointer."""
    r = d / 2
    cut = flat - r  # distance from the axis to the flat
    circle = CrossSection.circle(r, 96)
    keep = CrossSection.square((d + 2, r + cut + 1)).translate((-(d + 2) / 2, -r - 1))
    return Manifold.extrude(circle ^ keep, height)


def make_knob(od, shaft_top, flat_start, recess_d, ridges):
    h = KNOB_TOP - KNOB_BOTTOM
    r = od / 2
    ceiling = shaft_top - KNOB_BOTTOM  # shaft tip bears on the bore ceiling
    d_from = flat_start + 1.0 - KNOB_BOTTOM  # stay 1 mm inside the flat
    recess_h = RECESS_TOP - KNOB_BOTTOM

    body = Manifold.extrude(knurl_section(r, KNURL_DEPTH, ridges), h)
    envelope = revolve_profile(
        [
            (0, 0),
            (r - BOTTOM_CHAMFER, 0),
            (r, BOTTOM_CHAMFER),
            (r, h - TOP_CHAMFER),
            (r - TOP_CHAMFER, h),
            (0, h),
        ]
    )
    body = body ^ envelope

    bd = BORE_D + BORE_ADJUST
    bf = BORE_FLAT + BORE_ADJUST

    # nut / bushing recess, with a 45 deg lead-in to the shaft bore
    recess = Manifold.cylinder(recess_h, recess_d / 2, recess_d / 2, 160)
    clear_d = bd + 0.4
    lead = Manifold.cylinder(1.0, clear_d / 2 + 1.0, clear_d / 2, 96).translate((0, 0, recess_h))
    round_bore = Manifold.cylinder(d_from - recess_h + 0.01, clear_d / 2, clear_d / 2, 96).translate(
        (0, 0, recess_h - 0.01)
    )
    dee = d_bore(ceiling - d_from, bd, bf).translate((0, 0, d_from))

    pointer = Manifold.cube((POINTER_W, r + 1 - 2.2, POINTER_DEPTH + 0.01)).translate(
        (-POINTER_W / 2, 2.2, h - POINTER_DEPTH)
    )

    knob = body - recess - lead - round_bore - dee - pointer
    info = dict(
        height=h,
        top_skin=h - ceiling,
        d_bore_len=ceiling - d_from,
        recess_depth=recess_h,
        wall_at_recess=(od - 2 * KNURL_DEPTH - recess_d) / 2,
    )
    return knob, info


def bore_test():
    """Three D-holes at -0.1 / 0 / +0.1 mm; 1, 2, 3 dots mark them."""
    plate = Manifold.cube((39, 13, 8)).translate((-19.5, -6.5, 0))
    out = plate
    for i, adj in enumerate((-0.1, 0.0, 0.1)):
        x = (i - 1) * 12.5
        hole = d_bore(8.2, BORE_D + BORE_ADJUST + adj, BORE_FLAT + BORE_ADJUST + adj)
        out = out - hole.translate((x, 0, -0.1))
        for k in range(i + 1):
            dot = Manifold.cylinder(0.5, 0.6, 0.6, 32).translate((x - 4.6, -4.0 + k * 1.8, 7.6))
            out = out - dot
    return out


def flip_for_print(m, h):
    """Top face down on the bed."""
    return m.mirror((0, 0, 1)).translate((0, 0, h))


def write_stl(m, path):
    mesh = m.to_mesh()
    v = np.asarray(mesh.vert_properties)[:, :3]
    t = np.asarray(mesh.tri_verts)
    tri = v[t]
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    with open(path, "wb") as f:
        f.write(b"Modular Macropad knob".ljust(80, b" "))
        f.write(struct.pack("<I", len(t)))
        rec = np.zeros(len(t), dtype=[("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
        rec["n"] = n
        rec["v"] = tri
        f.write(rec.tobytes())


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else HERE
    os.makedirs(out_dir, exist_ok=True)
    for name, p in KNOBS.items():
        knob, info = make_knob(**p)
        assert knob.status().name == "NoError", knob.status()
        write_stl(flip_for_print(knob, info["height"]), os.path.join(out_dir, f"{name}.stl"))
        print(
            f"{name}: OD {p['od']} x {info['height']:.2f} tall, top skin {info['top_skin']:.2f}, "
            f"D-bore {info['d_bore_len']:.2f} deep, recess {p['recess_d']} x {info['recess_depth']:.2f}, "
            f"wall at recess {info['wall_at_recess']:.2f}, volume {knob.volume():.0f} mm3"
        )
    write_stl(bore_test(), os.path.join(out_dir, "bore_test.stl"))
    print("bore_test: holes -0.1 / 0 / +0.1 mm, marked with 1 / 2 / 3 dots")


if __name__ == "__main__":
    main()
