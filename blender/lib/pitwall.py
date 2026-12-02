"""Pit wall at the front of the garage: raised platform, long desk, monitor
gantry with the five display planes, team-radio console, headset, keyboards
and two drafting stools. Operators sit on the +z side facing -z."""

from __future__ import annotations

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import context as C
from . import detail
from .context import Ctx
from .util import bevel_bm, bm_box, box, cable, cylinder, dims_b, empty, finish_mesh, join, make_obj, plane, rot_b, to_b

GANTRY_Z = 2.47
POST_X = 2.66
TOP_Y = 2.38
MON_Y = 1.3


def torus(name, center, R, r, mat, col, segs=48, rsegs=12, lm="pit", yaw=0.0, pitch=0.0, arc=1.0):
    """Torus in the web XZ plane (axis = web Y). arc < 1 makes an open arc."""
    bm = bmesh.new()
    rings = []
    n = segs if arc >= 1 else segs + 1
    for i in range(n):
        a = 2 * math.pi * arc * i / segs
        ring = []
        for j in range(rsegs):
            b = 2 * math.pi * j / rsegs
            rr = R + r * math.cos(b)
            ring.append(bm.verts.new(to_b((rr * math.cos(a), r * math.sin(b), rr * math.sin(a)))))
        rings.append(ring)
    for i in range(len(rings) - (0 if arc >= 1 else 1)):
        a_r, b_r = rings[i], rings[(i + 1) % len(rings)]
        for j in range(rsegs):
            bm.faces.new([a_r[j], a_r[(j + 1) % rsegs], b_r[(j + 1) % rsegs], b_r[j]])
    me = finish_mesh(name, bm, 60.0)
    return make_obj(name, me, [mat], col, center, yaw, pitch, 0.0, "baked", lm, 0.2)


def sweep_rect(name, pts, width, thick, mat, col, lm="pit", center=(0, 0, 0), yaw=0.0):
    """Sweep a width x thick rectangle along a polyline in the web XY plane
    (width along web Z)."""
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        a = pts[max(i - 1, 0)]
        b = pts[min(i + 1, len(pts) - 1)]
        t = Vector((b[0] - a[0], b[1] - a[1])).normalized()
        nrm = Vector((-t.y, t.x))
        ring = []
        for (s, w) in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            x = p[0] + nrm.x * thick / 2 * s
            y = p[1] + nrm.y * thick / 2 * s
            ring.append(bm.verts.new(to_b((x, y, w * width / 2))))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for j in range(4):
            bm.faces.new([rings[i][j], rings[i][(j + 1) % 4], rings[i + 1][(j + 1) % 4], rings[i + 1][j]])
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    me = finish_mesh(name, bm, 50.0)
    return make_obj(name, me, [mat], col, center, yaw, 0.0, 0.0, "baked", lm, 0.2)


def monitor_layout():
    """Chain the five pit wall monitors along a shallow arc around the
    centre operator. Returns name -> (centre xyz, yaw, active w, active h)."""
    gap = 0.016
    bez = 0.009
    timing = ("SCREEN_TIMING", 1.12, 0.48)
    side = [("SCREEN_HALO", "SCREEN_MAP"), ("SCREEN_MESSAGE", "SCREEN_STRATEGY")]
    w16, h16 = 0.64, 0.36
    out = {timing[0]: ((0.0, MON_Y, 2.64), 0.0, timing[1], timing[2])}
    step = 11.0
    for sign in (-1, 1):  # -1 = left (x < 0), +1 = right
        cx, cz = 0.0, 2.64
        yaw = 0.0
        half_prev = timing[1] / 2 + 0.012
        for k in range(2):
            name = side[k][0] if sign < 0 else side[k][1]
            # Edge of the previous monitor on this side.
            ex = cx + sign * math.cos(math.radians(yaw)) * half_prev
            ez = cz + sign * -math.sin(math.radians(yaw)) * half_prev
            new_yaw = yaw - sign * step
            half = w16 / 2 + bez
            dx = math.cos(math.radians(new_yaw))
            dz = -math.sin(math.radians(new_yaw))
            ncx = ex + sign * dx * (gap + half)
            ncz = ez + sign * dz * (gap + half)
            out[name] = ((ncx, MON_Y - 0.01, ncz), new_yaw, w16, h16)
            cx, cz, yaw, half_prev = ncx, ncz, new_yaw, half
    return out


