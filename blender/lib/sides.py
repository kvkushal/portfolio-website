"""Side walls and ceiling fixtures: the TV wall (left), the plant shelf and
wheel stack (right), overhead LED battens and a CCTV camera."""

from __future__ import annotations

import math

import bpy
from mathutils import Matrix

from . import context as C
from .context import Ctx
from .ph_models import import_model, place
from .pitwall import torus
from .util import box, cylinder, empty, join, plane, rot_b, to_b

TV_CENTER_Z = 0.3
TV_W = 1.21
TV_H = TV_W * 9 / 16  # exactly 16:9 (SCREEN_SPECS 1280 x 720)
TUBES = (
    # (name, x, z) diffuser centres; length runs along x.
    ("TUBE_A1", -4.2, -3.5),
    ("TUBE_A2", 0.0, -3.5),
    ("TUBE_A3", 4.2, -3.5),
    ("TUBE_B1", -4.2, 0.35),
    ("TUBE_B2", 0.0, 0.35),
    ("TUBE_B3", 4.2, 0.35),
)
TUBE_Y = 3.66
TUBE_LEN = 1.5


def build_tv_wall(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("props")
    x_wall = C.X_MIN
    # Felt backboard.
    box("TV_backboard", (x_wall + 0.015, 2.15, TV_CENTER_Z), (0.03, 1.8, 3.1), lib["acoustic"], col, 0.004, lm="props", uv_tile=0.8)
    pitch_z, pitch_y = TV_W + 0.016 + 0.03, TV_H + 0.016 + 0.03
    layout = {
        "SCREEN_TV_1": (+pitch_z / 2, 2.15 + pitch_y / 2),
        "SCREEN_TV_2": (-pitch_z / 2, 2.15 + pitch_y / 2),
        "SCREEN_TV_3": (+pitch_z / 2, 2.15 - pitch_y / 2),
        "SCREEN_TV_4": (-pitch_z / 2, 2.15 - pitch_y / 2),
    }
    for name, (dz, y) in layout.items():
        x = x_wall + 0.03 + 0.045
        m = Matrix.Translation(to_b((x, y, TV_CENTER_Z + dz))) @ rot_b(90.0).to_matrix().to_4x4()
        parts = [
            box(f"{name}_frame", (0, 0, -0.02), (TV_W + 0.016, TV_H + 0.016, 0.04), lib["bezel"], col, 0.003, lm="props"),
            box(f"{name}_back", (0, 0, -0.04), (TV_W * 0.7, TV_H * 0.6, 0.012), lib["plastic_black"], col, 0.006, lm="props"),
        ]
        tv = join(parts, f"TV_{name[-1]}")
        tv.matrix_world = m @ tv.matrix_world
        scr = plane(name, (0, 0, 0), TV_W, TV_H, lib["screen"], ctx.col("screens"), facing="+z", role="screen", lm=None, unit_uv=True)
        scr.matrix_world = m @ Matrix.Translation(to_b((0, 0, 0.0006)))
        ctx.screens[name] = {"w": TV_W, "h": TV_H}
        led = box(f"LED_tv{name[-1]}", (TV_W / 2 - 0.02, -TV_H / 2 - 0.004, 0.001), (0.004, 0.002, 0.001), lib["led_red"], ctx.col("leds"), 0.0, lm=None, role="led")
        led.matrix_world = m @ led.matrix_world

    # Equipment cabinet under the TVs with a switch and two players.
    cx = x_wall + 0.25
    cab = [box("AV_cabinet", (cx, 0.32, TV_CENTER_Z), (0.48, 0.6, 2.0), lib["plastic_black"], col, 0.006, lm="props")]
    for k in range(4):
        cab.append(box(f"AV_door{k}", (cx + 0.245, 0.32, TV_CENTER_Z - 0.75 + k * 0.5), (0.012, 0.54, 0.47), lib["powder_anthracite"], col, 0.003, lm="props"))
        cab.append(box(f"AV_pull{k}", (cx + 0.256, 0.5, TV_CENTER_Z - 0.75 + k * 0.5 + 0.18), (0.012, 0.1, 0.012), lib["alu_brushed"], col, 0.003, lm="props"))
    cab.append(box("AV_switch", (cx - 0.02, 0.64, TV_CENTER_Z - 0.3), (0.3, 0.044, 0.44), lib["alu_dark"], col, 0.003, lm="props"))
    cab.append(box("AV_player1", (cx - 0.03, 0.635, TV_CENTER_Z + 0.35), (0.18, 0.035, 0.18), lib["plastic_black_gloss"], col, 0.006, lm="props"))
    cab.append(box("AV_player2", (cx - 0.03, 0.635, TV_CENTER_Z + 0.62), (0.18, 0.035, 0.18), lib["plastic_black_gloss"], col, 0.006, lm="props"))
    cab.append(box("TV_raceway", (x_wall + 0.02, 0.62 + (1.25 - 0.62) / 2, TV_CENTER_Z), (0.02, 1.25 - 0.62, 0.06), lib["plastic_grey"], col, 0.003, lm="props"))
    join(cab, "AV_rack")
    for k in range(8):
        mat = lib["led_green"] if k % 3 else lib["led_amber"]
        box(f"LED_switch{k}", (cx + 0.131, 0.65, TV_CENTER_Z - 0.48 + k * 0.045), (0.002, 0.004, 0.006), mat, ctx.col("leds"), 0.0, lm=None, role="led")
    box("LED_player1", (cx + 0.061, 0.64, TV_CENTER_Z + 0.35), (0.002, 0.003, 0.012), lib["led_blue"], ctx.col("leds"), 0.0, lm=None, role="led")
    box("LED_player2", (cx + 0.061, 0.64, TV_CENTER_Z + 0.62), (0.002, 0.003, 0.012), lib["led_white"], ctx.col("leds"), 0.0, lm=None, role="led")


def build_right_wall(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("props")
    x_wall = C.X_MAX
    # Floating oak-faced shelf on two black brackets, under the second window.
    sz = 0.15
    sy = 1.16
    depth = 0.3
    shelf = box("Plant_shelf", (x_wall - depth / 2, sy, sz), (depth, 0.036, 1.5), lib["plywood"], col, 0.003, lm="props", uv_tile=1.2)
    from .bench import side_material

    side_material(shelf, lib["plywood_edge"])
    br = []
    for z in (sz - 0.55, sz + 0.55):
        br.append(box(f"Bracket_v{z:.2f}", (x_wall - 0.012, sy - 0.12, z), (0.024, 0.24, 0.03), lib["powder_anthracite"], col, 0.003, lm="props"))
        br.append(box(f"Bracket_h{z:.2f}", (x_wall - 0.14, sy - 0.03, z), (0.26, 0.024, 0.03), lib["powder_anthracite"], col, 0.003, lm="props"))
    join(br, "Shelf_brackets")

    top = sy + 0.018
    plant = import_model(ctx.model("potted_plant_02"), "Plant", col, part_ratio={"dirt": 0.04, "pot": 0.6})
    place(plant, (x_wall - 0.17, top, sz - 0.05), yaw=30.0, scale=0.62, lm="props")
    # Anchor on the soil, centre of the pot (pot is 0.336 m tall before scaling).
    empty("ANCHOR_PLANT", (x_wall - 0.17, top + 0.336 * 0.62 * 0.88, sz - 0.05), ctx.col("anchors"))
    can = import_model(ctx.model("watering_can_metal_01"), "Watering_can", col, max_tris=4000)
    place(can, (x_wall - 0.15, top, sz + 0.5), yaw=-110.0, scale=0.75, lm="props")
    # Grow light: a short shelf above the plant with a warm LED bar under it.
    gy = 1.98
    gl = [
        box("Grow_shelf", (x_wall - 0.11, gy + 0.012, 0.1), (0.22, 0.024, 1.0), lib["powder_anthracite"], col, 0.003, lm="props"),
        box("Grow_bracket_a", (x_wall - 0.012, gy - 0.06, -0.3), (0.024, 0.14, 0.024), lib["powder_anthracite"], col, 0.002, lm="props"),
        box("Grow_bracket_b", (x_wall - 0.012, gy - 0.06, 0.5), (0.024, 0.14, 0.024), lib["powder_anthracite"], col, 0.002, lm="props"),
        box("Grow_housing", (x_wall - 0.14, gy - 0.008, 0.1), (0.04, 0.016, 0.9), lib["alu_dark"], col, 0.002, lm="props"),
        cylinder("Grow_cord", (x_wall - 0.02, gy - 0.4, 0.62), 0.0025, 0.8, lib["cable_black"], col, segments=8, lm="props"),
    ]
    join(gl, "Grow_light")
    box("LED_grow", (x_wall - 0.14, gy - 0.0165, 0.1), (0.026, 0.002, 0.86), lib["led_strip_warm"], ctx.col("leds"), 0.0, lm=None, role="led")

    # A few binders at the other end.
    books = []
    for k, (h, mat) in enumerate(((0.3, "plastic_black"), (0.29, "cable_blue"), (0.31, "plastic_grey"), (0.3, "plastic_black"))):
        books.append(box(f"Binder{k}", (x_wall - 0.15, top + h / 2, sz - 0.6 + k * 0.055), (0.24, h, 0.05), lib[mat], col, 0.004, lm="props"))
    join(books, "Binders")

    # Stack of four wheels with slick tyres near the front right.
    wheels = []
    wx, wz = 6.15, 3.3
    for k in range(4):
        y = 0.13 + k * 0.262
        wheels.append(torus(f"Tyre{k}", (wx, y, wz), 0.255, 0.13, lib["rubber"], col, segs=48, rsegs=14, lm="props"))
        wheels.append(cylinder(f"Rim{k}", (wx, y, wz), 0.2, 0.26, lib["alu_dark"], col, segments=40, lm="props"))
        wheels.append(cylinder(f"Hub{k}", (wx, y + 0.131, wz), 0.05, 0.01, lib["alu_black"], col, segments=24, bevel=0.003, lm="props"))
    join(wheels, "Wheel_stack")

    # Wall-mounted extinguisher by the front corner.
    fe = [
        cylinder("FE2_body", (x_wall - 0.1, 0.7, 4.3), 0.075, 0.52, lib["paint_red"], col, segments=32, bevel=0.03, lm="props"),
        cylinder("FE2_neck", (x_wall - 0.1, 1.0, 4.3), 0.022, 0.06, lib["chrome"], col, segments=16, lm="props"),
        box("FE2_head", (x_wall - 0.1, 1.05, 4.3), (0.03, 0.03, 0.12), lib["plastic_black"], col, 0.006, lm="props"),
        box("FE2_bracket", (x_wall - 0.015, 0.82, 4.3), (0.03, 0.4, 0.06), lib["powder_anthracite"], col, 0.003, lm="props"),
    ]
    join(fe, "Extinguisher_2")


def build_ceiling_fixtures(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("props")
    for name, x, z in TUBES:
        parts = [
            box(f"{name}_housing", (x, TUBE_Y + 0.045, z), (TUBE_LEN + 0.04, 0.06, 0.09), lib["housing_white"], col, 0.006, lm="props"),
            box(f"{name}_cap_l", (x - TUBE_LEN / 2 - 0.02, TUBE_Y + 0.02, z), (0.02, 0.05, 0.085), lib["plastic_grey"], col, 0.004, lm="props"),
            box(f"{name}_cap_r", (x + TUBE_LEN / 2 + 0.02, TUBE_Y + 0.02, z), (0.02, 0.05, 0.085), lib["plastic_grey"], col, 0.004, lm="props"),
        ]
        for s in (-1, 1):
            parts.append(cylinder(f"{name}_wire{s}", (x + s * 0.6, (TUBE_Y + 0.075 + C.HEIGHT) / 2, z), 0.0016, C.HEIGHT - TUBE_Y - 0.075, lib["chrome"], col, segments=6, lm="props"))
        parts.append(cylinder(f"{name}_cord", (x + 0.25, (TUBE_Y + 0.075 + C.HEIGHT) / 2, z + 0.02), 0.003, C.HEIGHT - TUBE_Y - 0.075, lib["cable_black"], col, segments=6, lm="props"))
        join(parts, f"{name[5:]}_fixture")
        # Opal diffuser: half cylinder under the housing.
        tube = cylinder(name, (x, TUBE_Y + 0.016, z), 0.032, TUBE_LEN, lib["tube"], ctx.col("tubes"), axis="x", segments=24, lm=None, role="tube")
        tube["tube"] = len(ctx.tube_lights)
        ctx.tube_lights.append(name)

    cam = import_model(ctx.model("security_camera_01"), "CCTV", col, max_tris=4000)
    place(cam, (-6.75, 3.7, 4.75), yaw=-140.0, lm="props")
