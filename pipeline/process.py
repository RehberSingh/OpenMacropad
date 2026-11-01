#!/usr/bin/env python3
"""
Blender headless script to process FBX -> GLB with pivots, merging, materials.

Run:
  blender --background --python pipeline/process.py -- "<ModelName>" [--no-preview]

Fixes vs the first pipeline pass:
  * FBX is imported in its native scale (already metres). The previous 0.01
    global scale made the whole board ~1 mm wide.
  * Interactive parts are renamed to the uniform schema (Key_01, Enc_01,
    Pot_01, Fader_01) so the web viewer can address them exactly.
  * Mesh objects are unparented and have rotation/scale applied, so glTF
    nodes have clean transforms and origins stay on their pivots.
  * The assembly (authored -Y up) is rotated into Blender's +Z up before
    export; the glTF exporter then produces the required +Y-up GLB.
  * A public JSON with the exact interactive node names is written next to
    the GLB, so the viewer never has to guess with regexes.
  * Preview camera actually points at the model.
"""

import bpy
import bmesh
import json
import math
import os
import random
import re
import struct
import sys
import tempfile
import zlib
from collections import defaultdict
from mathutils import Matrix, Vector

PREFIXES = {
    "key": "Key",
    "button": "Btn",
    "encoder": "Enc",
    "pot": "Pot",
    "fader": "Fader",
}


def get_args():
    argv = sys.argv
    if "--" not in argv:
        return []
    return argv[argv.index("--") + 1:]


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)


def import_fbx(fbx_path):
    # global_scale=1.0 is correct: the FBX already resolves to ~92 x 107 mm,
    # which matches the confirmed 85 x 100 mm PCB plus its margin.
    bpy.ops.import_scene.fbx(
        filepath=fbx_path,
        use_manual_orientation=False,
        global_scale=1.0,
        bake_space_transform=True,
        use_custom_normals=True,
        ignore_leaf_bones=True,
    )


def load_json(path):
    with open(path) as f:
        return json.load(f)


def get_object_path(obj):
    path = obj.name
    parent = obj.parent
    while parent:
        path = f"{parent.name}/{path}"
        parent = parent.parent
    return path


def world_bbox_from_corners(obj):
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    return bbox_from_points(corners)


def world_bbox_from_verts(obj):
    mw = obj.matrix_world
    verts = obj.data.vertices if (obj.type == "MESH" and obj.data) else []
    if not verts:
        return world_bbox_from_corners(obj)
    return bbox_from_points([mw @ v.co for v in verts])


def bbox_from_points(points):
    xs = [p.x for p in points]
    ys = [p.y for p in points]
    zs = [p.z for p in points]
    return {
        "min": [min(xs), min(ys), min(zs)],
        "max": [max(xs), max(ys), max(zs)],
        "size": [max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)],
    }


def bbox_center(bbox):
    return Vector(
        [
            (bbox["min"][0] + bbox["max"][0]) / 2,
            (bbox["min"][1] + bbox["max"][1]) / 2,
            (bbox["min"][2] + bbox["max"][2]) / 2,
        ]
    )


def find_nodes_by_pattern(root_objects, pattern):
    """Find all mesh nodes matching regex in their name or full ancestor path."""
    compiled = re.compile(pattern)
    matches = []

    def search(obj, path=""):
        current_path = f"{path}/{obj.name}" if path else obj.name
        if obj.type == "MESH" and (
            compiled.search(obj.name) or compiled.search(current_path)
        ):
            matches.append(obj)
        for child in obj.children:
            search(child, current_path)

    for obj in root_objects:
        search(obj)
    return matches


def find_attached_meshes(obj, attach):
    """Find sibling meshes (e.g. a fader handle) that must move with obj."""
    parent_pattern = re.compile(attach["parent"])
    mesh_pattern = re.compile(attach["match"])

    ancestor = obj.parent
    while ancestor and not parent_pattern.search(ancestor.name):
        ancestor = ancestor.parent
    if ancestor is None:
        raise RuntimeError(
            f'Could not find attach parent "{attach["parent"]}" for {obj.name}'
        )

    extras = []

    def search(node):
        if (
            node.type == "MESH"
            and node is not obj
            and mesh_pattern.search(node.name)
        ):
            extras.append(node)
        for child in node.children:
            search(child)

    search(ancestor)
    return extras


def join_meshes(target, extras):
    """Join extra meshes into target while preserving world-space geometry."""
    if not extras:
        return target
    make_single_user([target, *extras], materials=False)
    bpy.ops.object.select_all(action="DESELECT")
    target.select_set(True)
    for obj in extras:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
    return target


