#!/usr/bin/env python3
"""
Blender headless script to process FBX → GLB with pivots, merging, materials.
Run: blender --background --python pipeline/process.py -- <ModelName>
"""

import bpy
import json
import os
import sys
import mathutils
import re
from mathutils import Vector

def get_args():
    argv = sys.argv
    if "--" not in argv:
        return []
    return argv[argv.index("--") + 1:]

def clear_scene():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for mesh in bpy.data.meshes:
        bpy.data.meshes.remove(mesh)
    for mat in bpy.data.materials:
        bpy.data.materials.remove(mat)

def import_fbx(fbx_path):
    bpy.ops.import_scene.fbx(
        filepath=fbx_path,
        use_manual_orientation=False,
        global_scale=0.01,  # cm to m (FBX is cm, 10x mesh scale = 0.1, but global_scale 0.01 handles cm→m)
        bake_space_transform=True,
        use_custom_normals=True,
        ignore_leaf_bones=True
    )

def load_part_table(model_name):
    with open(f"pipeline/parts/{model_name}.json") as f:
        return json.load(f)

def load_materials():
    with open("pipeline/materials.json") as f:
        return json.load(f)

def find_nodes_by_pattern(root_objects, pattern):
    """Find all mesh nodes matching regex pattern in their full path or ancestry"""
    matches = []
    compiled = re.compile(pattern)
    
    def search(obj, path="", ancestry=""):
        current_path = f"{path}/{obj.name}" if path else obj.name
        current_ancestry = f"{ancestry}/{obj.name}" if ancestry else obj.name
        
        # Check both full path and ancestry
        if obj.type == 'MESH' and (compiled.search(current_path) or compiled.search(current_ancestry)):
            matches.append(obj)
        for child in obj.children:
            search(child, current_path, current_ancestry)
    
    for obj in root_objects:
        search(obj)
    return matches

def get_object_path(obj):
    path = obj.name
    parent = obj.parent
    while parent:
        path = f"{parent.name}/{path}"
        parent = parent.parent
    return path

def set_origin_to_pivot(obj, pivot_type):
    """Set object origin to pivot point without moving geometry"""
    # Get world bbox
    bbox_corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    xs = [c.x for c in bbox_corners]
    ys = [c.y for c in bbox_corners]
    zs = [c.z for c in bbox_corners]
    
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    
    # Calculate pivot in world space
    if pivot_type == "bbox_bottom_center":
        pivot_world = Vector([(min_x + max_x)/2, min_y, (min_z + max_z)/2])
    elif pivot_type == "bbox_center":
        pivot_world = Vector([(min_x + max_x)/2, (min_y + max_y)/2, (min_z + max_z)/2])
    elif pivot_type == "bbox_center_xy":
        pivot_world = Vector([(min_x + max_x)/2, (min_y + max_y)/2, min_z])
    elif pivot_type == "bbox_top_center":
        pivot_world = Vector([(min_x + max_x)/2, max_y, (min_z + max_z)/2])
    else:
        print(f"Unknown pivot type: {pivot_type}, using bbox_center")
        pivot_world = Vector([(min_x + max_x)/2, (min_y + max_y)/2, (min_z + max_z)/2])
    
    # Convert to local space
    pivot_local = obj.matrix_world.inverted() @ pivot_world
    
    # Move origin: translate mesh vertices, then counter-translate object
    # Save current world matrix
    world_mat = obj.matrix_world.copy()
    
    # Move vertices
    mesh = obj.data
    for vert in mesh.vertices:
        vert.co -= pivot_local
    
    # Update object transform to compensate
    obj.matrix_world = world_mat @ mathutils.Matrix.Translation(pivot_local)
    
    return pivot_world

def merge_by_material(objects, name_prefix):
    """Merge mesh objects by material"""
    # Group by material
    mat_groups = {}
    for obj in objects:
        if obj.type != 'MESH' or not obj.data:
            continue
        mats = tuple(obj.data.materials) if obj.data.materials else (None,)
        mat_groups.setdefault(mats, []).append(obj)
    
    merged = []
    for i, (mats, objs) in enumerate(mat_groups.items()):
        if len(objs) == 1:
            merged.append(objs[0])
            continue
        
        # Select all
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        
        # Join
        bpy.ops.object.join()
        merged_obj = bpy.context.active_object
        merged_obj.name = f"{name_prefix}_merged_{i}"
        merged.append(merged_obj)
    
    return merged

