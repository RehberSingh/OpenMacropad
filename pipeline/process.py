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
import re
import sys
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
    make_single_user([target, *extras])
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


def merge_by_material(objects, name_prefix):
    """Merge static meshes into as few objects as possible, grouped by material."""
    groups = {}
    for obj in objects:
        if obj.type != "MESH" or not obj.data:
            continue
        mats = tuple(obj.data.materials) if obj.data.materials else (None,)
        groups.setdefault(mats, []).append(obj)

    merged = []
    for i, (mats, objs) in enumerate(groups.items()):
        if len(objs) == 1:
            merged.append(objs[0])
            continue

        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        joined = bpy.context.active_object
        joined.name = f"{name_prefix}_merged_{i}"
        merged.append(joined)

    return merged


def get_pbr_material(cache, key, pbr):
    if key in cache:
        return cache[key]
    mat = bpy.data.materials.new(name=pbr.get("name", key))
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (400, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)

    if "baseColor" in pbr:
        bsdf.inputs["Base Color"].default_value = (*pbr["baseColor"], 1.0)
    if "metalness" in pbr:
        bsdf.inputs["Metallic"].default_value = pbr["metalness"]
    if "roughness" in pbr:
        bsdf.inputs["Roughness"].default_value = pbr["roughness"]

    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    cache[key] = mat
    return mat


def apply_materials(obj, material_map, cache):
    if obj.type != "MESH" or not obj.data:
        return

    new_mats = []
    for mat in obj.data.materials:
        if not mat:
            new_mats.append(None)
            continue

        key = None
        for map_key, config in material_map["material_map"].items():
            if any(pattern in mat.name for pattern in config["match"]):
                key = map_key
                break

        if key is None:
            pbr = material_map["default"]["pbr"]
            new_mats.append(get_pbr_material(cache, "Default", pbr))
        else:
            pbr = material_map["material_map"][key]["pbr"]
            new_mats.append(get_pbr_material(cache, key, pbr))

    obj.data.materials.clear()
    for mat in new_mats:
        if mat:
            obj.data.materials.append(mat)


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


def make_single_user(meshes):
    """Give every object its own mesh datablock (keycaps are linked duplicates)."""
    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.make_single_user(
        object=True, obdata=True, material=True, animation=False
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
            interactive_manifest.append({
                "name": name,
                "original_name": original_name,
                "path": original_path,
                "type": ptype,
                "pivot": pivot,
                "pivot_blender_z_up": list(pivot_world),
                "motion": motion,
                "triangles": mesh_triangle_count(obj),
            })

    # ---- Static parts ------------------------------------------------------
    interactive_set = set(interactive_blender)
    static_objects = [
        obj
        for obj in bpy.data.objects
        if obj.type == "MESH" and obj not in interactive_set
    ]
    print(f"  Static meshes before merge: {len(static_objects)}")
    merged_static = merge_by_material(static_objects, model_name.replace(" ", "_"))
    print(f"  Static meshes after merge: {len(merged_static)}")

    material_cache = {}
    for obj in interactive_blender + merged_static:
        apply_materials(obj, material_map, material_cache)
    for obj in merged_static:
        # Static switch internals dominate the triangle count and are hidden;
        # 20% keeps every visible surface while meeting the 500k budget.
        decimate_object(obj, ratio=0.2, min_tris=500)

    # ---- Clean transforms --------------------------------------------------
    final_meshes = interactive_blender + merged_static
    make_single_user(final_meshes)
    unparent_meshes(final_meshes)
    apply_rotation_and_scale(final_meshes)

    # Flip the assembly from -Y up to Blender +Z up, then export +Y-up glTF.
    rotate_to_blender_z_up(final_meshes)
    apply_rotation_and_scale(final_meshes)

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
        export_texcoords=False,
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
        "parts": public_parts,
        "interactive": [
            {
                "name": e["name"],
                "type": e["type"],
                "motion": e["motion"],
                "originalName": e["original_name"],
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
        try:
            scene.render.engine = "BLENDER_EEVEE_NEXT"
        except TypeError:
            scene.render.engine = "BLENDER_EEVEE"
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
