"""Import Poly Haven glTF models as single static meshes with a base pivot."""

from __future__ import annotations

import bpy
from mathutils import Vector

from .util import rot_b, to_b


def _decimate(o: bpy.types.Object, ratio: float) -> None:
    if ratio >= 1.0:
        return
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    mod = o.modifiers.new("decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)


def import_model(
    path: str,
    name: str,
    col: bpy.types.Collection,
    max_tris: int | None = None,
    part_ratio: dict[str, float] | None = None,
) -> bpy.types.Object:
    """Import a glTF, bake rig deformation, join, and put the pivot at the base.
    part_ratio decimates named sub-meshes; max_tris caps the joined mesh."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path, import_shading="NORMALS")
    new = [o for o in bpy.data.objects if o not in before]

    # Bake any armature deformation into the meshes, then drop the rig.
    for o in new:
        if o.type != "MESH":
            continue
        for mod in list(o.modifiers):
            if mod.type == "ARMATURE":
                bpy.ops.object.select_all(action="DESELECT")
                o.select_set(True)
                bpy.context.view_layer.objects.active = o
                bpy.ops.object.modifier_apply(modifier=mod.name)

    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)
    for o in meshes:
        for key, ratio in (part_ratio or {}).items():
            if key in o.name:
                _decimate(o, ratio)

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    if max_tris:
        tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
        if tris > max_tris:
            _decimate(ob, max_tris / tris)
    # The glTF importer uses quaternions; the helpers set Euler angles.
    ob.rotation_mode = "XYZ"
    ob.rotation_euler = (0.0, 0.0, 0.0)

    # Pivot at the bottom centre of the bounding box.
    xs = [v.co.x for v in ob.data.vertices]
    ys = [v.co.y for v in ob.data.vertices]
    zs = [v.co.z for v in ob.data.vertices]
    pivot = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs)))
    for v in ob.data.vertices:
        v.co -= pivot
    ob.location = (0, 0, 0)

    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    col.objects.link(ob)

    # First UV map carries the textures; keep it first and named UVMap.
    if ob.data.uv_layers:
        ob.data.uv_layers[0].name = "UVMap"
    for p in ob.data.polygons:
        p.use_smooth = True
    ob["kv_role"] = "baked"
    return ob


def place(
    ob: bpy.types.Object,
    loc,
    yaw: float = 0.0,
    pitch: float = 0.0,
    roll: float = 0.0,
    scale: float = 1.0,
    lm: str = "props",
) -> bpy.types.Object:
    ob.location = to_b(loc)
    ob.rotation_euler = rot_b(yaw, pitch, roll)
    ob.scale = (scale, scale, scale)
    ob["lm"] = lm
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return ob


def dims(ob: bpy.types.Object) -> tuple[float, float, float]:
    """Web-axis size (x, y up, z depth) of an object's mesh in local space."""
    xs = [v.co.x for v in ob.data.vertices]
    ys = [v.co.y for v in ob.data.vertices]
    zs = [v.co.z for v in ob.data.vertices]
    return (max(xs) - min(xs), max(zs) - min(zs), max(ys) - min(ys))


def duplicate(ob: bpy.types.Object, name: str) -> bpy.types.Object:
    cp = ob.copy()
    cp.data = ob.data.copy()
    cp.name = name
    cp.data.name = name
    for c in ob.users_collection:
        c.objects.link(cp)
    return cp
