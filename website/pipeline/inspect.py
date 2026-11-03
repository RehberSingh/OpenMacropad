#!/usr/bin/env python3
"""
Blender headless script to inspect FBX hierarchy, bounding boxes, triangle counts.
Run: blender --background --python pipeline/inspect.py -- <fbx_path>
Outputs: reports/<Model>.hierarchy.json
"""

import bpy
import json
import os
import sys
import mathutils

def get_args():
    """Get arguments passed after --"""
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
    """Import FBX with default settings"""
    bpy.ops.import_scene.fbx(
        filepath=fbx_path,
        use_manual_orientation=False,
        global_scale=1.0,
        bake_space_transform=True,
        use_custom_normals=True,
        ignore_leaf_bones=True
    )

def get_node_tree(obj, parent_path=""):
    """Recursively build node tree with bbox, tri count, materials"""
    path = f"{parent_path}/{obj.name}" if parent_path else obj.name
    
    # World-space bounding box
    bbox_corners = [obj.matrix_world @ mathutils.Vector(corner) for corner in obj.bound_box]
    xs = [c.x for c in bbox_corners]
    ys = [c.y for c in bbox_corners]
    zs = [c.z for c in bbox_corners]
    bbox = {
        "min": [min(xs), min(ys), min(zs)],
        "max": [max(xs), max(ys), max(zs)],
        "size": [max(xs)-min(xs), max(ys)-min(ys), max(zs)-min(zs)]
    }
    
    # Triangle count
    tri_count = 0
    material_names = []
    if obj.type == 'MESH' and obj.data:
        # Triangulate for accurate count
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        tri_count = len(bm.faces)
        bm.free()
        material_names = [mat.name for mat in obj.data.materials if mat]
    
    # Transform info
    loc, rot, scale = obj.matrix_world.decompose()
    
    node = {
        "name": obj.name,
        "path": path,
        "type": obj.type,
        "bbox": bbox,
        "triangle_count": tri_count,
        "materials": material_names,
        "transform": {
            "location": [loc.x, loc.y, loc.z],
            "rotation": [rot.x, rot.y, rot.z, rot.w],
            "scale": [scale.x, scale.y, scale.z]
        },
        "parent": obj.parent.name if obj.parent else None,
        "children": []
    }
    
    for child in obj.children:
        node["children"].append(get_node_tree(child, path))
    
    return node

def find_pcb_node(root_nodes):
    """Find the PCB node - largest flat object, likely named PCB or similar"""
    candidates = []
    def collect(node):
        if node["type"] == 'MESH' and node["triangle_count"] > 0:
            size = node["bbox"]["size"]
            # PCB is typically largest in X/Z, thinnest in Y (vertical)
            area = size[0] * size[2]
            thickness = min(size)
            candidates.append((area, thickness, node))
        for child in node["children"]:
            collect(child)
    
    for node in root_nodes:
        collect(node)
    
    if candidates:
        # Sort by area descending, thickness ascending
        candidates.sort(key=lambda x: (-x[0], x[1]))
        return candidates[0][2]
    return None

def detect_units_and_up_axis(pcb_node):
    """Detect modeling units and up axis from PCB dimensions"""
    if not pcb_node:
        return {"units": "unknown", "up_axis": "unknown", "scale_factor": 1.0}
    
    size = pcb_node["bbox"]["size"]
    # Typical PCB: 50-300mm per side, 1-3mm thick
    # If size is ~5-30, likely cm. If ~50-300, likely mm.
    max_dim = max(size)
    min_dim = min(size)
    
    # Find thinnest dimension = up axis (PCB normal)
    up_idx = size.index(min_dim)
    up_axis_map = {0: 'X', 1: 'Y', 2: 'Z'}
    up_axis = up_axis_map[up_idx]
    
    # Guess units
    if max_dim > 50:  # > 50 units = likely mm
        units = "mm"
        scale_factor = 0.001  # to meters
    elif max_dim > 5:  # 5-50 = likely cm
        units = "cm"
        scale_factor = 0.01
    else:
        units = "unknown"
        scale_factor = 1.0
    
    return {
        "units": units,
        "up_axis": up_axis,
        "scale_factor": scale_factor,
        "pcb_size": size,
        "pcb_size_m": [s * scale_factor for s in size]
    }

