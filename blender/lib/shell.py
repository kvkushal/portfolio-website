"""Garage shell: floor with a painted safety line, walls, structure, ceiling,
roller door and clerestory windows."""

from __future__ import annotations

import bmesh
import bpy
from mathutils import Vector

from . import context as C
from .context import Ctx
from .util import box, box_uv, cylinder, finish_mesh, join, make_obj, to_b

BEAM_Z = (-1.6, 2.2)
WINDOWS_Z = ((-3.3, 2.3), (0.3, 2.3))  # (centre z, width) on the right wall
WINDOW_Y = (2.75, 3.6)
DOOR_X = (-3.5, 3.5)
DOOR_TOP = 4.0


def grid_surface(name, us, vs, point, normal, cell_mat, mats, ctx: Ctx, col, lm, tile):
    """Build a planar surface from a grid of cut lines. point(u, v) -> web xyz,
    cell_mat(u0, u1, v0, v1) -> material index or None for a hole."""
    bm = bmesh.new()
    verts = {}

    def vert(i, j):
        key = (i, j)
        if key not in verts:
            verts[key] = bm.verts.new(to_b(point(us[i], vs[j])))
        return verts[key]

    want = to_b(normal)
    for i in range(len(us) - 1):
        for j in range(len(vs) - 1):
            m = cell_mat(us[i], us[i + 1], vs[j], vs[j + 1])
            if m is None:
                continue
            f = bm.faces.new([vert(i, j), vert(i + 1, j), vert(i + 1, j + 1), vert(i, j + 1)])
            f.normal_update()
            if f.normal.dot(want) < 0:
                f.normal_flip()
            f.material_index = m
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    return make_obj(name, me, mats, col, (0, 0, 0), role="baked", lm=lm, uv_tile=tile)


