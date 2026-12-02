"""Back wall: workbench with ESD mat, laptop, phone stand, task lamp, tool panel,
shelving, tool cabinet and wall services."""

from __future__ import annotations

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import context as C
from .context import Ctx
from .ph_models import duplicate, import_model, place
from .util import (
    bevel_bm,
    bm_box,
    box,
    cable,
    cylinder,
    dims_b,
    empty,
    finish_mesh,
    join,
    make_obj,
    plane,
    rot_b,
    to_b,
    vertical_edges,
)

BX0, BX1 = C.BENCH_X
BZ0, BZ1 = C.BENCH_Z
TOP = C.BENCH_TOP
PLY_T = 0.036
MAT_T = 0.003
PLY_TOP = TOP - MAT_T


def side_material(ob: bpy.types.Object, mat_side: bpy.types.Material) -> None:
    """Faces that are not horizontal get mat_side (plywood edges)."""
    me = ob.data
    me.materials.append(mat_side)
    for p in me.polygons:
        if abs(p.normal.z) < 0.9:
            p.material_index = 1


def rounded_slab(name, center, size, radius, mat, col, lm, bevel=0.0008, yaw=0.0, pitch=0.0, roll=0.0, axis=2, uv_tile=1.0):
    """Box with rounded corners about one Blender axis (2 = web up)."""
    bm = bm_box(dims_b(size))
    bevel_bm(bm, radius, 8, vertical_edges(bm, axis))
    bevel_bm(bm, bevel, 1)
    me = finish_mesh(name, bm, 30.0)
    return make_obj(name, me, [mat], col, center, yaw, pitch, roll, "baked", lm, uv_tile)


