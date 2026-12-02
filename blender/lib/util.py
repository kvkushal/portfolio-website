"""Geometry helpers for the garage build.

All positions and sizes passed to these helpers use the web scene's axes
(three.js / glTF, metres): +X right, +Y up, +Z towards the front of the garage
(towards the pit wall operators and the roller door). Blender is Z-up, so the
helpers convert: web (x, y, z) -> Blender (x, -z, y). The glTF exporter's
+Y-up conversion turns that back into the web axes on export.

Every object gets a role in obj["kv_role"]:
  baked     static geometry that receives a baked lightmap (obj["lm"] = atlas)
  screen    a SCREEN_* display surface (never baked, dark, content at runtime)
  tube      an LED tube diffuser (emissive, animated at runtime)
  led       a standby LED (emissive, always on)
  glass     window glass (unbaked, reflective)
  anchor    an ANCHOR_* empty
"""

from __future__ import annotations

import math
from typing import Iterable, Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

Vec3 = Sequence[float]


# ---------------------------------------------------------------- axes

def to_b(v: Vec3) -> Vector:
    """Web (x, y, z) position -> Blender position."""
    return Vector((v[0], -v[2], v[1]))


def dims_b(s: Vec3) -> Vector:
    """Web (width x, height y, depth z) -> Blender (x, y, z) dimensions."""
    return Vector((s[0], s[2], s[1]))


def rot_b(yaw: float = 0.0, pitch: float = 0.0, roll: float = 0.0) -> Euler:
    """Rotation in degrees about the web axes: yaw about +Y (up), pitch about +X,
    roll about +Z. Applied as roll, then pitch, then yaw."""
    m = (
        Matrix.Rotation(math.radians(yaw), 4, "Z")
        @ Matrix.Rotation(math.radians(pitch), 4, "X")
        @ Matrix.Rotation(math.radians(-roll), 4, "Y")
    )
    return m.to_euler("XYZ")


# ---------------------------------------------------------------- collections

def collection(name: str, parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(col)
    return col


# ---------------------------------------------------------------- bmesh shapes

def bm_box(size_b: Vector) -> bmesh.types.BMesh:
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size_b.x, v.co.y * size_b.y, v.co.z * size_b.z))
    return bm


def bevel_bm(bm: bmesh.types.BMesh, width: float, segments: int = 2, edges=None) -> None:
    if width <= 0:
        return
    geom = list(edges) if edges is not None else list(bm.edges)
    bmesh.ops.bevel(
        bm,
        geom=geom,
        offset=width,
        offset_type="OFFSET",
        segments=segments,
        profile=0.5,
        affect="EDGES",
        clamp_overlap=True,
    )


def vertical_edges(bm: bmesh.types.BMesh, axis: int = 2) -> list:
    """Edges parallel to a Blender axis (default Z = web up)."""
    out = []
    for e in bm.edges:
        d = (e.verts[1].co - e.verts[0].co)
        if d.length < 1e-9:
            continue
        d.normalize()
        if abs(d[axis]) > 0.999:
            out.append(e)
    return out


def finish_mesh(name: str, bm: bmesh.types.BMesh, smooth_angle: float = 35.0) -> bpy.types.Mesh:
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    return me


# ---------------------------------------------------------------- objects

def link(obj: bpy.types.Object, col: bpy.types.Collection) -> bpy.types.Object:
    col.objects.link(obj)
    return obj


def make_obj(
    name: str,
    me: bpy.types.Mesh,
    mats: Iterable[bpy.types.Material],
    col: bpy.types.Collection,
    loc: Vec3 = (0, 0, 0),
    yaw: float = 0.0,
    pitch: float = 0.0,
    roll: float = 0.0,
    role: str = "baked",
    lm: str | None = None,
    uv_tile: float | None = 1.0,
    uv_rot90: bool = False,
) -> bpy.types.Object:
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    ob.location = to_b(loc)
    ob.rotation_euler = rot_b(yaw, pitch, roll)
    ob["kv_role"] = role
    if lm:
        ob["lm"] = lm
    bpy.context.view_layer.update()
    if uv_tile:
        box_uv(ob, uv_tile, uv_rot90)
    return ob


def box(
    name: str,
    center: Vec3,
    size: Vec3,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    bevel: float = 0.003,
    segments: int = 2,
    yaw: float = 0.0,
    pitch: float = 0.0,
    roll: float = 0.0,
    lm: str | None = "props",
    role: str = "baked",
    uv_tile: float = 1.0,
    uv_rot90: bool = False,
    round_vertical: float = 0.0,
    round_segments: int = 6,
) -> bpy.types.Object:
    """A bevelled box centred at `center` (web axes)."""
    bm = bm_box(dims_b(size))
    if round_vertical > 0:
        bevel_bm(bm, round_vertical, round_segments, vertical_edges(bm))
    bevel_bm(bm, bevel, segments)
    me = finish_mesh(name, bm)
    return make_obj(name, me, [mat], col, center, yaw, pitch, roll, role, lm, uv_tile, uv_rot90)