def auto_draft_parts_table(model_name, root_nodes):
    """Auto-draft parts table from naming patterns"""
    parts = []
    patterns = [
        {"pattern": r"^Key_.*", "type": "key", "pivot": "bbox_bottom_center", "motion": {"kind": "translate", "axis": "-up", "travel_mm": 3.5, "duration": 0.08}},
        {"pattern": r"^(Knob|Enc)_.*", "type": "knob", "pivot": "bbox_center_xy", "motion": {"kind": "rotate", "axis": "up", "mode": "drag"}},
        {"pattern": r"^Pot_.*", "type": "pot", "pivot": "bbox_center_xy", "motion": {"kind": "rotate", "axis": "up", "mode": "drag", "limit_deg": [0, 270]}},
        {"pattern": r"^Btn_.*", "type": "button", "pivot": "bbox_bottom_center", "motion": {"kind": "translate", "axis": "-up", "travel_mm": 2.0, "duration": 0.06}},
        {"pattern": r"^Switch_.*", "type": "switch", "pivot": "bbox_center_xy", "motion": {"kind": "rotate", "axis": "up", "mode": "toggle"}},
    ]
    
    import re
    def match_patterns(node):
        for p in patterns:
            if re.match(p["pattern"], node["name"]):
                parts.append({
                    "match": p["pattern"],
                    "type": p["type"],
                    "pivot": p["pivot"],
                    "motion": p["motion"],
                    "confirmed": False
                })
                return
        for child in node["children"]:
            match_patterns(child)
    
    for node in root_nodes:
        match_patterns(node)
    
    return {
        "model": model_name,
        "source": f"Models/{model_name}.fbx",
        "sourceUnits": "cm",  # Will be updated after detection
        "upAxis": "auto",
        "parts": parts,
        "static": {"merge_by_material": True}
    }

def main():
    args = get_args()
    if not args:
        print("Usage: blender --background --python pipeline/inspect.py -- <fbx_path>")
        sys.exit(1)
    
    fbx_path = args[0]
    model_name = os.path.splitext(os.path.basename(fbx_path))[0]
    
    print(f"Inspecting: {fbx_path}")
    
    clear_scene()
    import_fbx(fbx_path)
    
    # Get root objects (no parent)
    root_nodes = [obj for obj in bpy.data.objects if obj.parent is None]
    
    hierarchy = [get_node_tree(obj) for obj in root_nodes]
    
    # Find PCB and detect units/up axis
    pcb_node = find_pcb_node(hierarchy)
    detection = detect_units_and_up_axis(pcb_node)
    
    # Auto-draft parts table
    parts_table = auto_draft_parts_table(model_name, hierarchy)
    parts_table["sourceUnits"] = detection["units"]
    parts_table["upAxis"] = detection["up_axis"]
    
    # Write hierarchy report
    hierarchy_report = {
        "model": model_name,
        "source": fbx_path,
        "nodes": hierarchy,
        "pcb_detection": {
            "pcb_node": pcb_node["name"] if pcb_node else None,
            "units": detection["units"],
            "up_axis": detection["up_axis"],
            "scale_factor_to_meters": detection["scale_factor"],
            "pcb_bbox_size": detection["pcb_size"],
            "pcb_bbox_size_m": detection["pcb_size_m"]
        }
    }
    
    os.makedirs("reports", exist_ok=True)
    with open(f"reports/{model_name}.hierarchy.json", "w") as f:
        json.dump(hierarchy_report, f, indent=2)
    
    # Write draft parts table
    os.makedirs("pipeline/parts", exist_ok=True)
    with open(f"pipeline/parts/{model_name}.json", "w") as f:
        json.dump(parts_table, f, indent=2)
    
    print(f"✓ Written reports/{model_name}.hierarchy.json")
    print(f"✓ Written pipeline/parts/{model_name}.json")
    print(f"  Detected units: {detection['units']}, up axis: {detection['up_axis']}")
    print(f"  PCB size: {detection['pcb_size']} -> {detection['pcb_size_m']} m")
    print(f"  Drafted {len(parts_table['parts'])} interactive part patterns")

if __name__ == "__main__":
    main()