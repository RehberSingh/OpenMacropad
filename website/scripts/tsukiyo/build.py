"""Tsukiyo · Moonlit Mist parts for the app's Modules 1–5.

For each module this writes pipeline/tsukiyo/module-N.raw.glb (pack.sh compresses it to public/themes/tsukiyo/module-N.glb): the faceplate's red scene inlay, the
printed keycaps (body + mark), knobs (body + pattern) and fader handles (body + line) of the final
Tsukiyo set, each placed in the frame of the control it replaces in the shipped "Macropad N Assembly.glb".

Every mesh is named "<Node>|<part>|<colour>" with <Node> a control or layer node of the module model
(Key_05, Enc_01, Pot_02, Fader_01, Layer_Faceplate). Its vertices are in metres relative to that node's
translation, unscaled and y-up, so the app attaches it to the node and it moves with presses and turns.

Run:  node scripts/tsukiyo/nodes.mjs 1 2 3 4 5 > pipeline/tsukiyo/nodes.json
      <venv>/bin/python scripts/tsukiyo/build.py pipeline/tsukiyo/nodes.json
      (then scripts/tsukiyo/pack.sh compresses the GLBs with meshopt)

The pattern generators (council_render, gen_tsukiyo and the modules they import) are the design studio's,
in models/patterns/generators of the main checkout; GEN overrides where to find them. The venv needs
manifold3d, trimesh, shapely and matplotlib.
"""
import json
import math
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEBSITE = HERE.parents[1]
GEN = Path(os.environ.get("GEN", "/Users/raees/Documents/Modular_Macropad_System/models/patterns/generators"))
sys.path.insert(0, str(GEN))
ARGS = sys.argv[1:]                     # gen_tsukiyo resets sys.argv on import

import numpy as np
import trimesh

import council_render as R
import gen_tsukiyo as G

SPEC = json.loads(G.FINAL.read_text())["styles"][0]["modules"]
RAW = WEBSITE / "pipeline" / "tsukiyo"      # uncompressed, gitignored; pack.sh writes public/themes/tsukiyo

KEYCAP_TOP = 26.2   # mm above the case floor (models/knobs/README.md and the case notes)
KNOB_TOP = 35.5
FADER_TOP = 32.1
INLAY_LIFT = 0.03   # the inlay's face sits this far above the faceplate so it always draws over it


def arrays(part):
    if isinstance(part, trimesh.Trimesh):
        return np.asarray(part.vertices, float), np.asarray(part.faces)
    mesh = part.to_mesh()
    return np.asarray(mesh.vert_properties, float)[:, :3], np.asarray(mesh.tri_verts)


def face_down_to_node(verts, top, node_t, turn_deg=0.0, centre=(0.0, 0.0)):
    """A part printed face down (visible top at z = 0, art mirrored) -> metres in its node's frame.

    Seen from above, the part's top-view coordinates are u = -x, v = y (which undoes the print mirror),
    turned by turn_deg about the part axis. The app's frame is x = u, y = height, z = -v.
    """
    u, v = -(verts[:, 0] - centre[0]), verts[:, 1] - centre[1]
    a = math.radians(turn_deg)
    u, v = u * math.cos(a) - v * math.sin(a), u * math.sin(a) + v * math.cos(a)
    h = top - verts[:, 2]
    return np.column_stack([u / 1000, h / 1000 - node_t[1], -v / 1000])


def pointer_turn(indicator):
    """Degrees that turn a knob's pointer to 12 o'clock (toward the top of the module), as the app's knobs rest."""
    v, _ = arrays(indicator)
    u, w = -v[:, 0].mean(), v[:, 1].mean()
    return 90.0 - math.degrees(math.atan2(w, u))


def fit_offset(f_points, app_points):
    """Offset from the design's top-view frame (u, v) to the app's (x, -z), matched point to point."""
    off = np.zeros(2)
    for _ in range(3):
        pairs = [(p, app_points[np.argmin(np.linalg.norm(app_points - (p + off), axis=1))]) for p in f_points]
        off = np.median([a - p for p, a in pairs], axis=0)
    return off


