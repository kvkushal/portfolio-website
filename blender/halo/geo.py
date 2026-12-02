"""Mesh building blocks for the HALO hardware build.

Every helper takes millimetres and writes metres. Shapes are built with
bmesh in a part's local frame (X right, Y away from the viewer, Z up), then
joined per part. UVs are written explicitly by the caller through the
`uv` callbacks below, so photo crops land on the geometry they were measured
from.
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

MM = 0.001


def v3(x, y, z=0.0):
    return Vector((x * MM, y * MM, z * MM))


# ------------------------------------------------------------------ objects

def new_object(name, bm, material_slots, collection=None):
    """Turn a bmesh into an object. material_slots is a list of bpy materials."""
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in material_slots:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    (collection or bpy.context.scene.collection).objects.link(ob)
    return ob


def shade(ob, angle=35.0):
    """Smooth shading with sharp edges above `angle` degrees (exported as split normals)."""
    me = ob.data
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(angle))


def join(objects, name):
    """Join objects into the first one and return it."""
    objects = [o for o in objects if o is not None]
    if not objects:
        return None
    if len(objects) == 1:
        objects[0].name = name
        objects[0].data.name = name
        return objects[0]
    ctx = bpy.context
    for o in ctx.view_layer.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    ctx.view_layer.objects.active = objects[0]
    with ctx.temp_override(active_object=objects[0], selected_editable_objects=objects, selected_objects=objects):
        bpy.ops.object.join()
    ob = objects[0]
    ob.name = name
    ob.data.name = name
    return ob


def apply_transform(ob):
    """Bake the object's matrix into its mesh and reset it."""
    ob.data.transform(ob.matrix_basis)
    ob.matrix_basis = Matrix.Identity(4)


def place(ob, x=0.0, y=0.0, z=0.0, rz=0.0, rx=0.0, ry=0.0):
    """Set a transform in millimetres / degrees (applied in order X, Y, Z)."""
    ob.location = v3(x, y, z)
    ob.rotation_mode = "XYZ"
    ob.rotation_euler = (math.radians(rx), math.radians(ry), math.radians(rz))


# --------------------------------------------------------------- primitives

def rounded_rect(w, d, r, seg=4):
    """2D outline of a w x d rectangle centred on the origin, corner radius r (mm)."""
    r = max(0.0, min(r, w / 2 - 1e-4, d / 2 - 1e-4))
    if r <= 1e-4:
        return [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
    pts = []
    corners = [(w / 2 - r, -d / 2 + r, -90), (w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180)]
    for cx, cy, a0 in corners:
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def circle(cx, cy, r, seg=24):
    return [(cx + r * math.cos(2 * math.pi * i / seg), cy + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]


def prism(outline, z0, z1, bevel=0.0, bevel_seg=1):
    """Extrude a 2D outline (mm) from z0 to z1, optionally bevelling the cap rims. Returns a bmesh."""
    bm = bmesh.new()
    vs = [bm.verts.new(v3(x, y, z0)) for x, y in outline]
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    moved = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=Vector((0, 0, (z1 - z0) * MM)), verts=moved)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if bevel > 0:
        rims = [e for e in bm.edges if len(e.link_faces) == 2
                and sum(1 for lf in e.link_faces if abs(lf.normal.z) > 0.9) == 1]
        if rims:
            bmesh.ops.bevel(bm, geom=rims, offset=bevel * MM, segments=bevel_seg, profile=0.5,
                            affect="EDGES", clamp_overlap=True)
    return bm


def slab(outline, z0, z1, holes=()):
    """A flat solid from an outline with through-holes (all mm). Caps are triangle-filled."""
    bm = bmesh.new()
    loops = [outline] + [list(h) for h in holes]
    rings = []
    for loop in loops:
        t = [bm.verts.new(v3(x, y, z1)) for x, y in loop]
        b = [bm.verts.new(v3(x, y, z0)) for x, y in loop]
        n = len(loop)
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((b[i], b[j], t[j], t[i]))
        rings.append((t, b))
    for k, z in ((0, z1), (1, z0)):
        edges = []
        for ring in rings:
            vs = ring[k]
            n = len(vs)
            for i in range(n):
                edges.append(bm.edges.get((vs[i], vs[(i + 1) % n])))
        bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=edges,
                                normal=Vector((0, 0, 1 if k == 0 else -1)))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def box(w, d, h, z0=0.0, r=0.0, bevel=0.0, cx=0.0, cy=0.0, seg=3):
    """Axis-aligned box centred on (cx, cy), from z0 to z0 + h; r rounds the vertical corners."""
    outline = [(x + cx, y + cy) for x, y in rounded_rect(w, d, r, seg)]
    return prism(outline, z0, z0 + h, bevel=bevel)


def cylinder(r, h, z0=0.0, seg=32, bevel=0.0, cx=0.0, cy=0.0):
    return prism(circle(cx, cy, r, seg), z0, z0 + h, bevel=bevel, bevel_seg=2)


def lathe(profile, seg=40, axis="Z"):
    """Spin a (radius, height) mm profile around Z. The first/last points may sit on the axis."""
    bm = bmesh.new()
    verts = []
    for r, z in profile:
        verts.append(bm.verts.new(v3(r, 0, z)))
    edges = [bm.edges.new((verts[i], verts[i + 1])) for i in range(len(verts) - 1)]
    bmesh.ops.spin(bm, geom=verts + edges, cent=Vector((0, 0, 0)), axis=Vector((0, 0, 1)),
                   angle=math.radians(360), steps=seg, use_merge=True, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-7)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm


def transform_bm(bm, matrix):
    bmesh.ops.transform(bm, matrix=matrix, verts=list(bm.verts))
    return bm


def mat_place(x=0.0, y=0.0, z=0.0, rz=0.0, rx=0.0, ry=0.0):
    """Matrix from mm translation and degree rotations (X then Y then Z)."""
    return (Matrix.Translation(v3(x, y, z)) @ Matrix.Rotation(math.radians(rz), 4, "Z")
            @ Matrix.Rotation(math.radians(ry), 4, "Y") @ Matrix.Rotation(math.radians(rx), 4, "X"))


# -------------------------------------------------------------------- sweeps

def catmull(points, samples_per_seg=10, alpha=0.5):
    """Centripetal Catmull-Rom through mm points (x, y, z). Returns a dense polyline."""
    if len(points) < 2:
        return points
    P = [Vector(p) for p in points]
    P = [P[0] + (P[0] - P[1])] + P + [P[-1] + (P[-1] - P[-2])]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]

        def tj(ti, pa, pb):
            return ti + max((pb - pa).length, 1e-6) ** alpha

        t0 = 0.0
        t1 = tj(t0, p0, p1)
        t2 = tj(t1, p1, p2)
        t3 = tj(t2, p2, p3)
        n = max(2, samples_per_seg)
        for k in range(n):
            t = t1 + (t2 - t1) * k / n
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append(tuple((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2))
    out.append(tuple(P[-2]))
    return out


def resample(poly, step):
    """Even spacing along a polyline (mm)."""
    pts = [Vector(p) for p in poly]
    total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
    n = max(2, int(math.ceil(total / step)))
    out = []
    seg = 0
    acc = 0.0
    seg_len = (pts[1] - pts[0]).length
    for k in range(n + 1):
        target = total * k / n
        while seg < len(pts) - 2 and acc + seg_len < target:
            acc += seg_len
            seg += 1
            seg_len = (pts[seg + 1] - pts[seg]).length
        t = 0.0 if seg_len < 1e-9 else (target - acc) / seg_len
        out.append(tuple(pts[seg].lerp(pts[seg + 1], min(1.0, max(0.0, t)))))
    return out


def tube(path, radius, sides=8, caps=True, twist=0.0):
    """Sweep a circle along a mm polyline with parallel-transport frames. Returns (bmesh, length_mm)."""
    pts = [Vector(p) for p in path]
    bm = bmesh.new()
    n = len(pts)
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized())
    # initial normal: anything perpendicular to the first tangent, preferring "up"
    up = Vector((0, 0, 1))
    nrm = tangents[0].cross(up)
    if nrm.length < 1e-6:
        nrm = tangents[0].cross(Vector((0, 1, 0)))
    nrm.normalize()
    rings = []
    length = 0.0
    for i in range(n):
        if i > 0:
            length += (pts[i] - pts[i - 1]).length
            axis = tangents[i - 1].cross(tangents[i])
            if axis.length > 1e-8:
                ang = tangents[i - 1].angle(tangents[i])
                nrm = Matrix.Rotation(ang, 3, axis.normalized()) @ nrm
        bin_ = tangents[i].cross(nrm).normalized()
        ring = []
        for s in range(sides):
            a = 2 * math.pi * s / sides + twist * i
            off = (nrm * math.cos(a) + bin_ * math.sin(a)) * radius
            ring.append(bm.verts.new((pts[i] + off) * MM))
        rings.append(ring)
    for i in range(n - 1):
        for s in range(sides):
            a, b = rings[i][s], rings[i][(s + 1) % sides]
            c, d = rings[i + 1][(s + 1) % sides], rings[i + 1][s]
            bm.faces.new((a, b, c, d))
    if caps:
        f0 = bm.faces.new(list(reversed(rings[0])))
        f1 = bm.faces.new(rings[-1])
        f0.smooth = True
        f1.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm, length


# ------------------------------------------------------------------------ UVs

def ensure_uv(bm, name="UVMap"):
    return bm.loops.layers.uv.get(name) or bm.loops.layers.uv.new(name)


def uv_planar(bm, fn_top, fn_other, up=0.5, faces=None):
    """Top-facing faces get fn_top(x_mm, y_mm) -> (u, v); everything else fn_other(face) -> (u, v)."""
    uv = ensure_uv(bm)
    for f in faces if faces is not None else bm.faces:
        if f.normal.z > up:
            for lp in f.loops:
                co = lp.vert.co / MM
                lp[uv].uv = fn_top(co.x, co.y)
        else:
            u, v = fn_other(f)
            for lp in f.loops:
                lp[uv].uv = (u, v)


def uv_constant(bm, u, v):
    uv = ensure_uv(bm)
    for f in bm.faces:
        for lp in f.loops:
            lp[uv].uv = (u, v)


def set_material(bm, index):
    for f in bm.faces:
        f.material_index = index


def merge_bm(dst, src):
    """Append src into dst (both bmesh), keeping UVs and material indices."""
    me = bpy.data.meshes.new("_tmp")
    src.to_mesh(me)
    src.free()
    dst.from_mesh(me)
    bpy.data.meshes.remove(me)
    return dst