def set_origin_to_pivot(obj, pivot_type):
    """Move the object origin to the requested pivot without moving geometry."""
    bbox = world_bbox_from_corners(obj)
    mn, mx = bbox["min"], bbox["max"]
    cx = (mn[0] + mx[0]) / 2
    cy = (mn[1] + mx[1]) / 2
    cz = (mn[2] + mx[2]) / 2

    if pivot_type == "bbox_bottom_center":  # Y-up: centre XZ, min Y
        pivot_world = Vector([cx, mn[1], cz])
    elif pivot_type == "bbox_top_center":  # Y-up: centre XZ, max Y
        pivot_world = Vector([cx, mx[1], cz])
    elif pivot_type == "bbox_center":  # centre of all three axes
        pivot_world = Vector([cx, cy, cz])
    elif pivot_type == "bbox_center_xy":  # legacy Z-up name
        pivot_world = Vector([cx, cy, mn[2]])
    else:
        print(f"  WARNING: unknown pivot {pivot_type}, using bbox centre")
        pivot_world = Vector([cx, cy, cz])

    pivot_local = obj.matrix_world.inverted() @ pivot_world
    world_mat = obj.matrix_world.copy()

    for vert in obj.data.vertices:
        vert.co -= pivot_local

    obj.matrix_world = world_mat @ Matrix.Translation(pivot_local)
    obj.data.update()
    bpy.context.view_layer.update()
    return pivot_world


def classify_explode_layer(obj):
    path = get_object_path(obj)
    if "Base Case" in path:
        return "Layer_BaseCase"
    if "Faceplate" in path:
        return "Layer_Faceplate"
    if "Macropad_PCB" in path:
        return "Layer_PCB"
    return "Layer_Switches"


def style_pcb_gold_holes(obj, materials_config, cache):
    """Assign Gold ENIG material to internal plated through-hole barrels on the PCB."""
    if obj.type != "MESH" or not obj.data:
        return
    gold_cfg = materials_config["material_map"].get("PCB_Gold")
    if not gold_cfg:
        return
    gold_mat = get_pbr_material(cache, "PCB_Gold", gold_cfg["pbr"])
    mesh = obj.data
    if gold_mat not in list(mesh.materials):
        mesh.materials.append(gold_mat)
    gold_idx = list(mesh.materials).index(gold_mat)

    mw = obj.matrix_world
    rot = mw.to_3x3()
    for poly in mesh.polygons:
        n = (rot @ poly.normal).normalized()
        if abs(n.y) < 0.45:
            pts = [mw @ mesh.vertices[vi].co for vi in poly.vertices]
            cx = sum(p.x for p in pts) / len(pts)
            cz = sum(p.z for p in pts) / len(pts)
            # Inner plated through-holes (exclude outer board perimeter edges)
            if 0.0015 < cx < 0.0835 and 0.0015 < cz < 0.0985:
                poly.material_index = gold_idx


def merge_by_material(objects, name_prefix, by_explode_layer=False):
    """Merge static meshes into as few objects as possible, grouped by material (and layer)."""
    groups = {}
    for obj in objects:
        if obj.type != "MESH" or not obj.data:
            continue
        mats = tuple(obj.data.materials) if obj.data.materials else (None,)
        layer_role = obj.get("explode_layer") if by_explode_layer else None
        groups.setdefault((layer_role, mats), []).append(obj)

    merged = []
    role_counts = defaultdict(int)
    for i, ((layer_role, mats), objs) in enumerate(groups.items()):
        if len(objs) == 1:
            joined = objs[0]
        else:
            bpy.ops.object.select_all(action="DESELECT")
            for o in objs:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objs[0]
            bpy.ops.object.join()
            joined = bpy.context.active_object

        if by_explode_layer and layer_role:
            role_counts[layer_role] += 1
            suffix = (
                f"_{role_counts[layer_role]}"
                if layer_role == "Layer_Switches"
                else ""
            )
            new_name = f"{layer_role}{suffix}"
            joined.name = new_name
            if joined.data:
                joined.data.name = f"{new_name}_mesh"
        elif len(objs) > 1:
            joined.name = f"{name_prefix}_merged_{i}"

        merged.append(joined)

    return merged


def _write_png_rgb(path, width, height, rgb_bytes):
    """Write an 8-bit RGB PNG file using pure Python stdlib."""
    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb_bytes[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 9)
    with open(path, "wb") as f:
        f.write(
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", idat)
            + chunk(b"IEND", b"")
        )