def build(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("shell")

    # ---------------------------------------------------------------- floor
    line_outer = (-3.2, 3.2, 1.9, 4.8)
    w = 0.08
    xs = sorted({C.X_MIN, C.X_MAX, line_outer[0], line_outer[0] + w, line_outer[1] - w, line_outer[1], -1.2, 1.2})
    zs = sorted({C.Z_BACK, C.Z_FRONT, line_outer[2], line_outer[2] + w, line_outer[3] - w, line_outer[3], -3.4, -3.4 + w})

    def floor_cell(u0, u1, v0, v1):
        cx, cz = (u0 + u1) / 2, (v0 + v1) / 2
        ox0, ox1, oz0, oz1 = line_outer
        inside_outer = ox0 < cx < ox1 and oz0 < cz < oz1
        inside_inner = ox0 + w < cx < ox1 - w and oz0 + w < cz < oz1 - w
        if inside_outer and not inside_inner:
            return 1
        # Bench work-zone line, broken where the walkway is.
        if -3.4 < cz < -3.4 + w and (cx < -1.2 or cx > 1.2) and abs(cx) < 6.6:
            return 1
        return 0

    xs = sorted(set(xs) | {-6.6, 6.6})
    grid_surface(
        "Floor", xs, zs, lambda u, v: (u, 0.0, v), (0, 1, 0), floor_cell,
        [lib["epoxy"], lib["safety_line"]], ctx, col, "floor", 2.4,
    )

    # ---------------------------------------------------------------- walls
    dado = 1.1
    clad, dark = lib["cladding"], lib["wall_dark"]

    def wall_cell(holes):
        def f(u0, u1, v0, v1):
            cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
            for (a0, a1, b0, b1) in holes:
                if a0 < cu < a1 and b0 < cv < b1:
                    return None
            return 1 if cv < dado else 0
        return f

    ys = [0.0, dado, C.HEIGHT]
    # Back wall (z = -5), faces +z.
    grid_surface(
        "Wall_back", [C.X_MIN, C.X_MAX], ys, lambda u, v: (u, v, C.Z_BACK), (0, 0, 1),
        wall_cell([]), [clad, dark], ctx, col, "shell", 2.0,
    )
    # Left wall (x = -7), faces +x.
    grid_surface(
        "Wall_left", [C.Z_BACK, C.Z_FRONT], ys, lambda u, v: (C.X_MIN, v, u), (1, 0, 0),
        wall_cell([]), [clad, dark], ctx, col, "shell", 2.0,
    )
    # Right wall (x = 7) with ribbon windows, faces -x.
    holes = []
    zcuts = {C.Z_BACK, C.Z_FRONT}
    for cz, ww in WINDOWS_Z:
        holes.append((cz - ww / 2, cz + ww / 2, WINDOW_Y[0], WINDOW_Y[1]))
        zcuts |= {cz - ww / 2, cz + ww / 2}
    grid_surface(
        "Wall_right", sorted(zcuts), sorted(set(ys) | set(WINDOW_Y)), lambda u, v: (C.X_MAX, v, u), (-1, 0, 0),
        wall_cell(holes), [clad, dark], ctx, col, "shell", 2.0,
    )
    # Front wall (z = 5) with the roller door opening, faces -z.
    grid_surface(
        "Wall_front", sorted({C.X_MIN, C.X_MAX, *DOOR_X}), sorted(set(ys) | {DOOR_TOP}),
        lambda u, v: (u, v, C.Z_FRONT), (0, 0, -1),
        wall_cell([(DOOR_X[0], DOOR_X[1], 0.0, DOOR_TOP)]), [clad, dark], ctx, col, "shell", 2.0,
    )

    # Skirting along all four walls.
    sk = lib["skirting"]
    parts = [
        box("Skirt_b", (0, 0.05, C.Z_BACK + 0.008), (14.0, 0.1, 0.016), sk, col, 0.002, lm="shell"),
        box("Skirt_l", (C.X_MIN + 0.008, 0.05, 0), (0.016, 0.1, 10.0), sk, col, 0.002, lm="shell"),
        box("Skirt_r", (C.X_MAX - 0.008, 0.05, 0), (0.016, 0.1, 10.0), sk, col, 0.002, lm="shell"),
        box("Skirt_f1", ((C.X_MIN + DOOR_X[0]) / 2, 0.05, C.Z_FRONT - 0.008), (DOOR_X[0] - C.X_MIN, 0.1, 0.016), sk, col, 0.002, lm="shell"),
        box("Skirt_f2", ((C.X_MAX + DOOR_X[1]) / 2, 0.05, C.Z_FRONT - 0.008), (C.X_MAX - DOOR_X[1], 0.1, 0.016), sk, col, 0.002, lm="shell"),
    ]
    join(parts, "Skirting")

    # ---------------------------------------------------------------- ceiling
    grid_surface(
        "Ceiling", [C.X_MIN, C.X_MAX], [C.Z_BACK, C.Z_FRONT], lambda u, v: (u, C.HEIGHT, v), (0, -1, 0),
        lambda *a: 0, [lib["ceiling"]], ctx, col, "shell", 1.6,
    )

    # Portal frames: roof beams across the width, columns against the side walls.
    beam = lib["beam"]
    steel = []
    d, fw, tf, tw = 0.36, 0.18, 0.016, 0.01
    for i, bz in enumerate(BEAM_Z):
        y0 = C.HEIGHT - d
        steel += [
            box(f"Beam{i}_top", (0, C.HEIGHT - tf / 2, bz), (14.0, tf, fw), beam, col, 0.002, lm="shell"),
            box(f"Beam{i}_web", (0, y0 + d / 2, bz), (14.0, d - 2 * tf, tw), beam, col, 0.0015, lm="shell"),
            box(f"Beam{i}_bot", (0, y0 + tf / 2, bz), (14.0, tf, fw), beam, col, 0.002, lm="shell"),
        ]
        for side in (-1, 1):
            x_face = side * (7.0 - 0.0)
            cx = x_face - side * (d / 2)
            steel += [
                box(f"Col{i}{side}_f1", (x_face - side * tf / 2, (C.HEIGHT - d) / 2, bz), (tf, C.HEIGHT - d, fw), beam, col, 0.002, lm="shell"),
                box(f"Col{i}{side}_w", (cx, (C.HEIGHT - d) / 2, bz), (d - 2 * tf, C.HEIGHT - d, tw), beam, col, 0.0015, lm="shell"),
                box(f"Col{i}{side}_f2", (x_face - side * (d - tf / 2), (C.HEIGHT - d) / 2, bz), (tf, C.HEIGHT - d, fw), beam, col, 0.002, lm="shell"),
                box(f"Col{i}{side}_base", (x_face - side * d / 2, 0.01, bz), (d + 0.06, 0.02, fw + 0.08), beam, col, 0.002, lm="shell"),
            ]
    join(steel, "Steel_frame")

    # Ventilation duct along the back half, with hangers.
    galv = lib["steel_galv"]
    duct = [cylinder("Duct", (0, 4.08, -2.75), 0.17, 13.9, galv, col, axis="x", segments=40, lm="shell", uv_tile=1.0)]
    for k in range(7):
        x = -6.0 + k * 2.0
        duct.append(cylinder(f"Duct_band{k}", (x, 4.08, -2.75), 0.176, 0.03, galv, col, axis="x", segments=40, lm="shell"))
        duct.append(box(f"Duct_rod{k}", (x, 4.37, -2.75), (0.008, 0.26, 0.008), galv, col, 0.0, lm="shell"))
    join(duct, "Duct")

    # Cable tray under the deck from the back wall to the pit wall gantry.
    tray = []
    tx, ty = -1.25, 4.0
    tray.append(box("CT_base", (tx, ty, -0.2), (0.3, 0.004, 9.6), galv, col, 0.0, lm="shell"))
    for s in (-1, 1):
        tray.append(box(f"CT_side{s}", (tx + s * 0.15, ty + 0.03, -0.2), (0.004, 0.06, 9.6), galv, col, 0.0, lm="shell"))
    for k in range(9):
        z = -4.6 + k * 1.15
        for s in (-1, 1):
            tray.append(box(f"CT_rod{k}{s}", (tx + s * 0.17, (ty + C.HEIGHT) / 2, z), (0.008, C.HEIGHT - ty, 0.008), galv, col, 0.0, lm="shell"))
        tray.append(box(f"CT_strut{k}", (tx, ty - 0.012, z), (0.38, 0.02, 0.04), galv, col, 0.001, lm="shell"))
    join(tray, "Ceiling_tray")
    cables = []
    for i, (dx, r, m) in enumerate(((-0.08, 0.012, "cable_black"), (-0.04, 0.009, "cable_grey"), (0.0, 0.014, "cable_black"), (0.05, 0.008, "cable_orange"), (0.09, 0.011, "cable_black"))):
        cables.append(cylinder(f"CT_cable{i}", (tx + dx, ty + 0.004 + r, -0.2), r, 9.55, lib[m], col, axis="z", segments=10, lm="shell"))
    # Drop to the gantry: a bundle in black braided sleeve.
    cables.append(cylinder("CT_drop", (tx, (ty + 2.36) / 2, 2.47), 0.022, ty - 2.36, lib["cable_black"], col, axis="y", segments=12, lm="shell"))
    join(cables, "Ceiling_cables")

    # ---------------------------------------------------------------- roller door
    door = lib["shutter"]
    shutter = grid_surface(
        "Roller_door", [DOOR_X[0], DOOR_X[1]], [0.0, DOOR_TOP], lambda u, v: (u, v, C.Z_FRONT - 0.04), (0, 0, -1),
        lambda *a: 0, [door], ctx, col, "shell", 1.2,
    )
    shutter["lm"] = "shell"
    rails = lib["alu_dark"]
    frame = []
    for s in (-1, 1):
        frame.append(box(f"Door_rail{s}", (s * (DOOR_X[1] + 0.05), DOOR_TOP / 2, C.Z_FRONT - 0.06), (0.1, DOOR_TOP, 0.12), rails, col, 0.004, lm="shell"))
    frame.append(box("Door_coil", (0, DOOR_TOP + 0.24, C.Z_FRONT - 0.22), (7.3, 0.46, 0.44), lib["powder_grey"], col, 0.01, lm="shell"))
    frame.append(box("Door_bar", (0, 0.035, C.Z_FRONT - 0.07), (7.0, 0.07, 0.05), rails, col, 0.004, lm="shell"))
    frame.append(box("Door_handle", (0, 0.85, C.Z_FRONT - 0.09), (0.5, 0.04, 0.03), lib["alu_brushed"], col, 0.008, lm="shell"))
    join(frame, "Door_frame")

    # ---------------------------------------------------------------- windows
    wf, glass = lib["window_frame"], lib["glass"]
    for i, (cz, ww) in enumerate(WINDOWS_Z):
        z0, z1 = cz - ww / 2, cz + ww / 2
        y0, y1 = WINDOW_Y
        parts = [
            box(f"Win{i}_sill", (C.X_MAX - 0.09, y0 - 0.02, cz), (0.18, 0.04, ww + 0.06), wf, col, 0.004, lm="shell"),
            box(f"Win{i}_head", (C.X_MAX - 0.03, y1 - 0.025, cz), (0.06, 0.05, ww), wf, col, 0.003, lm="shell"),
            box(f"Win{i}_l", (C.X_MAX - 0.03, (y0 + y1) / 2, z0 + 0.025), (0.06, y1 - y0, 0.05), wf, col, 0.003, lm="shell"),
            box(f"Win{i}_r", (C.X_MAX - 0.03, (y0 + y1) / 2, z1 - 0.025), (0.06, y1 - y0, 0.05), wf, col, 0.003, lm="shell"),
        ]
        n = 3
        for k in range(1, n):
            z = z0 + ww * k / n
            parts.append(box(f"Win{i}_m{k}", (C.X_MAX - 0.03, (y0 + y1) / 2, z), (0.06, y1 - y0, 0.04), wf, col, 0.003, lm="shell"))
        # Reveal: wall thickness around the opening.
        parts.append(box(f"Win{i}_rev_t", (C.X_MAX + 0.08, y1 + 0.01, cz), (0.16, 0.02, ww), lib["cladding"], col, 0.0, lm="shell"))
        parts.append(box(f"Win{i}_rev_b", (C.X_MAX + 0.08, y0 - 0.01, cz), (0.16, 0.02, ww), lib["cladding"], col, 0.0, lm="shell"))
        join(parts, f"Window{i}_frame")
        g = grid_surface(
            f"Window{i}_glass", [z0, z1], [y0, y1], lambda u, v: (C.X_MAX + 0.02, v, u), (-1, 0, 0),
            lambda *a: 0, [glass], ctx, ctx.col("glass"), None, 1.0,
        )
        g["kv_role"] = "glass"
        if "lm" in g:
            del g["lm"]

    # Smoke detectors.
    for i, (x, z) in enumerate(((-3.0, -1.0), (3.2, 1.0))):
        cylinder(f"Smoke{i}", (x, C.HEIGHT - 0.02, z), 0.055, 0.04, lib["plastic_white"], col, segments=24, bevel=0.006, lm="shell")
