"""Simpsons 5-module printed parts for the app's Modules 1–5.

Mix chosen by the user from the Simpsons Design Council Final:
  - Module 1: Couch (Channel 6 Saturday Matinee M1 — orange on purple, orange/black keys, TV hero)
  - Module 2: Kwik-E-Mart (Lard Lad · Snack Stops M2 — pink on brown, white/brown keys, pink/brown Donut knobs)
  - Module 3: Bart Blue & Yellow (Evergreen Opening M3 — white on sky, yellow/black keys & Skateboard pot knobs)
  - Module 4: Bottom Krusty Brown (Lard Lad · Snack Stops M4 — pink on brown, white/brown keys, pink/brown Krusty knobs)
  - Module 5: Nuclear Black & Green (Sector 7G M5 — yellow on black, green/black Radiation knobs & hazard faders)

Follows the exact same pipeline as scripts/tsukiyo/build.py: builds real 3D manifold printed parts
(faceplate inlay, flat-top keycaps, knurled encoder/pot knobs, flat-top fader handles) placed in
each control's node frame, writing pipeline/simpsons/module-N.raw.glb (compressed by pack.sh to
public/themes/simpsons/module-N.glb).

Run:  node scripts/tsukiyo/nodes.mjs 1 2 3 4 5 > pipeline/simpsons/nodes.json
      <venv>/bin/python scripts/simpsons/build.py pipeline/simpsons/nodes.json
      sh scripts/simpsons/pack.sh
"""
import json
import math
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEBSITE = HERE.parents[1]
REPO = WEBSITE.parent
GEN = Path(os.environ.get("GEN", str(REPO / "models" / "patterns" / "generators")))
COUNCIL = Path(os.environ.get("SIMPSONS_COUNCIL", str(REPO / "models" / "patterns" / "studio" / "simpsons-council")))
for p in (GEN, COUNCIL):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))
ARGS = sys.argv[1:]

import numpy as np
import trimesh
from shapely.affinity import rotate, scale
from shapely.geometry import Polygon

import caps as C
import caps_modules as CM
import gen_tsukiyo as G
import japanese as J
import mosaics as MO
import simpsons_lib as SL
import simpsons_render as SR

FINAL = json.loads((COUNCIL / "final-simpsons.json").read_text())
BY_NAME = {st["name"]: st for st in FINAL["styles"]}

# Exact 5-module mix requested by the user
SPEC = {
    "1": BY_NAME["Channel 6 Saturday Matinee"]["modules"]["1"],
    "2": BY_NAME["Lard Lad · Springfield Snack Stops"]["modules"]["2"],
    "3": BY_NAME["Evergreen Opening · Springfield Sky"]["modules"]["3"],
    "4": BY_NAME["Lard Lad · Springfield Snack Stops"]["modules"]["4"],
    "5": BY_NAME["Sector 7G · Safety Inspector"]["modules"]["5"],
}

RAW = WEBSITE / "pipeline" / "simpsons"

KEYCAP_TOP = 26.2
KNOB_TOP = 35.5
FADER_TOP = 32.1
INLAY_LIFT = 0.03


def arrays(part):
    if isinstance(part, trimesh.Trimesh):
        return np.asarray(part.vertices, float), np.asarray(part.faces)
    mesh = part.to_mesh()
    return np.asarray(mesh.vert_properties, float)[:, :3], np.asarray(mesh.tri_verts)


def face_down_to_node(verts, top, node_t, turn_deg=0.0, centre=(0.0, 0.0)):
    u, v = -(verts[:, 0] - centre[0]), verts[:, 1] - centre[1]
    a = math.radians(turn_deg)
    u, v = u * math.cos(a) - v * math.sin(a), u * math.sin(a) + v * math.cos(a)
    h = top - verts[:, 2]
    return np.column_stack([u / 1000, h / 1000 - node_t[1], -v / 1000])


def pointer_turn(indicator):
    v, _ = arrays(indicator)
    u, w = -v[:, 0].mean(), v[:, 1].mean()
    return 90.0 - math.degrees(math.atan2(w, u))


def fit_offset(f_points, app_points):
    off = np.zeros(2)
    for _ in range(3):
        pairs = [(p, app_points[np.argmin(np.linalg.norm(app_points - (p + off), axis=1))]) for p in f_points]
        off = np.median([a - p for p, a in pairs], axis=0)
    return off