def build(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("pit")
    alu = lib["alu_black"]

    # ---------------------------------------------------------------- platform
    px0, px1, pz0, pz1 = -3.0, 3.0, 2.15, 4.55
    plat = box("Platform", ((px0 + px1) / 2, C.PLATFORM_H / 2, (pz0 + pz1) / 2), (px1 - px0, C.PLATFORM_H, pz1 - pz0), lib["diamond_plate"], col, 0.003, lm="pit", uv_tile=0.6)
    plat.data.materials.append(lib["powder_anthracite"])
    for p in plat.data.polygons:
        if abs(p.normal.z) < 0.9:
            p.material_index = 1
    nose = []
    for z, lx in ((pz1, px1 - px0), (pz0, px1 - px0)):
        nose.append(box(f"Nose{z}", (0, C.PLATFORM_H - 0.01, z), (lx + 0.02, 0.025, 0.03), lib["alu_brushed"], col, 0.003, lm="pit"))
    for x in (px0, px1):
        nose.append(box(f"NoseS{x}", (x, C.PLATFORM_H - 0.01, (pz0 + pz1) / 2), (0.03, 0.025, pz1 - pz0), lib["alu_brushed"], col, 0.003, lm="pit"))
    join(nose, "Platform_nosing")

    # ---------------------------------------------------------------- desk
    dz0, dz1 = C.DESK_Z
    top_y = C.DESK_TOP
    desk = [box("Desk_top", (0, top_y - 0.015, (dz0 + dz1) / 2), (5.2, 0.03, dz1 - dz0), lib["desk_laminate"], col, 0.006, lm="pit", uv_tile=1.0)]
    for x in (-2.45, -0.85, 0.85, 2.45):
        desk.append(box(f"Desk_post{x}", (x, (C.PLATFORM_H + top_y - 0.03) / 2, dz0 + 0.12), (0.06, top_y - 0.03 - C.PLATFORM_H, 0.06), alu, col, 0.004, lm="pit"))
        desk.append(box(f"Desk_foot{x}", (x, C.PLATFORM_H + 0.02, (dz0 + dz1) / 2), (0.06, 0.04, dz1 - dz0 - 0.08), alu, col, 0.004, lm="pit"))
        desk.append(box(f"Desk_arm{x}", (x, top_y - 0.05, (dz0 + dz1) / 2), (0.06, 0.04, dz1 - dz0 - 0.08), alu, col, 0.004, lm="pit"))
    desk.append(box("Desk_modesty", (0, 0.32 + (top_y - 0.35) / 2, dz0 + 0.08), (4.9, top_y - 0.38, 0.012), lib["powder_anthracite"], col, 0.003, lm="pit"))
    desk.append(box("Desk_tray", (0, top_y - 0.11, dz0 + 0.2), (4.6, 0.06, 0.14), lib["steel_galv"], col, 0.002, lm="pit"))
    # Aluminium channel under the front edge for the knee-space LED strip.
    desk.append(box("Desk_strip_channel", (0, top_y - 0.036, dz1 - 0.03), (4.8, 0.012, 0.022), lib["alu_dark"], col, 0.002, lm="pit"))
    join(desk, "Desk")
    # A millimetre below the channel's underside so the two faces never z-fight.
    box("LED_desk_strip", (0, top_y - 0.0447, dz1 - 0.03), (4.76, 0.003, 0.0105), lib["led_strip_cool"], ctx.col("leds"), 0.0012, lm=None, role="led")

    # ---------------------------------------------------------------- gantry
    g = []
    for s in (-1, 1):
        x = s * POST_X
        g.append(box(f"Post{s}", (x, (C.PLATFORM_H + TOP_Y) / 2, GANTRY_Z), (0.08, TOP_Y - C.PLATFORM_H, 0.08), alu, col, 0.004, lm="pit"))
        g.append(box(f"Post_foot{s}", (x, C.PLATFORM_H + 0.006, GANTRY_Z), (0.2, 0.012, 0.2), alu, col, 0.002, lm="pit"))
        # Slot grooves on the extrusion faces.
        for face in (-1, 1):
            g.append(box(f"Post_slot{s}{face}", (x, (C.PLATFORM_H + TOP_Y) / 2, GANTRY_Z + face * 0.0405), (0.012, TOP_Y - C.PLATFORM_H - 0.02, 0.002), lib["plastic_black"], col, 0.0, lm="pit"))
    g.append(box("Gantry_top", (0, TOP_Y - 0.05, GANTRY_Z), (2 * POST_X + 0.08, 0.1, 0.12), alu, col, 0.005, lm="pit"))
    g.append(box("Gantry_bar", (0, 1.2, GANTRY_Z), (2 * POST_X, 0.06, 0.04), alu, col, 0.003, lm="pit"))
    # Light bar housing under the top beam, aimed at the desk.
    g.append(box("Lightbar_housing", (0, TOP_Y - 0.12, GANTRY_Z + 0.05), (4.9, 0.04, 0.05), alu, col, 0.004, lm="pit", pitch=-25.0))
    # Cable loom down the left post.
    g.append(cylinder("Post_loom", (-POST_X + 0.06, (top_y + TOP_Y) / 2, GANTRY_Z - 0.02), 0.016, TOP_Y - top_y, lib["cable_black"], col, segments=12, lm="pit"))
    join(g, "Gantry")
    # Opal diffuser: one face, aimed down at the desk like the bar's light, so
    # from behind or above the gantry it is the housing that shows.
    tube = plane("TUBE_PIT", (0, TOP_Y - 0.142, GANTRY_Z + 0.06), 4.86, 0.03, lib["tube_bar"], ctx.col("tubes"), facing="-y", pitch=-25.0, role="tube", lm=None)
    tube["tube"] = 6

    # ---------------------------------------------------------------- monitors
    layout = monitor_layout()
    housings = []
    for name, ((x, y, z), yaw, w, h) in layout.items():
        bez = 0.012 if name == "SCREEN_TIMING" else 0.009
        chin = 0.016
        ow, oh = w + 2 * bez, h + bez + chin
        m = Matrix.Translation(to_b((x, y, z))) @ rot_b(yaw).to_matrix().to_4x4()
        parts = [
            box(f"{name}_frame", (0, -(chin - bez) / 2, -0.012), (ow, oh, 0.024), lib["bezel"], col, 0.003, lm="pit"),
            box(f"{name}_back", (0, -0.01, -0.024 - 0.016), (ow * 0.62, oh * 0.6, 0.032), lib["plastic_black"], col, 0.01, lm="pit"),
            box(f"{name}_vesa", (0, -0.01, -0.06), (0.11, 0.11, 0.012), alu, col, 0.002, lm="pit"),
        ]
        reach = (z - 0.066) - (GANTRY_Z + 0.02)
        parts.append(box(f"{name}_arm", (0, 1.2 - y, -0.066 - reach / 2), (0.05, 0.035, max(reach, 0.01)), alu, col, 0.003, lm="pit"))
        parts.append(box(f"{name}_clamp", (0, 1.2 - y, -0.066 - reach), (0.07, 0.08, 0.03), alu, col, 0.003, lm="pit"))
        mon = join(parts, f"Monitor_{name[7:].lower()}")
        mon.matrix_world = m @ mon.matrix_world
        housings.append(mon)
        scr = plane(name, (0, 0, 0), w, h, lib["screen"], ctx.col("screens"), facing="+z", role="screen", lm=None, unit_uv=True)
        scr.matrix_world = m @ Matrix.Translation(to_b((0, 0, 0.0006)))
        ctx.screens[name] = {"w": w, "h": h}
        led = box(f"LED_{name[7:].lower()}", (ow / 2 - 0.03, -h / 2 - chin / 2, 0.0008), (0.004, 0.002, 0.001), lib["led_white"], ctx.col("leds"), 0.0, lm=None, role="led")
        led.matrix_world = m @ led.matrix_world
        # Bias-light strip round the back box: from the bench side the monitors read as lit edges.
        bw, bh, bz = ow * 0.62 - 0.012, oh * 0.6 - 0.012, -0.024 - 0.032 - 0.0012
        for k, (cx, cy, sx, sy) in enumerate(((0, -0.01 + bh / 2, bw, 0.004), (0, -0.01 - bh / 2, bw, 0.004), (bw / 2, -0.01, 0.004, bh), (-bw / 2, -0.01, 0.004, bh))):
            strip = box(f"LED_bias_{name[7:].lower()}{k}", (cx, cy, bz), (sx, sy, 0.0016), lib["led_bias"], ctx.col("leds"), 0.0, lm=None, role="led")
            strip.matrix_world = m @ strip.matrix_world
    bpy.context.view_layer.update()
    detail.monitor_cables(ctx, layout, GANTRY_Z)

    build_desk_props(ctx)
    build_stools(ctx)


def wedge_console(ctx: Ctx, col, pos, yaw):
    lib = ctx.lib
    W, D, hf, hb = 0.32, 0.2, 0.045, 0.085
    bm = bm_box(dims_b((W, 1.0, D)))
    for v in bm.verts:
        # Blender -y = web front (+z). Bottom at 0, top slopes from hb (back) to hf (front).
        if v.co.z > 0:
            front_t = (-v.co.y + D / 2) / D  # 0 at back, 1 at front
            v.co.z = hb + (hf - hb) * front_t
        else:
            v.co.z = 0.0
    bevel_bm(bm, 0.006, 2)
    me = finish_mesh("Radio_body", bm, 30.0)
    m = Matrix.Translation(to_b(pos)) @ rot_b(yaw).to_matrix().to_4x4()
    body = make_obj("Radio_body", me, [lib["alu_dark"]], col, (0, 0, 0), lm="pit", uv_tile=0.3)
    parts = [body]
    alpha = math.degrees(math.atan2(hb - hf, D))

    def on_panel(u, v):
        """Point on the sloped panel: u across (x), v from the front edge back (m)."""
        y = hf + (hb - hf) * (v / D)
        return (u, y, D / 2 - v)

    leds = []
    # Display window.
    px, py, pz = on_panel(-0.06, 0.07)
    disp = box("Radio_display", (px, py + 0.0006, pz), (0.13, 0.0012, 0.034), lib["display_amber"], ctx.col("leds"), 0.0005, lm=None, role="led", pitch=alpha)
    leds.append(disp)
    px, py, pz = on_panel(-0.06, 0.07)
    parts.append(box("Radio_display_frame", (px, py - 0.0005, pz), (0.142, 0.002, 0.046), lib["plastic_black_gloss"], col, 0.001, lm="pit", pitch=alpha))
    # Knobs along the front.
    for k, u in enumerate((-0.11, -0.04, 0.03, 0.1)):
        px, py, pz = on_panel(u, 0.145)
        parts.append(cylinder(f"Radio_knob{k}", (px, py + 0.009, pz), 0.012 if k else 0.016, 0.018, lib["alu_brushed"], col, segments=24, bevel=0.002, lm="pit", pitch=alpha))
    # Push buttons.
    for k in range(6):
        px, py, pz = on_panel(0.04 + (k % 3) * 0.032, 0.05 + (k // 3) * 0.035)
        parts.append(box(f"Radio_btn{k}", (px, py + 0.003, pz), (0.022, 0.006, 0.018), lib["rubber"], col, 0.002, lm="pit", pitch=alpha))
    # Status LEDs.
    for k, mat in enumerate(("led_green", "led_amber", "led_red")):
        px, py, pz = on_panel(-0.135 + k * 0.022, 0.025)
        leds.append(cylinder(f"LED_radio{k}", (px, py + 0.0012, pz), 0.003, 0.0024, lib[mat], ctx.col("leds"), segments=12, lm=None, role="led", pitch=alpha))
    # Speaker grille.
    px, py, pz = on_panel(0.11, 0.07)
    parts.append(box("Radio_grille", (px, py + 0.0005, pz), (0.05, 0.001, 0.06), lib["plastic_black"], col, 0.001, lm="pit", pitch=alpha))
    # Rubber feet and a rear antenna stub.
    parts.append(cylinder("Radio_antenna", (0.13, hb + 0.06, -D / 2 + 0.02), 0.006, 0.13, lib["rubber"], col, segments=12, bevel=0.002, lm="pit"))
    console = join(parts, "Radio_console")
    console.matrix_world = m @ console.matrix_world
    for o in leds:
        o.matrix_world = m @ o.matrix_world
    anchor = empty("ANCHOR_RADIO", on_panel(0.0, D / 2), ctx.col("anchors"))
    anchor.matrix_world = m @ anchor.matrix_world
    bpy.context.view_layer.update()


def headset(ctx: Ctx, col, pos, yaw):
    lib = ctx.lib
    m = Matrix.Translation(to_b(pos)) @ rot_b(yaw).to_matrix().to_4x4()
    parts = []
    cup_r, cup_t, half = 0.048, 0.034, 0.085
    for s in (-1, 1):
        parts.append(cylinder(f"Cup{s}", (s * half, cup_r, 0), cup_r, cup_t, lib["plastic_black"], col, axis="x", segments=32, bevel=0.008, lm="pit"))
        parts.append(cylinder(f"Cushion{s}", (s * (half - cup_t / 2 - 0.009), cup_r, 0), cup_r * 0.92, 0.02, lib["fabric_black"], col, axis="x", segments=32, bevel=0.008, lm="pit"))
        parts.append(box(f"Slider{s}", (s * half, cup_r + 0.07, 0), (0.008, 0.06, 0.018), lib["alu_brushed"], col, 0.002, lm="pit"))
    # Headband arc over the top.
    pts = []
    for i in range(25):
        a = math.pi * i / 24
        pts.append((math.cos(a) * half, cup_r + 0.1 + math.sin(a) * 0.1))
    parts.append(sweep_rect("Headband", pts, 0.034, 0.01, lib["plastic_black"], col))
    pad = []
    for i in range(4, 21):
        a = math.pi * i / 24
        pad.append((math.cos(a) * (half - 0.009), cup_r + 0.1 + math.sin(a) * 0.091))
    parts.append(sweep_rect("Headband_pad", pad, 0.03, 0.012, lib["fabric_black"], col))
    # Boom mic from the left cup.
    parts.append(cylinder("Boom", (-half - 0.024, cup_r - 0.005, 0.07), 0.004, 0.15, lib["rubber"], col, axis="z", segments=10, lm="pit", yaw=-12.0))
    parts.append(cylinder("Boom_mic", (-half - 0.04, cup_r - 0.008, 0.145), 0.009, 0.026, lib["fabric_black"], col, axis="z", segments=16, bevel=0.003, lm="pit", yaw=-12.0))
    hs = join(parts, "Headset")
    hs.matrix_world = m @ hs.matrix_world
    bpy.context.view_layer.update()


def keyboard(ctx: Ctx, col, pos, yaw, name):
    lib = ctx.lib
    m = Matrix.Translation(to_b(pos)) @ rot_b(yaw).to_matrix().to_4x4()
    parts = [box(f"{name}_base", (0, 0.007, 0), (0.43, 0.014, 0.13), lib["alu_dark"], col, 0.003, lm="pit")]
    pitch, kw = 0.0192, 0.0168
    for r in range(5):
        cols = 21 if r < 4 else 7
        span = (cols - 1) * pitch
        z = -0.045 + r * pitch
        for k in range(cols):
            x = -span / 2 + k * pitch if r < 4 else -0.06 + (k - 3) * pitch
            if r == 4 and k == 3:
                parts.append(box(f"{name}_space", (x, 0.0155, z), (0.11, 0.004, kw), lib["plastic_black"], col, 0.0015, segments=1, lm="pit"))
                continue
            parts.append(box(f"{name}_k{r}{k}", (x, 0.0155, z), (kw, 0.004, kw), lib["plastic_black"], col, 0.0015, segments=1, lm="pit"))
    kb = join(parts, name)
    kb.matrix_world = m @ kb.matrix_world
    mouse = box(f"{name}_mouse", (0.3, 0.012, 0.02), (0.062, 0.024, 0.105), lib["plastic_black"], col, 0.008, lm="pit", round_vertical=0.026, round_segments=8)
    mouse.matrix_world = m @ mouse.matrix_world


def build_desk_props(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("pit")
    top = C.DESK_TOP
    detail.radio_console(ctx, col, (-2.22, top, 2.86), 16.0)
    detail.headset(ctx, col, (-1.86, top, 2.98), 34.0)
    cable("Cable_headset", [(-1.95, top + 0.03, 2.98), (-2.0, top + 0.004, 3.05), (-2.08, top + 0.004, 3.0), (-2.12, top + 0.004, 2.9), (-2.18, top + 0.03, 2.77)], 0.0018, lib["cable_black"], col, "pit")
    keyboard(ctx, col, (-0.62, top, 3.0), 4.0, "Keyboard_l")
    keyboard(ctx, col, (0.62, top, 3.0), -4.0, "Keyboard_r")
    # Notepad, pen and a mug.
    box("Notepad", (1.62, top + 0.004, 2.98), (0.15, 0.008, 0.21), lib["plastic_white"], col, 0.001, lm="pit", yaw=-8.0)
    cylinder("Pen", (1.71, top + 0.0045, 2.97), 0.0045, 0.14, lib["plastic_black_gloss"], col, axis="z", segments=12, bevel=0.001, lm="pit", yaw=-12.0)
    mug = [
        cylinder("Mug", (2.05, top + 0.048, 2.86), 0.041, 0.095, lib["plastic_white"], col, segments=32, bevel=0.003, lm="pit"),
        detail.mug_handle("Mug_handle", 2.05 + 0.04, top + 0.05, lib["plastic_white"], col, "pit", z0=2.86),
    ]
    join(mug, "Mug")


def build_stools(ctx: Ctx) -> None:
    lib = ctx.lib
    col = ctx.col("pit")
    y0 = C.PLATFORM_H
    for i, (x, z, yaw) in enumerate(((-0.66, 3.95, 8.0), (0.7, 4.0, -12.0))):
        parts = []
        for k in range(5):
            a = 2 * math.pi * k / 5
            dx, dz = math.cos(a) * 0.15, math.sin(a) * 0.15
            parts.append(box(f"S{i}_leg{k}", (dx, 0.075, dz), (0.3, 0.03, 0.045), lib["alu_black"], col, 0.008, yaw=-math.degrees(a), lm="pit"))
            parts.append(cylinder(f"S{i}_caster{k}", (dx * 2, 0.026, dz * 2), 0.026, 0.024, lib["rubber"], col, axis="x", segments=18, bevel=0.005, lm="pit", yaw=-math.degrees(a)))
        parts.append(cylinder(f"S{i}_hub", (0, 0.08, 0), 0.045, 0.06, lib["alu_black"], col, segments=24, bevel=0.006, lm="pit"))
        parts.append(cylinder(f"S{i}_sleeve", (0, 0.24, 0), 0.03, 0.26, lib["plastic_black"], col, segments=24, lm="pit"))
        parts.append(cylinder(f"S{i}_column", (0, 0.5, 0), 0.023, 0.3, lib["chrome"], col, segments=24, lm="pit"))
        parts.append(torus(f"S{i}_ring", (0, 0.34, 0), 0.22, 0.01, lib["chrome"], col))
        for k in range(3):
            a = 2 * math.pi * k / 3 + 0.4
            parts.append(box(f"S{i}_strut{k}", (math.cos(a) * 0.12, 0.34, math.sin(a) * 0.12), (0.2, 0.012, 0.012), lib["chrome"], col, 0.002, yaw=-math.degrees(a), lm="pit"))
        parts.append(cylinder(f"S{i}_seat", (0, 0.69, 0), 0.2, 0.075, lib["fabric_black"], col, segments=40, bevel=0.03, lm="pit"))
        parts.append(cylinder(f"S{i}_pan", (0, 0.645, 0), 0.16, 0.02, lib["plastic_black"], col, segments=32, bevel=0.004, lm="pit"))
        parts.append(box(f"S{i}_stem", (0, 0.8, 0.19), (0.05, 0.26, 0.02), lib["alu_black"], col, 0.004, lm="pit"))
        parts.append(box(f"S{i}_back", (0, 0.98, 0.2), (0.38, 0.22, 0.05), lib["fabric_black"], col, 0.02, lm="pit", round_vertical=0.05, pitch=-8.0))
        st = join(parts, f"Stool{i}")
        st.matrix_world = Matrix.Translation(to_b((x, y0, z))) @ rot_b(yaw).to_matrix().to_4x4() @ st.matrix_world
    bpy.context.view_layer.update()