def generate_matte_ivory_textures():
    """Generate seamless tileable Matte Ivory PLA Albedo + Normal Map PNGs."""
    tex_dir = os.path.join(tempfile.gettempdir(), "macropad_textures")
    os.makedirs(tex_dir, exist_ok=True)
    albedo_path = os.path.join(tex_dir, "bambu_matte_ivory_albedo.png")
    normal_path = os.path.join(tex_dir, "bambu_matte_ivory_normal.png")

    w = h = 256
    rng = random.Random(101)

    # Create a periodic 2D heightfield combining fine matte PLA mineral grain
    # with subtle multi-scale isotropic surface texture.
    raw_grid = [[rng.gauss(0.0, 1.0) for _ in range(w)] for _ in range(h)]
    # 3x3 + 5x5 periodic box-filtered layers for realistic matte micro-topography
    height_map = [[0.0] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            fine = raw_grid[y][x]
            med = 0.0
            for dy in (-1, 0, 1):
                row = raw_grid[(y + dy) % h]
                for dx in (-1, 0, 1):
                    med += row[(x + dx) % w]
            med /= 9.0
            height_map[y][x] = 0.55 * fine + 0.45 * med

    # Warm soft Bambu Matte Ivory White in sRGB (~ #F2EEE5 -> 242, 238, 229)
    base_rgb = (242.0, 238.0, 229.0)
    albedo_bytes = bytearray(w * h * 3)
    normal_bytes = bytearray(w * h * 3)
    bump_scale = 2.8

    for y in range(h):
        y_prev = (y - 1) % h
        y_next = (y + 1) % h
        for x in range(w):
            x_prev = (x - 1) % w
            x_next = (x + 1) % w
            val = height_map[y][x]

            # Subtle matte grain variation (+/- 6 sRGB levels)
            grain = val * 5.5
            r = max(0, min(255, int(round(base_rgb[0] + grain))))
            g = max(0, min(255, int(round(base_rgb[1] + grain * 0.96))))
            b = max(0, min(255, int(round(base_rgb[2] + grain * 0.90))))
            idx = (y * w + x) * 3
            albedo_bytes[idx] = r
            albedo_bytes[idx + 1] = g
            albedo_bytes[idx + 2] = b

            # Central differences on periodic heightfield for tangent-space normal
            dh_dx = (height_map[y][x_next] - height_map[y][x_prev]) * 0.5 * bump_scale
            dh_dy = (height_map[y_next][x] - height_map[y_prev][x]) * 0.5 * bump_scale
            nx, ny, nz = -dh_dx, -dh_dy, 1.0
            inv_len = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            nx *= inv_len
            ny *= inv_len
            nz *= inv_len

            normal_bytes[idx] = max(0, min(255, int(round((nx * 0.5 + 0.5) * 255.0))))
            normal_bytes[idx + 1] = max(0, min(255, int(round((ny * 0.5 + 0.5) * 255.0))))
            normal_bytes[idx + 2] = max(0, min(255, int(round((nz * 0.5 + 0.5) * 255.0))))

    _write_png_rgb(albedo_path, w, h, albedo_bytes)
    _write_png_rgb(normal_path, w, h, normal_bytes)
    return albedo_path, normal_path


def get_pbr_material(cache, key, pbr, use_matte_texture=False):
    cache_key = (key, bool(use_matte_texture and pbr.get("matte_texture")))
    if cache_key in cache:
        return cache[cache_key]
    mat = bpy.data.materials.new(name=pbr.get("name", key))
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (400, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)

    alpha = float(pbr.get("alpha", 1.0))
    if "baseColor" in pbr:
        bsdf.inputs["Base Color"].default_value = (*pbr["baseColor"], 1.0)
        mat.diffuse_color = (*pbr["baseColor"], alpha)
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 1.0:
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    if "metalness" in pbr:
        bsdf.inputs["Metallic"].default_value = pbr["metalness"]
        mat.metallic = pbr["metalness"]
    if "roughness" in pbr:
        bsdf.inputs["Roughness"].default_value = pbr["roughness"]
        mat.roughness = pbr["roughness"]
    if "specular" in pbr and "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = pbr["specular"]

    if use_matte_texture and pbr.get("matte_texture"):
        albedo_path, normal_path = generate_matte_ivory_textures()

        albedo_img = bpy.data.images.load(albedo_path, check_existing=True)
        albedo_tex = nodes.new("ShaderNodeTexImage")
        albedo_tex.location = (-500, 200)
        albedo_tex.image = albedo_img
        links.new(albedo_tex.outputs["Color"], bsdf.inputs["Base Color"])
        nodes.active = albedo_tex

        normal_img = bpy.data.images.load(normal_path, check_existing=True)
        normal_img.colorspace_settings.name = "Non-Color"
        normal_tex = nodes.new("ShaderNodeTexImage")
        normal_tex.location = (-500, -150)
        normal_tex.image = normal_img

        normal_map_node = nodes.new("ShaderNodeNormalMap")
        normal_map_node.location = (-220, -150)
        normal_map_node.inputs["Strength"].default_value = 0.28
        links.new(normal_tex.outputs["Color"], normal_map_node.inputs["Color"])
        links.new(normal_map_node.outputs["Normal"], bsdf.inputs["Normal"])

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    cache[cache_key] = mat
    return mat


def resolve_node_override(obj, materials_config):
    """Return the forced material key for a node, or None."""
    name = obj.name
    path = get_object_path(obj)

    # MX switch stems: Blue for top 2 rows, Purple for bottom 2 rows.
    # In FBX coordinates before orientation flip:
    # Rows 1 & 2 (bottom): Z ≈ 13mm & 32mm (< 41.5mm)
    # Rows 3 & 4 (top): Z ≈ 51mm & 70mm (> 41.5mm)
    if re.search(r"^Stem(\.\d+)?$", name):
        z = obj.matrix_world.translation.z
        return "Stem_Blue" if z > 0.0415 else "Stem_Purple"

    for override in materials_config.get("node_overrides", []):
        pattern = re.compile(override["match"])
        if pattern.search(name) or pattern.search(path):
            return override["material"]
    return None


def force_material(obj, material):
    """Replace every material slot on obj with a single material."""
    if obj.type != "MESH" or not obj.data:
        return
    obj.data.materials.clear()
    obj.data.materials.append(material)
    for poly in obj.data.polygons:
        poly.material_index = 0


def apply_materials(
    obj, materials_config, cache, force_key=None, use_matte_texture=False
):
    if obj.type != "MESH" or not obj.data:
        return

    if force_key:
        config = materials_config["material_map"].get(force_key)
        if config is None:
            raise RuntimeError(f'Unknown material role "{force_key}"')
        force_material(
            obj,
            get_pbr_material(
                cache, force_key, config["pbr"], use_matte_texture=use_matte_texture
            ),
        )
        return

    new_mats = []
    for mat in obj.data.materials:
        if not mat:
            new_mats.append(None)
            continue

        key = None
        for map_key, config in materials_config["material_map"].items():
            if any(pattern in mat.name for pattern in config["match"]):
                key = map_key
                break

        if key is None:
            slots = [m.name if m else None for m in obj.data.materials]
            print(f"  WARNING: unmapped material {mat.name!r} on {obj.name} slots={slots}")
            pbr = materials_config["default"]["pbr"]
            new_mats.append(
                get_pbr_material(
                    cache, "Default", pbr, use_matte_texture=use_matte_texture
                )
            )
        else:
            pbr = materials_config["material_map"][key]["pbr"]
            new_mats.append(
                get_pbr_material(
                    cache, key, pbr, use_matte_texture=use_matte_texture
                )
            )

    if not new_mats:
        return

    used_indices = sorted(
        {
            poly.material_index
            for poly in obj.data.polygons
            if 0 <= poly.material_index < len(new_mats)
            and new_mats[poly.material_index] is not None
        }
    )
    if not used_indices and new_mats[0] is not None:
        used_indices = [0]

    remap = {}
    compact_mats = []
    for old_idx in used_indices:
        mat = new_mats[old_idx]
        if mat not in compact_mats:
            compact_mats.append(mat)
        remap[old_idx] = compact_mats.index(mat)

    poly_indices = [remap.get(poly.material_index, 0) for poly in obj.data.polygons]
    obj.data.materials.clear()
    for mat in compact_mats:
        obj.data.materials.append(mat)
    for poly, new_idx in zip(obj.data.polygons, poly_indices):
        poly.material_index = new_idx


def _save_loop_custom_normals(obj):
    """Record per-polygon loop custom normals keyed by world vertex coordinates."""
    mesh = obj.data
    mw = obj.matrix_world
    saved = {}
    for poly in mesh.polygons:
        key = tuple(
            round((mw @ mesh.vertices[vi].co)[i], 6)
            for vi in poly.vertices
            for i in range(3)
        )
        saved[key] = [Vector(mesh.corner_normals[li].vector) for li in poly.loop_indices]
    return saved


def _restore_loop_custom_normals(obj, saved):
    """Restore per-polygon loop custom normals after bmesh edits."""
    mesh = obj.data
    mw = obj.matrix_world
    new_normals = []
    for poly in mesh.polygons:
        key = tuple(
            round((mw @ mesh.vertices[vi].co)[i], 6)
            for vi in poly.vertices
            for i in range(3)
        )
        if key in saved:
            new_normals.extend(saved[key])
        else:
            for _ in poly.loop_indices:
                new_normals.append(Vector(poly.normal))
    mesh.normals_split_custom_set(new_normals)


def flatten_case_rj45_cutouts(obj):
    """Remove the RJ45 cutout walls on Base Case and cap the bottom/inner planes flat."""
    if obj.type != "MESH" or not obj.data:
        return
    saved_normals = _save_loop_custom_normals(obj)
    mesh = obj.data
    mw = obj.matrix_world

    bm = bmesh.new()
    bm.from_mesh(mesh)
    to_del = []
    for f in bm.faces:
        pts = [mw @ v.co for v in f.verts]
        if all(0.042 <= p.x <= 0.0805 and 0.0795 <= p.z <= 0.0975 for p in pts):
            to_del.append(f)

    if not to_del:
        bm.free()
        return

    bmesh.ops.delete(bm, geom=to_del, context="FACES")

    b_edges_outer = [
        e
        for e in bm.edges
        if e.is_boundary and all(abs((mw @ v.co).y) < 1e-4 for v in e.verts)
    ]
    if b_edges_outer:
        bmesh.ops.triangle_fill(bm, use_beauty=True, edges=b_edges_outer)

    b_edges_inner = [
        e
        for e in bm.edges
        if e.is_boundary
        and all(abs((mw @ v.co).y - (-0.0025)) < 1e-4 for v in e.verts)
    ]
    if b_edges_inner:
        bmesh.ops.triangle_fill(bm, use_beauty=True, edges=b_edges_inner)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    _restore_loop_custom_normals(obj, saved_normals)
    print(f"  Flattened RJ45 cutouts on {obj.name} (removed {len(to_del)} cutout faces)")


def trim_switch_lower_housing(obj, y_threshold=-0.0086, cap_holes=True):
    """Remove hidden underside/PCB pegs of LowerHalf below the solid switch floor and cap the bottom flat."""
    if obj.type != "MESH" or not obj.data:
        return 0
    saved_normals = _save_loop_custom_normals(obj)
    mesh = obj.data
    mw = obj.matrix_world

    bm = bmesh.new()
    bm.from_mesh(mesh)
    before_count = len(bm.faces)
    to_del = [
        f
        for f in bm.faces
        if min((mw @ v.co).y for v in f.verts) > y_threshold
    ]
    if not to_del:
        bm.free()
        return 0

    bmesh.ops.delete(bm, geom=to_del, context="FACES")

    if cap_holes:
        b_edges = [e for e in bm.edges if e.is_boundary]
        if b_edges:
            bmesh.ops.holes_fill(bm, edges=b_edges, sides=0)
            rem_edges = [e for e in bm.edges if e.is_boundary]
            if rem_edges:
                bmesh.ops.triangle_fill(bm, use_beauty=True, edges=rem_edges)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    _restore_loop_custom_normals(obj, saved_normals)
    return before_count - len(mesh.polygons)


def strip_uv_layers(meshes):
    """Remove UV maps from meshes that do not use textured materials."""
    for obj in meshes:
        if obj.type != "MESH" or not obj.data:
            continue
        while obj.data.uv_layers:
            obj.data.uv_layers.remove(obj.data.uv_layers[0])


def assign_box_uvs(obj, scale=80.0):
    """Assign uniform world-space box-projected UVs to obj (in Blender Z-up meters)."""
    if obj.type != "MESH" or not obj.data:
        return
    mesh = obj.data
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    uv_layer = mesh.uv_layers.new(name="UVMap")
    uv_data = uv_layer.data
    mw = obj.matrix_world
    rot = mw.to_3x3()

    for poly in mesh.polygons:
        n = (rot @ poly.normal).normalized()
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            p = mw @ mesh.vertices[vi].co
            if az >= ax and az >= ay:
                u, v = p.x * scale, p.y * scale
            elif ay >= ax:
                u, v = p.x * scale, p.z * scale
            else:
                u, v = p.y * scale, p.z * scale
            uv_data[li].uv = (u, v)


def decimate_object(obj, ratio=0.3, min_tris=500):
    if obj.type != "MESH" or not obj.data:
        return
    tri_count = len(obj.data.polygons)
    if tri_count <= min_tris:
        return
    target = max(int(tri_count * ratio), min_tris)
    mod = obj.modifiers.new(name="Decimate", type="DECIMATE")
    mod.ratio = target / tri_count
    mod.use_collapse_triangulate = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def rename_interactive(obj, ptype, counters):
    prefix = PREFIXES.get(ptype, "Part")
    counters[ptype] += 1
    new_name = f"{prefix}_{counters[ptype]:02d}"
    original_name = obj.name
    original_path = get_object_path(obj)

    obj.name = new_name
    if obj.data:
        obj.data.name = f"{new_name}_mesh"
    obj["original_name"] = original_name
    obj["original_path"] = original_path
    obj["interactive_type"] = ptype
    return new_name, original_name, original_path


def make_single_user(meshes, materials=True):
    """Give every object its own mesh datablock (keycaps are linked duplicates)."""
    if not meshes:
        return
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.make_single_user(
        object=True, obdata=True, material=materials, animation=False
    )
    bpy.context.view_layer.update()


def unparent_meshes(meshes):
    """Remove empty-parent transforms while keeping world transforms."""
    for obj in meshes:
        mw = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = mw


def apply_rotation_and_scale(meshes):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    # Interactive keycaps are instances of one mesh; isolate users so each
    # object can be transformed independently without 10x node scales.
    bpy.ops.object.transform_apply(
        location=False, rotation=True, scale=True, isolate_users=True
    )
    bpy.context.view_layer.update()


def rotate_to_blender_z_up(meshes):
    """Assembly is authored with -Y up; rotate so +Z is up in Blender."""
    rotation = Matrix.Rotation(-math.pi / 2, 4, "X")
    for obj in meshes:
        obj.matrix_world = rotation @ obj.matrix_world
    bpy.context.view_layer.update()


def mesh_triangle_count(obj):
    if obj.type != "MESH" or not obj.data:
        return 0
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    count = len(bm.faces)
    bm.free()
    return count


def scene_bbox(meshes):
    points = []
    for obj in meshes:
        mw = obj.matrix_world
        points.extend(mw @ Vector(c) for c in obj.bound_box)
    return bbox_from_points(points)


def gltf_point(p):
    """Blender Z-up world -> glTF Y-up world."""
    return [p[0], p[2], -p[1]]


def main():
    args = get_args()
    if not args:
        print('Usage: blender --background --python pipeline/process.py -- "<ModelName>" [--no-preview]')
        sys.exit(1)

    model_name = args[0]
    render_preview_enabled = "--no-preview" not in args
    fbx_path = f"Models/{model_name}.fbx"
    if not os.path.exists(fbx_path):
        print(f"FBX not found: {fbx_path}")
        sys.exit(1)

    print(f"Processing: {model_name}")
    clear_scene()
    import_fbx(fbx_path)

    part_table = load_json(f"pipeline/parts/{model_name}.json")
    material_map = load_json("pipeline/materials.json")
    if "material_map" not in material_map:
        material_map = {"material_map": material_map.get("materials", {}), "default": {"pbr": {"baseColor": [0.5, 0.5, 0.5], "metalness": 0.0, "roughness": 0.5}}}

    root_objects = [obj for obj in bpy.data.objects if obj.parent is None]

    all_meshes = []

    def collect(obj):
        if obj.type == "MESH":
            all_meshes.append(obj)
        for child in obj.children:
            collect(child)

    for obj in root_objects:
        collect(obj)

    print(f"  Mesh objects imported: {len(all_meshes)}")
    before = scene_bbox(all_meshes)
    print(f"  Imported bbox size (m): {[round(v, 5) for v in before['size']]}")

    # ---- Interactive parts -------------------------------------------------
    interactive_blender = []
    interactive_manifest = []
    counters = defaultdict(int)
    material_cache = {}
    interactive_material = material_map.get("interactive_material")

    for part_def in part_table["parts"]:
        pattern = part_def["match"]
        ptype = part_def["type"]
        pivot = part_def["pivot"]
        motion = part_def.get("motion", {})

        matches = find_nodes_by_pattern(root_objects, pattern)
        if not matches:
            raise RuntimeError(f'No nodes matched interactive pattern "{pattern}"')
        print(f"  {ptype}: {len(matches)} match(es) for {pattern}")

        # Keycaps/knobs are linked duplicates sharing mesh data. Give every
        # match its own datablock BEFORE editing vertices for pivots.
        make_single_user(matches)
        for obj in matches:
            apply_materials(
                obj, material_map, material_cache, force_key=interactive_material
            )

        # Some controls are modelled as several components (e.g. a fader cap
        # plus its slider handle). Join those siblings so the whole control
        # moves together instead of leaving parts behind.
        attach = part_def.get("attach")
        if attach:
            for obj in matches:
                extras = find_attached_meshes(obj, attach)
                if not extras:
                    raise RuntimeError(
                        f'No attached meshes matched "{attach["match"]}" for {obj.name}'
                    )
                make_single_user(extras)
                for extra in extras:
                    override_key = resolve_node_override(extra, material_map)
                    if override_key == "Stem_Blue":
                        obj["switch_variant"] = "blue"
                        obj["switch_feel"] = "clicky"
                        obj["switch_label"] = "Outemu Blue (Clicky)"
                    elif override_key == "Stem_Purple":
                        obj["switch_variant"] = "purple"
                        obj["switch_feel"] = "tactile"
                        obj["switch_label"] = "Outemu Purple (Tactile)"
                    apply_materials(
                        extra,
                        material_map,
                        material_cache,
                        force_key=override_key,
                    )
                joined_names = ", ".join(extra.name for extra in extras)
                join_meshes(obj, extras)
                print(f"    attached {joined_names} -> {obj.name}")

        # Deterministic IDs: rows along Z, columns along X.
        matches.sort(key=lambda o: (round(bbox_center(world_bbox_from_corners(o)).z, 4),
                                    round(bbox_center(world_bbox_from_corners(o)).x, 4)))

        for obj in matches:
            pivot_world = set_origin_to_pivot(obj, pivot)
            name, original_name, original_path = rename_interactive(obj, ptype, counters)
            obj["motion"] = motion
            interactive_blender.append(obj)
            manifest_item = {
                "name": name,
                "original_name": original_name,
                "path": original_path,
                "type": ptype,
                "pivot": pivot,
                "pivot_blender_z_up": list(pivot_world),
                "motion": motion,
                "triangles": mesh_triangle_count(obj),
            }
            if "switch_variant" in obj:
                manifest_item["switchVariant"] = obj["switch_variant"]
                manifest_item["switchFeel"] = obj["switch_feel"]
                manifest_item["switchLabel"] = obj["switch_label"]
            interactive_manifest.append(manifest_item)

    # ---- Static parts ------------------------------------------------------
    static_config = part_table.get("static", {})
    use_matte_texture = bool(static_config.get("matte_case_texture", False))
    decimate_static = bool(static_config.get("decimate_static", True))
    explode_layers = bool(static_config.get("explode_layers", False))
    exclude_patterns = [
        re.compile(pat) for pat in static_config.get("exclude_nodes", [])
    ]

    interactive_set = set(interactive_blender)
    static_objects = [
        obj
        for obj in bpy.data.objects
        if obj.type == "MESH" and obj not in interactive_set
    ]
    print(f"  Static meshes before filtering: {len(static_objects)}")

    if exclude_patterns:
        kept_static = []
        removed_objs = 0
        removed_tris = 0
        for obj in static_objects:
            path = get_object_path(obj)
            if any(p.search(obj.name) or p.search(path) for p in exclude_patterns):
                removed_objs += 1
                removed_tris += len(obj.data.polygons) if obj.data else 0
                bpy.data.objects.remove(obj, do_unlink=True)
            else:
                kept_static.append(obj)
        static_objects = kept_static
        print(
            f"  Removed {removed_objs} hidden/excluded objects ({removed_tris} polys); "
            f"{len(static_objects)} static meshes remain"
        )

    # Static switch parts are linked duplicates that share mesh datablocks.
    # Make them independent before editing material slots or geometry.
    make_single_user(static_objects)

    if static_config.get("flatten_case_back"):
        for obj in static_objects:
            if "Base Case" in get_object_path(obj):
                flatten_case_rj45_cutouts(obj)

    if static_config.get("trim_hidden_switch_bottom"):
        trimmed_total = 0
        for obj in static_objects:
            path = get_object_path(obj)
            if (
                re.search(r"^LowerHalf(\.\d+)?$", obj.name)
                or "Encoder v11" in path
                or "Potentiometer v5" in path
            ):
                trimmed_total += trim_switch_lower_housing(obj, y_threshold=-0.0086, cap_holes=True)
            elif "Main Housing" in obj.name and "Fader v8" in path:
                trimmed_total += trim_switch_lower_housing(obj, y_threshold=-0.0082, cap_holes=True)
        if trimmed_total:
            print(f"  Trimmed {trimmed_total} hidden lower switch/control faces")

    # Materials must be resolved BEFORE merging: interactive controls and
    # switch housings are separate source objects that may share a material
    # with unrelated parts (e.g. white RJ45 plastic and a white switch top).
    for obj in static_objects:
        if explode_layers:
            obj["explode_layer"] = classify_explode_layer(obj)
        apply_materials(
            obj,
            material_map,
            material_cache,
            force_key=resolve_node_override(obj, material_map),
            use_matte_texture=use_matte_texture,
        )
        if explode_layers and obj.get("explode_layer") == "Layer_PCB":
            style_pcb_gold_holes(obj, material_map, material_cache)

    merged_static = merge_by_material(
        static_objects,
        model_name.replace(" ", "_"),
        by_explode_layer=explode_layers,
    )
    print(f"  Static meshes after merge: {len(merged_static)}")

    if decimate_static:
        for obj in merged_static:
            # Never decimate the exterior case/faceplate: it is only ~6-7k tris
            # and decimating it corrupts the CAD split normals on the top surface.
            mat_names = {m.name for m in obj.data.materials if m}
            if "Bambu Matte Ivory White (PLA)" in mat_names:
                continue
            # Static switch internals dominate the triangle count and are hidden;
            # 20% keeps every visible surface while meeting the 500k budget.
            decimate_object(obj, ratio=0.2, min_tris=500)

    # ---- Clean transforms --------------------------------------------------
    final_meshes = interactive_blender + merged_static
    make_single_user(final_meshes, materials=False)
    strip_uv_layers(final_meshes)
    unparent_meshes(final_meshes)
    apply_rotation_and_scale(final_meshes)

    # Flip the assembly from -Y up to Blender +Z up, then export +Y-up glTF.
    rotate_to_blender_z_up(final_meshes)
    apply_rotation_and_scale(final_meshes)

    if use_matte_texture:
        for obj in merged_static:
            mat_names = {m.name for m in obj.data.materials if m}
            if "Bambu Matte Ivory White (PLA)" in mat_names:
                assign_box_uvs(obj, scale=80.0)
                print(f"  Assigned box-projected matte UVs to {obj.name}")

    # Re-read bounds after the rotation.
    after = scene_bbox(final_meshes)
    max_dim = max(after["size"])
    print(f"  Final bbox (Blender Z-up, m): {[round(v, 5) for v in after['size']]}")
    if not (0.03 <= max_dim <= 0.4):
        raise RuntimeError(f"Model size looks wrong ({max_dim:.4f} m); expected a handheld macropad")

    # Record final pivots/bboxes in glTF coordinates for documentation.
    for entry in interactive_manifest:
        obj = next(o for o in interactive_blender if o.name == entry["name"])
        pivot = obj.location
        bbox = world_bbox_from_verts(obj)
        entry["pivot_gltf"] = gltf_point([pivot.x, pivot.y, pivot.z])
        entry["bbox_gltf"] = {
            "min": gltf_point(bbox["min"]),
            "max": gltf_point(bbox["max"]),
            "size": [bbox["size"][0], bbox["size"][2], bbox["size"][1]],
        }

    # ---- Export GLB --------------------------------------------------------
    os.makedirs("public/models", exist_ok=True)
    glb_path = f"public/models/{model_name}.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for obj in final_meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = final_meshes[0]
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_normals=True,
        export_tangents=False,
        export_texcoords=use_matte_texture,
        export_animations=False,
        export_extras=True,
    )
    print(f"  Exported: {glb_path}")

    # ---- Manifests / public part data -------------------------------------
    os.makedirs("reports", exist_ok=True)
    manifest = {
        "model": model_name,
        "source": fbx_path,
        "sourceUnits": "cm",
        "sceneUnits": "m",
        "upAxis": "+Y",
        "importScale": 1.0,
        "interactive_parts": interactive_manifest,
        "static_parts": [
            {
                "name": obj.name,
                "triangles": mesh_triangle_count(obj),
                "materials": [m.name for m in obj.data.materials if m],
            }
            for obj in merged_static
        ],
        "bbox_blender_z_up": after,
    }
    with open(f"reports/{model_name}.manifest.json", "w") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")

    public_parts = []
    seen_types = set()
    for entry in interactive_manifest:
        if entry["type"] in seen_types:
            continue
        seen_types.add(entry["type"])
        public_parts.append({
            "match": f'^{PREFIXES[entry["type"]]}_',
            "type": entry["type"],
            "pivot": entry["pivot"],
            "motion": entry["motion"],
        })

    public_data = {
        "model": model_name,
        "sourceUnits": "m",
        "upAxis": "+Y",
        "explodeLayers": explode_layers,
        "parts": public_parts,
        "interactive": [
            {
                "name": e["name"],
                "type": e["type"],
                "motion": e["motion"],
                "originalName": e["original_name"],
                **(
                    {
                        "switchVariant": e["switchVariant"],
                        "switchFeel": e["switchFeel"],
                        "switchLabel": e["switchLabel"],
                    }
                    if "switchVariant" in e
                    else {}
                ),
            }
            for e in interactive_manifest
        ],
    }
    with open(f"public/models/{model_name}.json", "w") as f:
        json.dump(public_data, f, indent=2)
        f.write("\n")
    print(f"  Public part data: public/models/{model_name}.json")

    if render_preview_enabled:
        render_preview(model_name, final_meshes)