def create_pbr_material(name, pbr):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    
    # Clear default
    nodes.clear()
    
    # Output
    output = nodes.new('ShaderNodeOutputMaterial')
    output.location = (400, 0)
    
    # Principled BSDF
    principled = nodes.new('ShaderNodeBsdfPrincipled')
    principled.location = (0, 0)
    
    # Set PBR values
    if "baseColor" in pbr:
        principled.inputs['Base Color'].default_value = (*pbr["baseColor"], 1.0)
    if "metalness" in pbr:
        principled.inputs['Metallic'].default_value = pbr["metalness"]
    if "roughness" in pbr:
        principled.inputs['Roughness'].default_value = pbr["roughness"]
    
    links.new(principled.outputs['BSDF'], output.inputs['Surface'])
    return mat

def apply_materials(obj, material_map):
    """Apply PBR materials based on name matching"""
    if obj.type != 'MESH' or not obj.data:
        return
    
    # Check each material on the object
    new_mats = []
    for mat in obj.data.materials:
        if not mat:
            new_mats.append(mat)
            continue
        
        matched = False
        for key, config in material_map["material_map"].items():
            for pattern in config["match"]:
                if pattern in mat.name:
                    new_mat = create_pbr_material(key, config["pbr"])
                    new_mats.append(new_mat)
                    matched = True
                    break
            if matched:
                break
        
        if not matched:
            # Use default
            default_mat = create_pbr_material("Default", material_map["default"]["pbr"])
            new_mats.append(default_mat)
    
    obj.data.materials.clear()
    for m in new_mats:
        if m:
            obj.data.materials.append(m)

def decimate_object(obj, ratio=0.5, min_tris=1000):
    """Apply decimate modifier to reduce triangles"""
    if obj.type != 'MESH' or not obj.data:
        return
    
    tri_count = len(obj.data.polygons)
    if tri_count <= min_tris:
        return
    
    target_tris = int(tri_count * ratio)
    if target_tris < min_tris:
        target_tris = min_tris
    actual_ratio = target_tris / tri_count
    
    mod = obj.modifiers.new(name="Decimate", type='DECIMATE')
    mod.ratio = actual_ratio
    mod.use_collapse_triangulate = True
    
    # Apply
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier="Decimate")