def build(n, nodes):
    m = SPEC[str(n)]
    f = R.face(n)
    scene = trimesh.Scene()
    stats = {"tris": 0}

    def add(node, part, colour, verts, faces):
        mesh = trimesh.Trimesh(verts, faces, process=False)
        scene.add_geometry(mesh, node_name=f"{node}|{part}|{colour}", geom_name=f"{node}|{part}|{colour}")
        stats["tris"] += len(faces)

    def nearest(prefix, point, off):
        names = [k for k in nodes if k.startswith(prefix)]
        pts = np.array([[nodes[k]["t"][0] * 1000, -nodes[k]["t"][2] * 1000] for k in names])
        i = int(np.argmin(np.linalg.norm(pts - (np.asarray(point) + off), axis=1)))
        return names[i], float(np.linalg.norm(pts[i] - (np.asarray(point) + off)))

    # where the design's top view sits in the app's frame, from the key, knob, pot and fader centres
    f_pts = [(k.centroid.x, k.centroid.y) for k in f["keys"]] + [(p.x, p.y) for p in f["knobs"]] + \
            [(p.centroid.x, p.centroid.y) for p in f["pots"]] + [(fd.centroid.x, fd.centroid.y) for fd in f["faders"]]
    app_pts = np.array([[v["t"][0] * 1000, -v["t"][2] * 1000] for k, v in nodes.items() if not k.startswith("Layer_")])
    off = fit_offset(np.array(f_pts), app_pts)

    # faceplate: the scene inlay only; the app recolours its own plate black
    _, inlay, _ = G.faceplate(n, m)
    fp = nodes["Layer_Faceplate"]
    plate_top = max(p["max"][1] for p in fp["prims"]) * 1000
    v, faces = arrays(inlay)
    u, w = 86.0 - v[:, 0] + off[0], v[:, 1] + off[1]                 # STL -> top view (mirror about x = 43) -> app
    h = plate_top + INLAY_LIFT - v[:, 2]
    add("Layer_Faceplate", "inlay", m["plate"]["inlay"],
        np.column_stack([u / 1000 - fp["t"][0], h / 1000 - fp["t"][1], -w / 1000 - fp["t"][2]]), faces)

    # keycaps, in the design's order: top row first, left to right
    kp = m["keyPalette"]
    keys = sorted(((k.centroid.x, k.centroid.y) for k in f["keys"]), key=lambda c: (-round(c[1]), c[0]))
    used = set()
    for point, ks in zip(keys, m["keys"]):
        node, miss = nearest("Key_", point, off)
        assert miss < 2.0 and node not in used, (n, node, miss)
        used.add(node)
        body, ink = G.keycap(ks)
        cb, ci = (kp["ink"], kp["body"]) if ks.get("swap") else (kp["body"], kp["ink"])
        t = nodes[node]["t"]
        add(node, "cap", cb, face_down_to_node(arrays(body)[0], KEYCAP_TOP, t), arrays(body)[1])
        if ink:
            add(node, "mark", ci, face_down_to_node(arrays(ink)[0], KEYCAP_TOP, t), arrays(ink)[1])
    assert len(used) == len([k for k in nodes if k.startswith("Key_")]), (n, "unmatched keys")

    # knobs: red with the module's grey pattern and pointer
    kn = m.get("knob")
    pattern = kn.get("ref") if isinstance(kn, dict) and kn.get("sym") == "tile" else None
    knp = m["knobPalette"]
    for kind, prefix, pts in (("enc", "Enc_", [(p.x, p.y) for p in f["knobs"]]),
                              ("pot", "Pot_", [(p.centroid.x, p.centroid.y) for p in f["pots"]])):
        if not pts:
            continue
        body, ink = G.knob(kind, pattern)
        parts = G.load_parts(G.MODELS / "knobs" / ("encoder_knob.3mf" if kind == "enc" else "pot_knob.3mf"))
        turn = pointer_turn(parts["indicator"])
        for point in pts:
            node, miss = nearest(prefix, point, off)
            assert miss < 2.0, (n, node, miss)
            t = nodes[node]["t"]
            add(node, "knob", knp["body"], face_down_to_node(arrays(body)[0], KNOB_TOP, t, turn), arrays(body)[1])
            add(node, "pattern", knp["ink"], face_down_to_node(arrays(ink)[0], KNOB_TOP, t, turn), arrays(ink)[1])

    # fader handles: plain red with the grey line across the travel
    fpal = m["faderPalette"]
    for fd in f["faders"]:
        node, miss = nearest("Fader_", (fd.centroid.x, fd.centroid.y), off)
        assert miss < 3.0, (n, node, miss)
        body, line = G.fader()
        t = nodes[node]["t"]
        add(node, "handle", fpal["body"], face_down_to_node(arrays(body)[0], FADER_TOP, t), arrays(body)[1])
        add(node, "line", fpal["ink"], face_down_to_node(arrays(line)[0], FADER_TOP, t), arrays(line)[1])

    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / f"module-{n}.raw.glb"
    scene.export(path)
    print(f"Module {n}: offset {off.round(2).tolist()} mm, {len(scene.geometry)} meshes, {stats['tris']} triangles -> {path.name}", flush=True)


def main():
    all_nodes = json.loads(Path(ARGS[0]).read_text())
    for n in (ARGS[1:] or ["1", "2", "3", "4", "5"]):
        build(int(n), all_nodes[str(n)])


if __name__ == "__main__":
    main()