def build_faceplate_inlay(n, m):
    mesh = trimesh.load(G.MODELS / "faceplates" / f"Module {n} Faceplate.stl")
    plate = G.to_manifold(mesh)
    art = G.mirror_x(SR.plate_art(m, n), 43.0)
    sec = mesh.section(plane_origin=[0, 0, G.DEPTH - 0.02], plane_normal=[0, 0, 1])
    polys = sorted((Polygon(r[:, :2]) for r in sec.discrete), key=lambda p: -p.area)
    solid = polys[0]
    for h in polys[1:]:
        solid = solid.difference(h)
    clipped = art.intersection(solid.buffer(-0.3))
    lost = art.area - clipped.area
    _, inlay = G.inlay_split(plate, J.clean(clipped, solid, 0.5))
    return inlay, lost


def build_keycap(ks):
    art = SR.key_art(ks)
    return G.inlay_split(G.keycap_blank(), G.mirror_x(art) if art is not None else None)


def build_knob(kind, spec):
    path = G.MODELS / "knobs" / ("encoder_knob.3mf" if kind == "enc" else "pot_knob.3mf")
    p = G.load_parts(path)
    blank = p["knob"] + p["indicator"]
    sym = spec.get("sym", "plain") if isinstance(spec, dict) else (spec or "plain")
    ref = spec.get("ref") if isinstance(spec, dict) else None

    area = CM.knob_area(C.ENC_TOP, CM.ENC_IND) if kind == "enc" else CM.knob_area(C.POT_TOP, MO.POT_IND)
    if sym == "crest" and ref:
        k_scale = 0.88 if kind == "enc" else 0.80
        art = C.cl(scale(SR.icon(ref), k_scale, k_scale, origin=(0, 0)).buffer(0.05), area, 0.25)
    elif sym == "tile" and ref:
        art = SR.tile(ref, area)
    else:
        art = None

    if kind == "pot" and art is not None and not art.is_empty:
        # pot_knob.3mf has its pointer at -y in STL space
        art = rotate(art, 180, origin=(0, 0))

    ink = p["indicator"]
    if art is not None and not art.is_empty:
        ink = ink + (G.extrude(G.mirror_x(art)) ^ blank)
    return blank - ink, ink


def build_fader(spec):
    p = G.load_parts(G.MODELS / "fader" / "Fader handle.3mf")
    sym = spec.get("sym", "plain") if isinstance(spec, dict) else (spec or "plain")
    if sym == "plain":
        return p["body"], p["accent"]
    blank = p["body"] + p["accent"]
    fad_area = C.FADER_TOP.buffer(-0.8).difference(CM.FADER_IND.buffer(J.GAP))
    if sym == "hazard":
        art = C.cl(SL.f_hazard(), fad_area, 0.3)
    elif sym == "sprinkles":
        art = C.cl(SL.f_sprinkles(), fad_area, 0.3)
    elif sym == "tile" and isinstance(spec, dict) and spec.get("ref"):
        art = SR.tile(spec["ref"], fad_area)
    else:
        art = None
    ink = p["accent"]
    if art is not None and not art.is_empty:
        ink = ink + (G.extrude(G.mirror_x(art)) ^ blank)
    return blank - ink, ink