def main():
    args = get_args()
    if not args:
        print("Usage: blender --background --python pipeline/process.py -- <ModelName>")
        sys.exit(1)
    
    model_name = args[0]
    fbx_path = f"Models/{model_name}.fbx"
    
    if not os.path.exists(fbx_path):
        print(f"FBX not found: {fbx_path}")
        sys.exit(1)
    
    print(f"Processing: {model_name}")
    
    clear_scene()
    import_fbx(fbx_path)
    
    part_table = load_part_table(model_name)
    materials = load_materials()
    
    # Get root objects
    root_objects = [obj for obj in bpy.data.objects if obj.parent is None]
    
    # Track interactive objects for manifest
    interactive_objects = []
    all_mesh_objects = []
    
    def collect_meshes(obj):
        if obj.type == 'MESH':
            all_mesh_objects.append(obj)
        for child in obj.children:
            collect_meshes(child)
    
    for obj in root_objects:
        collect_meshes(obj)
    
    # Process interactive parts - track both Blender objects and manifest data
    interactive_blender_objects = []
    interactive_manifest = []
    
    for part_def in part_table["parts"]:
        pattern = part_def["match"]
        pivot = part_def["pivot"]
        ptype = part_def["type"]
        
        matches = find_nodes_by_pattern(root_objects, pattern)
        if not matches:
            print(f"  WARNING: No matches for pattern: {pattern}")
            continue
        
        print(f"  Found {len(matches)} interactive parts for {ptype}")
        
        for obj in matches:
            # Set pivot
            pivot_world = set_origin_to_pivot(obj, pivot)
            
            # Mark as interactive
            obj["interactive_type"] = ptype
            obj["motion"] = part_def["motion"]
            
            interactive_blender_objects.append(obj)
            interactive_manifest.append({
                "name": obj.name,
                "path": get_object_path(obj),
                "type": ptype,
                "pivot": pivot,
                "pivot_world": list(pivot_world),
                "motion": part_def["motion"],
                "bbox": {
                    "min": [min(c.x for c in [obj.matrix_world @ Vector(v) for v in obj.bound_box]),
                            min(c.y for c in [obj.matrix_world @ Vector(v) for v in obj.bound_box]),
                            min(c.z for c in [obj.matrix_world @ Vector(v) for v in obj.bound_box])],
                    "max": [max(c.x for c in [obj.matrix_world @ Vector(v) for v in obj.bound_box]),
                            max(c.y for c in [obj.matrix_world @ Vector(v) for v in obj.bound_box]),
                            max(c.z for c in [obj.matrix_world @ Vector(v) for v in obj.bound_box])],
                },
                "triangles": len(obj.data.polygons) if obj.data else 0
            })
    
    interactive_objects = interactive_manifest
    
    # Separate static objects (non-interactive)
    interactive_mesh_names = set(obj.name for obj in interactive_blender_objects)
    static_objects = [obj for obj in all_mesh_objects if obj.name not in interactive_mesh_names]
    
    print(f"  Static objects to merge: {len(static_objects)}")
    
    # Merge static by material
    merged_static = merge_by_material(static_objects, model_name.replace(" ", "_"))
    
    # Apply materials to all objects
    all_final_objects = interactive_blender_objects + merged_static
    for obj in all_final_objects:
        apply_materials(obj, materials)
    
    # Decimate heavy static parts (but not interactive)
    for obj in merged_static:
        decimate_object(obj, ratio=0.3, min_tris=500)
    
    # Apply all transforms
    for obj in bpy.data.objects:
        if obj.type == 'MESH':
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    
    # Ensure +Y up
    # The FBX import with bake_space_transform=True should handle this
    
    # Export GLB
    os.makedirs("public/models", exist_ok=True)
    glb_path = f"public/models/{model_name}.glb"
    
    # Select all mesh objects for export
    bpy.ops.object.select_all(action='DESELECT')
    for obj in bpy.data.objects:
        if obj.type == 'MESH':
            obj.select_set(True)
    
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials='EXPORT',
        export_normals=True,
        export_tangents=True
    )
    
    print(f"  Exported: {glb_path}")
    
    # Write manifest
    os.makedirs("reports", exist_ok=True)
    manifest = {
        "model": model_name,
        "source": fbx_path,
        "interactive_parts": interactive_objects,
        "static_parts": [
            {
                "name": obj.name,
                "triangles": len(obj.data.polygons) if obj.data else 0,
                "materials": [m.name for m in obj.data.materials if m] if obj.data else []
            }
            for obj in merged_static
        ]
    }
    
    with open(f"reports/{model_name}.manifest.json", "w") as f:
        json.dump(manifest, f, indent=2)
    
    print(f"  Manifest: reports/{model_name}.manifest.json")
    
    # Render preview
    render_preview(model_name)

def render_preview(model_name):
    """Render a preview image"""
    try:
        # Setup camera
        bpy.ops.object.camera_add(location=(0, 0.3, 0.3))
        cam = bpy.context.active_object
        cam.rotation_euler = (1.0, 0, 0)
        bpy.context.scene.camera = cam
        
        # Lighting
        bpy.ops.object.light_add(type='SUN', location=(0, 0, 2))
        sun = bpy.context.active_object
        sun.data.energy = 3.0
        
        bpy.ops.object.light_add(type='AREA', location=(0.2, 0.2, 0.2))
        area = bpy.context.active_object
        area.data.energy = 10.0
        area.data.size = 0.5
        
        # Render settings
        bpy.context.scene.render.engine = 'CYCLES'
        bpy.context.scene.cycles.samples = 64
        bpy.context.scene.render.resolution_x = 800
        bpy.context.scene.render.resolution_y = 600
        bpy.context.scene.render.film_transparent = True
        
        os.makedirs("reports/previews", exist_ok=True)
        bpy.context.scene.render.filepath = f"reports/previews/{model_name}.png"
        bpy.ops.render.render(write_still=True)
        
        print(f"  Preview: reports/previews/{model_name}.png")
    except Exception as e:
        print(f"  Preview failed: {e}")

if __name__ == "__main__":
    main()