def build_bench(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("bench")
    frame = lib["powder_anthracite"]

    cx = (BX0 + BX1) / 2
    cz = (BZ0 + BZ1) / 2
    L = BX1 - BX0
    D = BZ1 - BZ0

    # Plywood top with ply edges.
    top = box("Bench_top", (cx, PLY_TOP - PLY_T / 2, cz), (L, PLY_T, D), lib["plywood"], col, 0.0025, lm="bench", uv_tile=1.2)
    side_material(top, lib["plywood_edge"])

    # Steel frame: 50 mm square tube.
    t = 0.05
    parts = []
    leg_h = PLY_TOP - PLY_T
    for i, x in enumerate((BX0 + 0.04, 0.0, BX1 - 0.04)):
        for j, z in enumerate((BZ0 + 0.04, BZ1 - 0.04)):
            parts.append(box(f"Leg{i}{j}", (x, leg_h / 2 + 0.015, z), (t, leg_h - 0.03, t), frame, col, 0.004, lm="bench"))
            parts.append(cylinder(f"Foot{i}{j}", (x, 0.008, z), 0.028, 0.016, lib["rubber"], col, segments=20, bevel=0.003, lm="bench"))
    for y in (leg_h - t / 2, 0.17):
        for z in (BZ0 + 0.04, BZ1 - 0.04):
            parts.append(box(f"RailX{y:.2f}{z:.2f}", (cx, y, z), (L - 0.08, t, t), frame, col, 0.004, lm="bench"))
        for x in (BX0 + 0.04, BX1 - 0.04):
            parts.append(box(f"RailZ{y:.2f}{x:.2f}", (x, y, cz), (t, t, D - 0.08), frame, col, 0.004, lm="bench"))
    join(parts, "Bench_frame")

    shelf = box("Bench_shelf", (cx, 0.17 + t / 2 + 0.009, cz), (L - 0.12, 0.018, D - 0.1), lib["plywood"], col, 0.002, lm="bench", uv_tile=1.2)
    side_material(shelf, lib["plywood_edge"])

    # Drawer unit under the right end.
    dx0, dx1 = 0.52, 1.17
    dy0, dy1 = 0.42, leg_h - t
    dcx, dcy = (dx0 + dx1) / 2, (dy0 + dy1) / 2
    drw = [box("Drawer_body", (dcx, dcy, cz - 0.01), (dx1 - dx0, dy1 - dy0, D - 0.12), frame, col, 0.004, lm="bench")]
    n = 3
    hgt = (dy1 - dy0 - 0.02) / n
    for k in range(n):
        y = dy0 + 0.01 + hgt * (k + 0.5)
        drw.append(box(f"Drawer_front{k}", (dcx, y, BZ1 - 0.052), (dx1 - dx0 - 0.02, hgt - 0.008, 0.018), lib["powder_grey"], col, 0.003, lm="bench"))
        drw.append(box(f"Drawer_pull{k}", (dcx, y + hgt * 0.3, BZ1 - 0.036), (0.22, 0.014, 0.018), lib["alu_brushed"], col, 0.004, lm="bench"))
    join(drw, "Drawers")

    # ESD mat with rounded corners and a ground stud.
    mx0, mx1 = -1.08, 1.08
    mz0, mz1 = BZ0 + 0.06, BZ1 - 0.04
    rounded_slab("ESD_mat", ((mx0 + mx1) / 2, PLY_TOP + MAT_T / 2, (mz0 + mz1) / 2), (mx1 - mx0, MAT_T, mz1 - mz0), 0.012, lib["esd_mat"], col, "bench", 0.0006, uv_tile=0.6)
    cylinder("ESD_stud", (mx1 - 0.05, TOP + 0.003, mz0 + 0.05), 0.007, 0.006, lib["chrome"], col, segments=16, bevel=0.001, lm="bench")

    # Power strip along the back edge with a lit rocker switch.
    ps_y = TOP + 0.022
    strip = [box("Strip_body", (-0.15, ps_y, BZ0 + 0.035), (0.56, 0.044, 0.05), lib["plastic_black"], col, 0.006, lm="bench")]
    for k in range(5):
        x = -0.38 + k * 0.09
        strip.append(cylinder(f"Strip_socket{k}", (x, ps_y + 0.0225, BZ0 + 0.035), 0.017, 0.002, lib["plastic_grey"], col, segments=24, lm="bench"))
    join(strip, "Power_strip")
    box("LED_strip_switch", (0.09, ps_y + 0.0235, BZ0 + 0.035), (0.022, 0.004, 0.014), lib["led_red"], ctx.col("leds"), 0.0015, lm=None, role="led")

    build_laptop(ctx)
    build_phone(ctx)
    build_bench_props(ctx)

    # Anchor: centre of the clear 1.2 x 0.6 m area on the mat.
    empty("ANCHOR_HALO", C.ANCHOR_HALO, ctx.col("anchors"))


def build_laptop(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("bench")
    # 14-inch class laptop with a 16:10 panel, lid open 112 degrees.
    W, Dp, Hb = 0.312, 0.221, 0.0155
    lid_t = 0.0058
    open_deg = 112.0
    pos = (-0.86, TOP, -4.6)
    yaw = 24.0
    base_m = Matrix.Translation(to_b(pos)) @ rot_b(yaw).to_matrix().to_4x4()

    objs = [rounded_slab("Laptop_base", (0, Hb / 2, 0), (W, Hb, Dp), 0.012, lib["alu_space_grey"], col, "bench", 0.0012)]
    objs.append(box("Laptop_kbwell", (0, Hb + 0.0002, -0.035), (0.272, 0.0006, 0.104), lib["plastic_black"], col, 0.0, lm="bench"))
    pitch, kw = 0.0182, 0.0158
    for r, count in enumerate((14, 14, 13, 12, 11)):
        z = -0.08 + r * pitch
        span = (count - 1) * pitch
        for k in range(count):
            objs.append(box(f"Key{r}_{k}", (-span / 2 + k * pitch, Hb + 0.0007, z), (kw, 0.0012, kw * 0.92), lib["plastic_black"], col, 0.0012, segments=1, lm="bench"))
    objs.append(box("Key_space", (0, Hb + 0.0007, -0.08 + 5 * pitch), (0.1, 0.0012, kw * 0.92), lib["plastic_black"], col, 0.0012, segments=1, lm="bench"))
    objs.append(box("Laptop_pad", (0, Hb + 0.0002, 0.067), (0.13, 0.0006, 0.078), lib["plastic_black_gloss"], col, 0.002, segments=1, lm="bench"))
    base = join(objs, "Laptop_body")
    base.matrix_world = base_m @ base.matrix_world

    # Lid modelled closed (inner face down at y = 0), then opened about the hinge.
    lid = rounded_slab("Laptop_lid", (0, lid_t / 2, 0), (W, lid_t, Dp), 0.012, lib["alu_space_grey"], col, "bench", 0.001)
    bez = box("Laptop_bezel", (0, -0.0004, 0), (W - 0.004, 0.0008, Dp - 0.004), lib["plastic_black_gloss"], col, 0.0, lm="bench")
    lid_obj = join([lid, bez], "Laptop_lid")
    hinge = Vector((0.0, Dp / 2, Hb))  # back edge (web z = -Dp/2), Blender coords
    lid_m = (
        base_m
        @ Matrix.Translation(hinge)
        @ Matrix.Rotation(math.radians(-open_deg), 4, "X")
        @ Matrix.Translation(-hinge)
        @ Matrix.Translation(to_b((0, Hb, 0)))
    )
    lid_obj.matrix_world = lid_m @ lid_obj.matrix_world

    # Display: 16:10 active area on the lid's inner face. Screen up = towards
    # the free edge (web +z of the closed lid), screen normal = lid -y.
    sw, sh = 0.2976, 0.186
    scr = plane("SCREEN_LAPTOP", (0, 0, 0), sw, sh, lib["screen"], ctx.col("screens"), facing="+z", role="screen", lm=None, unit_uv=True)
    scr.matrix_world = lid_m @ Matrix.Translation(to_b((0, -0.0009, 0.0065))) @ Matrix.Rotation(math.radians(90), 4, "X")
    ctx.screens["SCREEN_LAPTOP"] = {"w": sw, "h": sh}
    bpy.context.view_layer.update()


def build_phone(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("bench")
    pos = (0.86, TOP, -4.66)
    yaw = -20.0
    lean = 18.0  # degrees back from vertical
    m = Matrix.Translation(to_b(pos)) @ rot_b(yaw).to_matrix().to_4x4()

    # Aluminium stand: base plate, inclined back, front lip.
    stand = []
    stand.append(rounded_slab("Stand_base", (0, 0.004, 0.0), (0.085, 0.008, 0.1), 0.01, lib["alu_brushed"], col, "bench", 0.0012))
    back = rounded_slab("Stand_back", (0, 0.06, 0.0), (0.07, 0.12, 0.006), 0.006, lib["alu_brushed"], col, "bench", 0.001, axis=1)
    stand.append(back)
    stand.append(box("Stand_lip", (0, 0.017, 0.022), (0.07, 0.012, 0.006), lib["alu_brushed"], col, 0.0015, lm="bench"))
    stand.append(box("Stand_pad", (0, 0.009, 0.0), (0.06, 0.002, 0.08), lib["rubber"], col, 0.001, lm="bench"))
    # Tilt the back plate about its foot.
    pivot = to_b((0, 0.008, 0.0))
    back.matrix_world = (
        Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(-lean), 4, "X") @ Matrix.Translation(-pivot) @ back.matrix_world
    )
    bpy.context.view_layer.update()
    st = join(stand, "Phone_stand")
    st.matrix_world = m @ st.matrix_world

    # Phone resting on the lip, leaning on the back plate.
    pw, ph, pt = 0.0716, 0.1476, 0.0078
    phone = rounded_slab("Phone_body", (0, ph / 2, 0), (pw, ph, pt), 0.0095, lib["alu_dark"], col, "bench", 0.0012, axis=1)
    glass = rounded_slab("Phone_glass", (0, ph / 2, pt / 2 + 0.0002), (pw - 0.0012, ph - 0.0012, 0.0006), 0.009, lib["plastic_black_gloss"], col, "bench", 0.0002, axis=1)
    ph_obj = join([phone, glass], "Phone")
    sw, sh = 0.0665, 0.0665 * 844 / 390
    scr = plane("SCREEN_PHONE", (0, ph / 2, pt / 2 + 0.0006), sw, sh, lib["screen"], ctx.col("screens"), facing="+z", role="screen", lm=None, unit_uv=True)
    ctx.screens["SCREEN_PHONE"] = {"w": sw, "h": sh}
    anchor = empty("ANCHOR_PHONE", (0, ph / 2, 0), ctx.col("anchors"))
    # Pose: phone bottom on the lip, leaning back like the stand.
    pose = m @ Matrix.Translation(to_b((0, 0.0125, 0.012))) @ Matrix.Rotation(math.radians(-lean), 4, "X")
    for o in (ph_obj, scr, anchor):
        o.matrix_world = pose @ o.matrix_world
    bpy.context.view_layer.update()


def build_bench_props(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("bench")

    # Task lamp clamped at the back right, head over the clear area.
    lamp = import_model(ctx.model("desk_lamp_arm_01"), "Task_lamp", col, max_tris=12000)
    place(lamp, (0.68, TOP, -4.87), yaw=119.0, scale=0.82, lm="bench")

    # Soldering station and iron stand on the right.
    sold = [
        box("Solder_body", (0.98, TOP + 0.045, -4.85), (0.13, 0.09, 0.15), lib["plastic_grey"], col, 0.006, lm="bench"),
        box("Solder_face", (0.98, TOP + 0.05, -4.774), (0.11, 0.06, 0.002), lib["plastic_black_gloss"], col, 0.001, lm="bench"),
        cylinder("Solder_knob", (1.005, TOP + 0.04, -4.769), 0.012, 0.012, lib["plastic_black"], col, axis="z", segments=20, bevel=0.002, lm="bench"),
        cylinder("Iron_holder", (0.82, TOP + 0.05, -4.86), 0.016, 0.07, lib["chrome"], col, segments=20, lm="bench", pitch=-35.0),
        cylinder("Iron_base", (0.82, TOP + 0.008, -4.86), 0.04, 0.016, lib["plastic_black"], col, segments=24, bevel=0.003, lm="bench"),
    ]
    join(sold, "Solder_station")
    box("LED_solder", (0.945, TOP + 0.065, -4.772), (0.006, 0.004, 0.002), lib["led_amber"], ctx.col("leds"), 0.0008, lm=None, role="led")

    # Spool of solder and a tape measure.
    cylinder("Solder_spool", (1.12, TOP + 0.02, -4.7), 0.03, 0.04, lib["alu_dark"], col, segments=28, bevel=0.002, lm="bench")
    tape = import_model(ctx.model("measuring_tape_01"), "Tape_measure", col)
    place(tape, (-0.66, TOP, -4.9), yaw=75.0, lm="bench")

    # Small parts organiser on the left behind the laptop.
    org = [box("Organiser_body", (-1.08, TOP + 0.06, -4.86), (0.24, 0.12, 0.12), lib["bin_grey"], col, 0.004, lm="bench")]
    for r in range(3):
        for k in range(4):
            org.append(box(f"Org_drawer{r}{k}", (-1.08 - 0.09 + k * 0.06, TOP + 0.022 + r * 0.038, -4.797), (0.054, 0.032, 0.006), lib["plastic_white"], col, 0.002, lm="bench"))
    join(org, "Organiser")

    # Cables: laptop charger to the strip, soldering iron lead, lamp cord.
    T = TOP + 0.0025
    cable("Cable_laptop", [(-0.71, T + 0.004, -4.62), (-0.62, T, -4.7), (-0.56, T, -4.84), (-0.44, T, -4.9), (-0.38, TOP + 0.018, -4.915)], 0.0025, lib["cable_black"], col, "bench")
    cable("Cable_iron", [(0.95, TOP + 0.03, -4.775), (0.9, T, -4.72), (0.86, T, -4.78), (0.82, TOP + 0.03, -4.83)], 0.0022, lib["cable_grey"], col, "bench")
    cable("Cable_lamp", [(0.62, T, -4.9), (0.45, T, -4.93), (0.25, T, -4.93), (0.1, TOP + 0.018, -4.92)], 0.0022, lib["cable_black"], col, "bench")
    cable("Cable_strip", [(-0.43, TOP + 0.02, -4.93), (-0.5, TOP - 0.02, -4.955), (-0.5, 0.6, -4.955), (-0.5, 0.25, -4.95), (-0.5, 0.02, -4.9), (-0.3, 0.006, -4.75)], 0.004, lib["cable_black"], col, "bench")

    # Tool panel on the wall.
    build_tool_panel(ctx)

    from . import detail

    detail.bench_clutter(ctx)


def build_tool_panel(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("bench")
    x0, x1, y0, y1 = -1.25, 1.25, 1.18, 2.28
    zf = C.Z_BACK + 0.028
    face = plane("Tool_panel", ((x0 + x1) / 2, (y0 + y1) / 2, zf), x1 - x0, y1 - y0, lib["pegboard"], col, facing="+z", lm="bench", uv_tile=None, unit_uv=True)
    # Holes: one per UV tile at a 38 mm pitch.
    uv = face.data.uv_layers[0].data
    for d in uv:
        d.uv = (d.uv[0] * (x1 - x0) / 0.038, d.uv[1] * (y1 - y0) / 0.038)
    rim = []
    for s in (-1, 1):
        rim.append(box(f"Panel_rim_v{s}", ((x0 + x1) / 2 + s * (x1 - x0) / 2, (y0 + y1) / 2, zf - 0.012), (0.004, y1 - y0, 0.024), lib["powder_anthracite"], col, 0.001, lm="bench"))
        rim.append(box(f"Panel_rim_h{s}", ((x0 + x1) / 2, (y0 + y1) / 2 + s * (y1 - y0) / 2, zf - 0.012), (x1 - x0, 0.004, 0.024), lib["powder_anthracite"], col, 0.001, lm="bench"))
    join(rim, "Tool_panel_rim")

    hooks = []

    def hook(x, y, length=0.05):
        hooks.append(cylinder(f"Hook{len(hooks)}", (x, y, zf + length / 2), 0.0022, length, lib["chrome"], col, axis="z", segments=8, lm="bench"))

    # Spanners, graduated.
    wr = import_model(ctx.model("combination_wrench"), "Spanner0", col)
    spanners = [wr] + [duplicate(wr, f"Spanner{k}") for k in range(1, 6)]
    for k, o in enumerate(spanners):
        s = 0.62 + k * 0.09
        x = 0.42 + k * 0.075
        place(o, (x, 2.1 - 0.337 * s / 2, zf + 0.012), pitch=90.0, scale=s, lm="bench")
        hook(x, 2.12)
    # Pliers and water-pump pliers.
    pl = import_model(ctx.model("pliers"), "Pliers", col)
    place(pl, (-0.1, 1.64, zf + 0.012), lm="bench")
    hook(-0.1, 1.92)
    tg = import_model(ctx.model("tongue_groove_pliers"), "Pump_pliers", col)
    place(tg, (0.12, 1.66, zf + 0.012), pitch=90.0, lm="bench")
    hook(0.12, 1.92)
    # Screwdrivers in a row.
    sd = import_model(ctx.model("screwdrivers_02"), "Screwdrivers", col)
    place(sd, (-0.62, 1.68, zf + 0.02), pitch=90.0, lm="bench")
    sd1 = import_model(ctx.model("screwdriver"), "Screwdriver", col)
    place(sd1, (-0.82, 1.62, zf + 0.012), lm="bench")
    for x in (-0.95, -0.82, -0.62, -0.55):
        hook(x, 1.9, 0.04)
    join(hooks, "Panel_hooks")

    # Reels of wire on a rod.
    reels = [cylinder("Reel_rod", (-0.25, 2.12, zf + 0.06), 0.004, 0.12, lib["chrome"], col, axis="z", segments=8, lm="bench")]
    for k, m in enumerate(("cable_orange", "cable_black", "cable_blue")):
        reels.append(cylinder(f"Reel{k}", (-0.36 + k * 0.06, 2.12, zf + 0.05), 0.028, 0.034, lib[m], col, axis="x", segments=24, bevel=0.003, lm="bench"))
    join(reels, "Wire_reels")


def build_back_wall(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("props")
    frame = lib["powder_anthracite"]

    # Heavy-duty shelving to the right of the bench.
    sx0, sx1 = 1.62, 3.52
    sz0, sz1 = -4.97, -4.45
    sh = 2.1
    shelf = []
    for x in (sx0 + 0.02, sx1 - 0.02):
        for z in (sz0 + 0.02, sz1 - 0.02):
            shelf.append(box(f"Upright{x:.2f}{z:.2f}", (x, sh / 2, z), (0.04, sh, 0.04), frame, col, 0.003, lm="props"))
    levels = (0.12, 0.6, 1.08, 1.56, 2.02)
    for k, y in enumerate(levels):
        shelf.append(box(f"Deck{k}", ((sx0 + sx1) / 2, y, (sz0 + sz1) / 2), (sx1 - sx0 - 0.02, 0.025, sz1 - sz0 - 0.02), lib["steel_galv"], col, 0.002, lm="props", uv_tile=0.8))
        for z in (sz0 + 0.02, sz1 - 0.02):
            shelf.append(box(f"Beam{k}{z:.2f}", ((sx0 + sx1) / 2, y - 0.03, z), (sx1 - sx0 - 0.06, 0.05, 0.03), lib["cable_orange"] if False else frame, col, 0.003, lm="props"))
    join(shelf, "Shelving")

    # Shelf contents: hard cases, bins and boxes.
    cases = lib["case_black"]
    items = []

    def hard_case(name, x, y, z, w, h, d, mat=cases):
        items.append(rounded_slab(name, (x, y + h / 2, z), (w, h, d), 0.02, mat, col, "props", 0.006))
        for s in (-1, 1):
            items.append(box(f"{name}_latch{s}", (x + s * w * 0.28, y + h * 0.62, z + d / 2 + 0.004), (0.04, 0.05, 0.012), lib["plastic_grey"], col, 0.003, lm="props"))
        items.append(box(f"{name}_handle", (x, y + h * 0.8, z + d / 2 + 0.012), (0.12, 0.02, 0.018), lib["rubber"], col, 0.006, lm="props"))

    hard_case("Case1", 2.0, levels[0] + 0.0125, -4.72, 0.55, 0.22, 0.4)
    hard_case("Case2", 2.75, levels[0] + 0.0125, -4.72, 0.62, 0.3, 0.44, lib["case_orange"])
    hard_case("Case3", 1.95, levels[1] + 0.0125, -4.73, 0.45, 0.18, 0.36)
    hard_case("Case4", 2.0, levels[1] + 0.0125 + 0.18, -4.73, 0.42, 0.14, 0.34)
    for k in range(4):
        x = 2.5 + k * 0.24
        y = levels[1] + 0.0125
        items.append(box(f"Bin{k}", (x, y + 0.08, -4.68), (0.21, 0.16, 0.36), lib["bin_grey"], col, 0.006, lm="props"))
        items.append(box(f"Bin{k}_label", (x, y + 0.12, -4.498), (0.1, 0.03, 0.002), lib["plastic_white"], col, 0.0, lm="props"))
    for k in range(5):
        x = 1.8 + k * 0.33
        y = levels[2] + 0.0125
        items.append(box(f"BinB{k}", (x, y + 0.1, -4.68), (0.28, 0.2, 0.38), lib["bin_grey"] if k % 2 else lib["plastic_black"], col, 0.006, lm="props"))
    # Cable reel and coils on the top shelves.
    items.append(cylinder("Coil_a", (2.0, levels[3] + 0.0125 + 0.05, -4.7), 0.16, 0.1, lib["cable_black"], col, segments=32, bevel=0.03, lm="props"))
    items.append(cylinder("Coil_b", (2.45, levels[3] + 0.0125 + 0.04, -4.7), 0.13, 0.08, lib["cable_orange"], col, segments=32, bevel=0.025, lm="props"))
    join(items, "Shelf_items")

    cb = import_model(ctx.model("cardboard_box_01"), "Box_a", col, max_tris=2500)
    cb2 = duplicate(cb, "Box_b")
    cb3 = duplicate(cb, "Box_c")
    place(cb, (3.05, levels[3] + 0.0125, -4.72), yaw=90.0, scale=0.85, lm="props")
    place(cb2, (2.95, levels[4] + 0.0125, -4.72), yaw=93.0, scale=0.8, lm="props")
    place(cb3, (2.05, levels[4] + 0.0125, -4.72), yaw=88.0, scale=0.75, lm="props")

    # Tool cabinet to the left of the bench.
    tx0, tx1 = -2.4, -1.62
    tz0, tz1 = -4.96, -4.48
    th = 1.02
    cab = [box("Cab_body", ((tx0 + tx1) / 2, 0.1 + (th - 0.1) / 2, (tz0 + tz1) / 2), (tx1 - tx0, th - 0.1, tz1 - tz0), frame, col, 0.006, lm="props")]
    nd = 7
    for k in range(nd):
        hh = (th - 0.16) / nd
        y = 0.13 + hh * (k + 0.5)
        cab.append(box(f"Cab_drawer{k}", ((tx0 + tx1) / 2, y, tz1 + 0.006), (tx1 - tx0 - 0.04, hh - 0.01, 0.014), lib["powder_grey"], col, 0.003, lm="props"))
        cab.append(box(f"Cab_pull{k}", ((tx0 + tx1) / 2, y + hh * 0.32, tz1 + 0.018), (tx1 - tx0 - 0.12, 0.012, 0.012), lib["alu_brushed"], col, 0.004, lm="props"))
    cab.append(box("Cab_top", ((tx0 + tx1) / 2, th + 0.01, (tz0 + tz1) / 2), (tx1 - tx0 + 0.01, 0.02, tz1 - tz0 + 0.01), lib["rubber"], col, 0.004, lm="props"))
    for x in (tx0 + 0.06, tx1 - 0.06):
        for z in (tz0 + 0.06, tz1 - 0.06):
            cab.append(cylinder(f"Caster{x:.2f}{z:.2f}", (x, 0.05, z), 0.045, 0.03, lib["rubber"], col, axis="x", segments=20, bevel=0.006, lm="props"))
            cab.append(box(f"Caster_fork{x:.2f}{z:.2f}", (x, 0.085, z), (0.04, 0.03, 0.06), lib["chrome"], col, 0.003, lm="props"))
    join(cab, "Tool_cabinet")

    tb = [
        rounded_slab("Toolbox", (-2.0, th + 0.02 + 0.09, -4.72), (0.5, 0.18, 0.24), 0.015, lib["case_black"], col, "props", 0.004),
        box("Toolbox_handle", (-2.0, th + 0.02 + 0.2, -4.72), (0.3, 0.02, 0.03), lib["plastic_grey"], col, 0.006, lm="props"),
    ]
    join(tb, "Toolbox")

    # Distribution board and conduits.
    pb = import_model(ctx.model("power_box_01"), "Distribution_board", col, max_tris=6000)
    place(pb, (-4.6, 1.2, C.Z_BACK + 0.05), lm="props")

    conduit = lib["plastic_grey"]
    cond = []
    for x, y_bot in ((-4.6, 1.72), (-4.5, 1.72), (1.38, 1.0)):
        cond.append(cylinder(f"Conduit{x:.2f}", (x, (y_bot + 3.25) / 2, C.Z_BACK + 0.03), 0.014, 3.25 - y_bot, conduit, col, segments=12, lm="props"))
    join(cond, "Conduits")

    # Wall cable tray at 3.25 m, full width, on brackets.
    galv = lib["steel_galv"]
    wt = []
    ty = 3.25
    wt.append(box("WT_base", (0, ty, C.Z_BACK + 0.13), (13.9, 0.004, 0.22), galv, col, 0.0, lm="props"))
    wt.append(box("WT_lip", (0, ty + 0.03, C.Z_BACK + 0.24), (13.9, 0.06, 0.004), galv, col, 0.0, lm="props"))
    for k in range(12):
        x = -6.6 + k * 1.2
        wt.append(box(f"WT_bracket{k}", (x, ty - 0.03, C.Z_BACK + 0.13), (0.04, 0.06, 0.26), galv, col, 0.002, lm="props"))
    for i, (dz, r, m) in enumerate(((0.06, 0.011, "cable_black"), (0.1, 0.008, "cable_grey"), (0.14, 0.013, "cable_black"), (0.18, 0.009, "cable_orange"))):
        wt.append(cylinder(f"WT_cable{i}", (0, ty + 0.002 + r, C.Z_BACK + 0.02 + dz), r, 13.85, lib[m], col, axis="x", segments=10, lm="props"))
    join(wt, "Wall_tray")

    # Fire extinguisher on a bracket by the cabinet.
    fe = [
        cylinder("FE_body", (-5.9, 0.62, C.Z_BACK + 0.1), 0.075, 0.52, lib["paint_red"], col, segments=32, bevel=0.03, lm="props"),
        cylinder("FE_neck", (-5.9, 0.92, C.Z_BACK + 0.1), 0.022, 0.06, lib["chrome"], col, segments=16, lm="props"),
        box("FE_head", (-5.9, 0.97, C.Z_BACK + 0.1), (0.12, 0.03, 0.03), lib["plastic_black"], col, 0.006, lm="props"),
        cylinder("FE_hose", (-5.83, 0.7, C.Z_BACK + 0.17), 0.009, 0.5, lib["rubber"], col, segments=10, lm="props", roll=8.0),
        box("FE_bracket", (-5.9, 0.75, C.Z_BACK + 0.015), (0.06, 0.4, 0.03), lib["powder_anthracite"], col, 0.003, lm="props"),
        box("FE_sign", (-5.9, 1.25, C.Z_BACK + 0.004), (0.2, 0.2, 0.004), lib["paint_red"], col, 0.002, lm="props"),
    ]
    join(fe, "Extinguisher")