def cylinder(
    name: str,
    center: Vec3,
    radius: float,
    length: float,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    axis: str = "y",
    segments: int = 32,
    bevel: float = 0.0,
    yaw: float = 0.0,
    pitch: float = 0.0,
    roll: float = 0.0,
    lm: str | None = "props",
    role: str = "baked",
    uv_tile: float = 1.0,
    radius2: float | None = None,
    caps: bool = True,
) -> bpy.types.Object:
    """A cylinder (or cone frustum with radius2) along a web axis."""
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=caps,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius if radius2 is None else radius2,
        depth=length,
    )
    if bevel > 0 and caps:
        rim = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
        bevel_bm(bm, bevel, 2, rim)
    # Blender cone is along Blender Z = web Y.
    rot = Matrix.Identity(4)
    if axis == "x":
        rot = Matrix.Rotation(math.radians(90), 4, "Y")
    elif axis == "z":  # web z = Blender -Y
        rot = Matrix.Rotation(math.radians(90), 4, "X")
    bmesh.ops.transform(bm, matrix=rot, verts=bm.verts)
    me = finish_mesh(name, bm, 40.0)
    return make_obj(name, me, [mat], col, center, yaw, pitch, roll, role, lm, uv_tile)


def plane(
    name: str,
    center: Vec3,
    width: float,
    height: float,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    facing: str = "+z",
    yaw: float = 0.0,
    pitch: float = 0.0,
    role: str = "baked",
    lm: str | None = "props",
    uv_tile: float | None = 1.0,
    unit_uv: bool = False,
) -> bpy.types.Object:
    """A single quad. facing is the web direction its front face points to
    before yaw/pitch: "+z" (vertical, facing the front), "+y" (floor/up), "-y"."""
    w, h = width / 2.0, height / 2.0
    bm = bmesh.new()
    if facing == "+z":
        # web local XY plane, normal +Z(web) == Blender -Y
        pts = [(-w, 0, -h), (w, 0, -h), (w, 0, h), (-w, 0, h)]
    elif facing == "+y":
        pts = [(-w, h, 0), (w, h, 0), (w, -h, 0), (-w, -h, 0)]
    elif facing == "-y":
        pts = [(-w, -h, 0), (w, -h, 0), (w, h, 0), (-w, h, 0)]
    else:
        raise ValueError(facing)
    verts = [bm.verts.new(p) for p in pts]
    face = bm.faces.new(verts)
    if facing == "+y":
        # make sure the normal points up (+Z Blender)
        face.normal_update()
        if face.normal.z < 0:
            face.normal_flip()
    elif facing == "-y":
        face.normal_update()
        if face.normal.z > 0:
            face.normal_flip()
    else:
        face.normal_update()
        if face.normal.y > 0:
            face.normal_flip()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    if unit_uv:
        for loop in face.loops:
            co = loop.vert.co
            if facing == "+z":
                loop[uv_layer].uv = ((co.x + w) / (2 * w), (co.z + h) / (2 * h))
            else:
                loop[uv_layer].uv = ((co.x + w) / (2 * w), (co.y + h) / (2 * h))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return make_obj(name, me, [mat], col, center, yaw, pitch, 0.0, role, lm, None if unit_uv else uv_tile)


def empty(name: str, loc: Vec3, col: bpy.types.Collection, yaw: float = 0.0) -> bpy.types.Object:
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_type = "ARROWS"
    ob.empty_display_size = 0.1
    col.objects.link(ob)
    ob.location = to_b(loc)
    ob.rotation_euler = rot_b(yaw)
    ob["kv_role"] = "anchor"
    return ob


# ---------------------------------------------------------------- UVs

def box_uv(ob: bpy.types.Object, tile: float = 1.0, rot90: bool = False) -> None:
    """World-space box projection into the first UV map, `tile` metres per repeat.
    World-space UVs keep textures continuous across neighbouring objects."""
    me = ob.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv = me.uv_layers[0].data
    mw = ob.matrix_world
    nm = mw.to_3x3().inverted().transposed()
    for poly in me.polygons:
        n = (nm @ poly.normal).normalized()
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = mw @ me.vertices[me.loops[li].vertex_index].co
            if ax == 2:  # floor / ceiling (web up)
                u, v = co.x, co.y
            elif ax == 0:  # faces looking along web X
                u, v = (co.y if n.x > 0 else -co.y), co.z
            else:  # faces looking along web Z (Blender Y)
                u, v = (co.x if n.y < 0 else -co.x), co.z
            if rot90:
                u, v = v, -u
            uv[li].uv = (u / tile, v / tile)


def apply_transforms(ob: bpy.types.Object, location=False, rotation=False, scale=True) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.transform_apply(location=location, rotation=rotation, scale=scale)


def join(objs: list[bpy.types.Object], name: str) -> bpy.types.Object:
    """Join objects into the first one (keeps the first object's role/lm)."""
    if len(objs) == 1:
        objs[0].name = name
        return objs[0]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def tri_count(objs: Iterable[bpy.types.Object]) -> int:
    total = 0
    for o in objs:
        if o.type == "MESH":
            total += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return total


def cable(
    name: str,
    points: list[Vec3],
    radius: float,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    lm: str | None = "props",
    resolution: int = 6,
) -> bpy.types.Object:
    """A round cable through web-space points (smooth NURBS path, converted to mesh)."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 2
    cu.resolution_u = resolution
    cu.use_fill_caps = True
    sp = cu.splines.new("NURBS")
    sp.points.add(len(points) - 1)
    for p, w in zip(sp.points, points):
        b = to_b(w)
        p.co = (b.x, b.y, b.z, 1.0)
    sp.use_endpoint_u = True
    sp.order_u = min(4, len(points))
    ob = bpy.data.objects.new(name, cu)
    col.objects.link(ob)
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.convert(target="MESH")
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    for poly in ob.data.polygons:
        poly.use_smooth = True
    ob["kv_role"] = "baked"
    if lm:
        ob["lm"] = lm
    box_uv(ob, 0.2)
    return ob