def build(n, nodes):
    m = SPEC[str(n)]
    f = SR.face(n)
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

    f_pts = [(k.centroid.x, k.centroid.y) for k in f["keys"]] + [(p.x, p.y) for p in f["knobs"]] + \
            [(p.centroid.x, p.centroid.y) for p in f["pots"]] + [(fd.centroid.x, fd.centroid.y) for fd in f["faders"]]
    app_pts = np.array([[v["t"][0] * 1000, -v["t"][2] * 1000] for k, v in nodes.items() if not k.startswith("Layer_")])
    off = fit_offset(np.array(f_pts), app_pts)

    # 1. Faceplate scene inlay (the app colours Layer_Faceplate to the module's Simpsons base colour)
    inlay, lost = build_faceplate_inlay(n, m)
    fp = nodes["Layer_Faceplate"]
    plate_top = max(p["max"][1] for p in fp["prims"]) * 1000
    if inlay is not None:
        v, faces = arrays(inlay)
        u, w = 86.0 - v[:, 0] + off[0], v[:, 1] + off[1]
        h = plate_top + INLAY_LIFT - v[:, 2]
        add("Layer_Faceplate", "inlay", m["plate"]["inlay"],
            np.column_stack([u / 1000 - fp["t"][0], h / 1000 - fp["t"][1], -w / 1000 - fp["t"][2]]), faces)

    # 2. Printed flat-top keycaps (row-major: top row first, left to right)
    kp = m["keyPalette"]
    keys = sorted(((k.centroid.x, k.centroid.y) for k in f["keys"]), key=lambda c: (-round(c[1]), c[0]))
    used = set()
    for point, ks in zip(keys, m["keys"]):
        node, miss = nearest("Key_", point, off)
        assert miss < 2.0 and node not in used, (n, node, miss)
        used.add(node)
        body, ink = build_keycap(ks)
        cb, ci = (kp["ink"], kp["body"]) if ks.get("swap") else (kp["body"], kp["ink"])
        t = nodes[node]["t"]
        add(node, "cap", cb, face_down_to_node(arrays(body)[0], KEYCAP_TOP, t), arrays(body)[1])
        if ink:
            add(node, "mark", ci, face_down_to_node(arrays(ink)[0], KEYCAP_TOP, t), arrays(ink)[1])
    assert len(used) == len([k for k in nodes if k.startswith("Key_")]), (n, "unmatched keys")

    # 3. Printed knurled encoder & pot knobs (left to right, supporting per-knob icons)
    kn_raw = m.get("knob", {"sym": "plain"})
    kn_list = kn_raw if isinstance(kn_raw, list) else [kn_raw] * 4
    knp = m["knobPalette"]
    for kind, prefix, pts in (("enc", "Enc_", sorted(((p.x, p.y) for p in f["knobs"]), key=lambda c: c[0])),
                              ("pot", "Pot_", sorted(((p.centroid.x, p.centroid.y) for p in f["pots"]), key=lambda c: c[0]))):
        if not pts:
            continue
        parts = G.load_parts(G.MODELS / "knobs" / ("encoder_knob.3mf" if kind == "enc" else "pot_knob.3mf"))
        turn = pointer_turn(parts["indicator"])
        cache = {}
        for idx, point in enumerate(pts):
            spec = kn_list[idx % len(kn_list)]
            cache_key = json.dumps(spec, sort_keys=True)
            if cache_key not in cache:
                cache[cache_key] = build_knob(kind, spec)
            body, ink = cache[cache_key]
            node, miss = nearest(prefix, point, off)
            assert miss < 2.0, (n, node, miss)
            t = nodes[node]["t"]
            add(node, "knob", knp["body"], face_down_to_node(arrays(body)[0], KNOB_TOP, t, turn), arrays(body)[1])
            add(node, "pattern", knp["ink"], face_down_to_node(arrays(ink)[0], KNOB_TOP, t, turn), arrays(ink)[1])

    # 4. Printed flat-top fader handles (centre line + optional 3D hazard chevrons)
    fpal = m["faderPalette"]
    if f["faders"]:
        body, line = build_fader(m.get("fader", {"sym": "plain"}))
        for fd in f["faders"]:
            node, miss = nearest("Fader_", (fd.centroid.x, fd.centroid.y), off)
            assert miss < 3.0, (n, node, miss)
            t = nodes[node]["t"]
            add(node, "handle", fpal["body"], face_down_to_node(arrays(body)[0], FADER_TOP, t), arrays(body)[1])
            add(node, "line", fpal["ink"], face_down_to_node(arrays(line)[0], FADER_TOP, t), arrays(line)[1])

    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / f"module-{n}.raw.glb"
    scene.export(path)
    print(f"Module {n}: offset {off.round(2).tolist()} mm, lost {lost:.2f} mm², {len(scene.geometry)} meshes, {stats['tris']} triangles -> {path.name}", flush=True)


def main():
    all_nodes = json.loads(Path(ARGS[0]).read_text())
    for n in (ARGS[1:] or ["1", "2", "3", "4", "5"]):
        build(int(n), all_nodes[str(n)])


if __name__ == "__main__":
    main()