def render_preview(model_name, meshes):
    """Render a preview still with a camera that actually looks at the board."""
    try:
        bbox = scene_bbox(meshes)
        center = bbox_center(bbox)
        max_dim = max(bbox["size"])
        distance = max_dim * 2.5

        bpy.ops.object.empty_add(type="PLAIN_AXES", location=center)
        target = bpy.context.active_object

        bpy.ops.object.camera_add(location=center + Vector((distance * 0.75, -distance * 0.95, distance * 0.85)))
        cam = bpy.context.active_object
        cam.data.lens = 60
        cam.data.clip_start = max(0.001, max_dim / 1000)
        cam.data.clip_end = max_dim * 100
        constraint = cam.constraints.new(type="TRACK_TO")
        constraint.target = target
        constraint.track_axis = "TRACK_NEGATIVE_Z"
        constraint.up_axis = "UP_Y"
        bpy.context.scene.camera = cam

        bpy.ops.object.light_add(type="SUN", location=center + Vector((0, 0, max_dim * 3)))
        sun = bpy.context.active_object
        sun.data.energy = 4.0

        bpy.ops.object.light_add(type="AREA", location=center + Vector((max_dim, -max_dim, max_dim * 2)))
        area = bpy.context.active_object
        area.data.energy = 150.0
        area.data.size = max_dim * 3

        scene = bpy.context.scene
        # EEVEE headless renders the Principled materials as white clay in this
        # Blender build. Workbench with MATERIAL shading uses each material's
        # viewport diffuse colour, so previews show the real ivory/resin palette.
        scene.render.engine = "BLENDER_WORKBENCH"
        scene.view_settings.view_transform = "Standard"
        shading = scene.display.shading
        shading.light = "STUDIO"
        shading.color_type = "TEXTURE"
        shading.show_shadows = True
        shading.shadow_intensity = 0.22
        shading.show_cavity = True
        shading.cavity_type = "BOTH"
        shading.cavity_ridge_factor = 1.6
        shading.cavity_valley_factor = 1.8
        shading.curvature_ridge_factor = 1.3
        shading.curvature_valley_factor = 1.5
        scene.display.render_aa = "8"
        scene.render.resolution_x = 900
        scene.render.resolution_y = 700
        scene.render.film_transparent = True
        scene.render.image_settings.color_mode = "RGBA"

        os.makedirs("reports/previews", exist_ok=True)
        scene.render.filepath = f"reports/previews/{model_name}.png"
        bpy.ops.render.render(write_still=True)
        print(f"  Preview: reports/previews/{model_name}.png")
    except Exception as exc:
        print(f"  Preview failed: {exc}")


if __name__ == "__main__":
    main()
