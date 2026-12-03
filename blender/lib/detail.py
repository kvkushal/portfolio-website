"""Hero-prop detail for the close shots: the team-radio console (G2P), the
headset, clutter on the bench around the HALO area, monitor cabling with
sag, wall joints and a clock. Real sizes, bevelled edges, silkscreened
labels and a lit LCD, so the props hold up at under a metre.

Panel items are modelled flat (lying in the web XZ plane, facing +Y) and then
placed on a sloped panel with panel_matrix().
"""

from __future__ import annotations

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import context as C
from .context import Ctx
from .util import bevel_bm, bm_box, box, box_uv, cable, cylinder, dims_b, empty, finish_mesh, join, make_obj, rot_b, to_b

# ---------------------------------------------------------------- helpers


def text(name, body, size, mat, col, lm="pit", role="baked", align="CENTER", spacing=1.0) -> bpy.types.Object:
    """Flat text at the origin, facing web +Y, reading along +X (top towards -Z)."""
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body
    cu.size = size
    cu.align_x = align
    cu.align_y = "CENTER"
    cu.extrude = 0.0
    cu.space_character = spacing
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
    ob["kv_role"] = role
    if lm:
        ob["lm"] = lm
    if role == "baked":
        box_uv(ob, 0.05)
    return ob


def place(ob: bpy.types.Object, m: Matrix) -> bpy.types.Object:
    ob.matrix_world = m @ ob.matrix_world
    return ob


def catenary(p0, p1, sag: float, n: int = 10, floor: float | None = None) -> list[tuple[float, float, float]]:
    """Points of a cable hanging between p0 and p1 (web axes) with `sag` metres of drop at the middle."""
    pts = []
    for i in range(n + 1):
        t = i / n
        x = p0[0] + (p1[0] - p0[0]) * t
        y = p0[1] + (p1[1] - p0[1]) * t - sag * 4 * t * (1 - t)
        z = p0[2] + (p1[2] - p0[2]) * t
        if floor is not None:
            y = max(y, floor)
        pts.append((x, y, z))
    return pts


SEGMENTS = {
    "0": "abcdef",
    "1": "bc",
    "2": "abged",
    "3": "abgcd",
    "4": "fgbc",
    "5": "afgcd",
    "6": "afgedc",
    "7": "abc",
    "8": "abcdefg",
    "9": "abcdfg",
    "C": "afed",
    "H": "fbgec",
}


def seven_segment(chars: str, x0: float, z0: float, w: float, h: float, t: float, gap: float):
    """Segment rectangles (x, z, sx, sz, lit) for a row of 7-segment characters,
    in the flat panel frame (x right, -z up the panel). x0, z0 = centre of the first cell."""
    out = []
    for i, ch in enumerate(chars):
        cx = x0 + i * (w + gap)
        hw, hh = w / 2, h / 2
        rects = {
            "a": (cx, -(hh - t / 2), w - t, t),
            "g": (cx, 0.0, w - t, t),
            "d": (cx, hh - t / 2, w - t, t),
            "f": (cx - hw + t / 2, -hh / 2, t, hh - t),
            "b": (cx + hw - t / 2, -hh / 2, t, hh - t),
            "e": (cx - hw + t / 2, hh / 2, t, hh - t),
            "c": (cx + hw - t / 2, hh / 2, t, hh - t),
        }
        lit = SEGMENTS.get(ch, "")
        for s, (x, z, sx, sz) in rects.items():
            out.append((x, z0 + z, sx, sz, s in lit))
    return out


def knurled(name, r, h, mat, col, ridges=30, depth=0.07, lm="pit") -> bpy.types.Object:
    """Knurled knob body standing on the origin (axis web +Y)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=ridges * 2, radius1=r, radius2=r * 0.97, depth=h)
    for v in bm.verts:
        a = math.atan2(v.co.y, v.co.x)
        k = round(a / (math.pi / ridges))
        if k % 2:
            v.co.x *= 1 - depth
            v.co.y *= 1 - depth
    bmesh.ops.translate(bm, vec=Vector((0, 0, h / 2)), verts=bm.verts)
    me = finish_mesh(name, bm, 20.0)
    return make_obj(name, me, [mat], col, (0, 0, 0), lm=lm, uv_tile=0.05)


# ---------------------------------------------------------------- radio console


def radio_console(ctx: Ctx, col, pos, yaw) -> None:
    """Team-radio base station: a sloped aluminium console with side cheeks,
    a face plate, a backlit amber LCD (channel 02, signal bars, RX lit), a
    12-step level meter, knurled knobs with skirts and tick rings, rubber
    keys (push-to-talk in safety orange), a slotted speaker grille,
    silkscreened labels, a finned rear, rubber feet and a BNC antenna."""
    lib = ctx.lib
    leds_col = ctx.col("leds")
    W, D, hf, hb = 0.32, 0.2, 0.045, 0.085
    lift = 0.006  # rubber feet
    M = Matrix.Translation(to_b(pos)) @ rot_b(yaw).to_matrix().to_4x4()
    alpha = math.degrees(math.atan2(hb - hf, D))
    ca, sa = math.cos(math.radians(alpha)), math.sin(math.radians(alpha))
    parts: list[bpy.types.Object] = []
    leds: list[bpy.types.Object] = []

    def P(u, v, h=0.0):
        """Point on the sloped panel (console frame): u across, v from the front edge back, h along the normal."""
        y = lift + hf + (hb - hf) * (v / D)
        return (u, y + h * ca, D / 2 - v + h * sa)

    def panel_matrix(u, v, h=0.0) -> Matrix:
        return M @ Matrix.Translation(to_b(P(u, v, h))) @ Matrix.Rotation(math.radians(alpha), 4, "X")

    def flat(ob, u, v, h=0.0):
        place(ob, panel_matrix(u, v, h))
        return ob

    def wedge(name, width, depth, front, back, mat, bevel, y0=0.0):
        bm = bm_box(dims_b((width, 1.0, depth)))
        for vert in bm.verts:
            if vert.co.z > 0:
                t = (-vert.co.y + depth / 2) / depth
                vert.co.z = y0 + back + (front - back) * t
            else:
                vert.co.z = y0
        bevel_bm(bm, bevel, 3)
        me = finish_mesh(name, bm, 30.0)
        return make_obj(name, me, [mat], col, (0, 0, 0), lm="pit", uv_tile=0.3)

    # Chassis and side cheeks.
    body = wedge("Radio_body", W - 0.014, D, hf, hb, lib["alu_dark"], 0.004, lift)
    parts.append(place(body, M))
    for s in (-1, 1):
        cheek = wedge(f"Radio_cheek{s}", 0.007, D + 0.006, hf + 0.004, hb + 0.004, lib["alu_brushed"], 0.0025, lift - 0.002)
        parts.append(place(cheek, M @ Matrix.Translation(to_b((s * (W / 2 - 0.0035), 0, 0)))))
    # Rubber feet.
    for x in (-W / 2 + 0.03, W / 2 - 0.03):
        for z in (-D / 2 + 0.025, D / 2 - 0.025):
            parts.append(place(cylinder(f"Radio_foot{x:.2f}{z:.2f}", (x, lift / 2, z), 0.009, lift, lib["rubber"], col, segments=20, bevel=0.0015, lm="pit"), M))
    # Finned rear.
    for k in range(7):
        y = lift + 0.012 + k * 0.0095
        parts.append(place(box(f"Radio_fin{k}", (0, y, -D / 2 - 0.006), (W - 0.06, 0.0028, 0.012), lib["alu_dark"], col, 0.0008, lm="pit"), M))
    parts.append(place(box("Radio_jack", (-0.1, lift + 0.03, -D / 2 - 0.004), (0.03, 0.016, 0.008), lib["plastic_black"], col, 0.002, lm="pit"), M))

    # Face plate with corner screws.
    plen = math.hypot(D, hb - hf)
    parts.append(flat(box("Radio_face", (0, 0.0006, 0), (W - 0.024, 0.0012, plen - 0.01), lib["alu_black"], col, 0.0006, lm="pit"), 0.0, D / 2))
    for u in (-(W / 2 - 0.022), W / 2 - 0.022):
        for v in (0.014, D - 0.014):
            parts.append(flat(cylinder(f"Radio_screw{u:.2f}{v:.2f}", (0, 0.0012, 0), 0.0021, 0.0012, lib["chrome"], col, segments=12, bevel=0.0004, lm="pit"), u, v))

    # Backlit LCD: bezel, amber field, 7-segment "CH 02", signal bars, RX/TX.
    lcd_u, lcd_v = -0.04, 0.114
    parts.append(flat(box("Radio_lcd_bezel", (0, 0.0012, 0), (0.138, 0.0022, 0.062), lib["plastic_black_gloss"], col, 0.0012, lm="pit"), lcd_u, lcd_v))
    leds.append(flat(box("Radio_lcd_field", (0, 0.0021, 0), (0.122, 0.0006, 0.047), lib["lcd_field"], leds_col, 0.0, lm=None, role="led"), lcd_u, lcd_v))

    def segs(rects, name):
        for i, (x, z, sx, sz, lit) in enumerate(rects):
            mat = lib["lcd_segment"] if lit else lib["lcd_ghost"]
            leds.append(flat(box(f"{name}{i}", (x, 0.0026, z), (sx, 0.0004, sz), mat, leds_col, 0.0, lm=None, role="led"), lcd_u, lcd_v))

    segs(seven_segment("CH", -0.05, -0.006, 0.0062, 0.0105, 0.0012, 0.0022), "Radio_seg_ch")
    segs(seven_segment("02", -0.024, 0.0005, 0.0118, 0.022, 0.0021, 0.0032), "Radio_seg_d")
    for k in range(4):
        h = 0.0032 + k * 0.0021
        mat = lib["lcd_segment"] if k < 3 else lib["lcd_ghost"]
        leds.append(flat(box(f"Radio_bar{k}", (0.012 + k * 0.0042, 0.0026, 0.012 - h / 2), (0.0028, 0.0004, h), mat, leds_col, 0.0, lm=None, role="led"), lcd_u, lcd_v))
    rx = text("Radio_lcd_rx", "RX", 0.0058, lib["lcd_segment"], leds_col, lm=None, role="led")
    leds.append(flat(place(rx, Matrix.Translation(to_b((0.044, 0.0026, -0.012)))), lcd_u, lcd_v))
    tx = text("Radio_lcd_tx", "TX", 0.0058, lib["lcd_ghost"], leds_col, lm=None, role="led")
    leds.append(flat(place(tx, Matrix.Translation(to_b((0.044, 0.0026, -0.002)))), lcd_u, lcd_v))
    vox = text("Radio_lcd_vox", "VOX", 0.0042, lib["lcd_segment"], leds_col, lm=None, role="led")
    leds.append(flat(place(vox, Matrix.Translation(to_b((-0.048, 0.0026, 0.014)))), lcd_u, lcd_v))

    # Level meter: 12 LEDs, eight lit.
    parts.append(flat(box("Radio_vu_strip", (0, 0.0013, 0), (0.122, 0.0012, 0.0075), lib["plastic_black_gloss"], col, 0.0004, lm="pit"), lcd_u, 0.074))
    for k in range(12):
        u = lcd_u - 0.0517 + k * 0.0094
        lit = k < 8
        if k < 7:
            mat = lib["led_green"] if lit else lib["plastic_black_gloss"]
        elif k < 10:
            mat = lib["led_amber"] if lit else lib["plastic_black_gloss"]
        else:
            mat = lib["led_red"] if lit else lib["plastic_black_gloss"]
        if lit:
            leds.append(flat(box(f"Radio_vu{k}", (0, 0.0021, 0), (0.0068, 0.0005, 0.0032), mat, leds_col, 0.0, lm=None, role="led"), u, 0.074))
        else:
            parts.append(flat(box(f"Radio_vu{k}", (0, 0.0021, 0), (0.0068, 0.0005, 0.0032), mat, col, 0.0, lm="pit"), u, 0.074))

    # Status LEDs above the LCD.
    for k, (lit, label) in enumerate(((True, "PWR"), (False, "TX"), (True, "RX"))):
        u = lcd_u - 0.05 + k * 0.016
        if lit:
            led = cylinder(f"Radio_status{k}", (0, 0.0016, 0), 0.0017, 0.0018, lib["led_green"], leds_col, segments=12, lm=None, role="led")
            leds.append(flat(led, u, 0.157))
        else:
            led = cylinder(f"Radio_status{k}", (0, 0.0016, 0), 0.0017, 0.0018, lib["plastic_black_gloss"], col, segments=12, lm="pit")
            parts.append(flat(led, u, 0.157))
        parts.append(flat(place(text(f"Radio_lbl_{label}", label, 0.0036, lib["silkscreen"], col), Matrix.Translation(to_b((0, 0.0013, 0)))), u, 0.165))

    # Speaker grille on the left.
    parts.append(flat(box("Radio_grille", (0, 0.0013, 0), (0.036, 0.0014, 0.128), lib["alu_black"], col, 0.001, lm="pit"), -0.131, 0.1))
    for k in range(12):
        parts.append(flat(box(f"Radio_slot{k}", (0, 0.0021, 0), (0.026, 0.0004, 0.0036), lib["rubber"], col, 0.0, lm="pit"), -0.131, 0.042 + k * 0.0106))

    # Knobs: knurled bodies, skirts, tick rings, pointer caps.
    def knob(label, u, v, r, h, angle):
        items = [knurled(f"Radio_knob_{label}", r, h, lib["alu_brushed"], col)]
        items.append(cylinder(f"Radio_skirt_{label}", (0, 0.0008, 0), r + 0.0035, 0.0016, lib["alu_black"], col, segments=32, bevel=0.0004, lm="pit"))
        items.append(cylinder(f"Radio_cap_{label}", (0, h + 0.0004, 0), r * 0.8, 0.0012, lib["alu_black"], col, segments=32, bevel=0.0003, lm="pit"))
        a = math.radians(angle)
        items.append(box(f"Radio_ptr_{label}", (math.sin(a) * r * 0.45, h + 0.0012, -math.cos(a) * r * 0.45), (0.0012, 0.0004, r * 0.75), lib["silkscreen"], col, 0.0, yaw=-angle, lm="pit"))
        for t in range(11):
            ta = math.radians(-135 + t * 27)
            rr = r + 0.0068
            items.append(box(f"Radio_tick_{label}{t}", (math.sin(ta) * rr, 0.0004, -math.cos(ta) * rr), (0.0007, 0.0004, 0.0026 if t % 5 == 0 else 0.0018), lib["silkscreen"], col, 0.0, yaw=-math.degrees(ta), lm="pit"))
        bpy.context.view_layer.update()
        k = join(items, f"Radio_knob_{label}")
        flat(k, u, v, 0.0012)
        parts.append(k)
        lbl = text(f"Radio_lbl_{label}", label, 0.0042, lib["silkscreen"], col)
        parts.append(flat(place(lbl, Matrix.Translation(to_b((0, 0.0013, 0)))), u, v - r - 0.012))

    knob("VOL", 0.068, 0.128, 0.0165, 0.017, 40)
    knob("CH", 0.118, 0.128, 0.0165, 0.017, -70)
    knob("SQL", 0.068, 0.058, 0.0105, 0.013, -20)
    knob("MIC", 0.118, 0.058, 0.0105, 0.013, 65)

    # Keys along the front: push-to-talk in safety orange.
    for label, u, w, mat in (("PTT", -0.082, 0.03, lib["rubber_orange"]), ("MON", -0.042, 0.02, lib["rubber"]), ("SCAN", -0.014, 0.02, lib["rubber"]), ("MENU", 0.014, 0.02, lib["rubber"])):
        key = box(f"Radio_key_{label}", (0, 0.0032, 0), (w, 0.0052, 0.0125), mat, col, 0.0016, lm="pit", round_vertical=0.0024)
        parts.append(flat(key, u, 0.03, 0.0012))
        parts.append(flat(place(text(f"Radio_lbl_{label}", label, 0.0036, lib["silkscreen"], col), Matrix.Translation(to_b((0, 0.0013, 0)))), u, 0.045))
    title = text("Radio_title", "TEAM RADIO", 0.0046, lib["silkscreen"], col, spacing=1.15)
    parts.append(flat(place(title, Matrix.Translation(to_b((0, 0.0013, 0)))), 0.093, 0.178))

    # BNC antenna at the back right.
    ant_base = M @ Matrix.Translation(to_b((0.128, lift + hb - 0.004, -D / 2 + 0.022)))
    parts.append(place(cylinder("Radio_bnc", (0, 0.009, 0), 0.0062, 0.018, lib["chrome"], col, segments=20, bevel=0.0008, lm="pit"), ant_base))
    parts.append(place(cylinder("Radio_bnc_nut", (0, 0.004, 0), 0.0085, 0.004, lib["chrome"], col, segments=6, lm="pit"), ant_base))
    whip = cylinder("Radio_whip", (0, 0.095, 0), 0.0058, 0.16, lib["rubber"], col, segments=16, bevel=0.002, lm="pit", radius2=0.0038)
    parts.append(place(whip, ant_base @ Matrix.Translation(to_b((0, 0.016, 0))) @ Matrix.Rotation(math.radians(-7), 4, "X")))

    bpy.context.view_layer.update()
    join(parts, "Radio_console")
    # Anchor where the console's panel centre sat before the feet were added (contract position).
    anchor = empty("ANCHOR_RADIO", (0.0, hf + (hb - hf) * 0.5, 0.0), ctx.col("anchors"))
    anchor.matrix_world = M @ anchor.matrix_world
    bpy.context.view_layer.update()


# ---------------------------------------------------------------- headset


def headset(ctx: Ctx, col, pos, yaw) -> None:
    """Closed-back headset lying on the desk: oval cups with brushed caps,
    leatherette cushions, forked yokes, a padded band and a boom mic."""
    from .pitwall import sweep_rect

    lib = ctx.lib
    M = Matrix.Translation(to_b(pos)) @ rot_b(yaw).to_matrix().to_4x4()
    parts = []
    cup_r, cup_t, half = 0.047, 0.032, 0.086
    for s in (-1, 1):
        parts.append(cylinder(f"Cup{s}", (s * half, cup_r, 0), cup_r, cup_t, lib["plastic_black"], col, axis="x", segments=40, bevel=0.009, lm="pit"))
        parts.append(cylinder(f"Cap{s}", (s * (half + cup_t / 2 + 0.0012), cup_r, 0), cup_r * 0.62, 0.003, lib["alu_brushed"], col, axis="x", segments=40, bevel=0.001, lm="pit"))
        parts.append(cylinder(f"Cushion{s}", (s * (half - cup_t / 2 - 0.009), cup_r, 0), cup_r * 0.95, 0.021, lib["leatherette"], col, axis="x", segments=40, bevel=0.009, lm="pit"))
        # Yoke: a fork from the slider down around the cup.
        fork = []
        for i in range(17):
            a = math.pi * i / 16
            fork.append((math.cos(a) * (cup_r + 0.006), cup_r + math.sin(a) * (cup_r + 0.006)))
        yoke = sweep_rect(f"Yoke{s}", [(p[0], p[1]) for p in fork], 0.007, 0.004, lib["alu_dark"], col)
        yoke.matrix_world = Matrix.Translation(to_b((s * half, 0, 0))) @ Matrix.Rotation(math.radians(90), 4, "Z") @ yoke.matrix_world
        parts.append(yoke)
        parts.append(box(f"Slider{s}", (s * half, 2 * cup_r + 0.03, 0), (0.007, 0.05, 0.016), lib["alu_brushed"], col, 0.0018, lm="pit"))
    pts = []
    for i in range(29):
        a = math.pi * i / 28
        pts.append((math.cos(a) * half, 2 * cup_r + 0.045 + math.sin(a) * 0.095))
    parts.append(sweep_rect("Headband", pts, 0.032, 0.009, lib["plastic_black"], col))
    pad = []
    for i in range(5, 24):
        a = math.pi * i / 28
        pad.append((math.cos(a) * (half - 0.008), 2 * cup_r + 0.045 + math.sin(a) * 0.087))
    parts.append(sweep_rect("Headband_pad", pad, 0.028, 0.011, lib["leatherette"], col))
    # Boom mic from the left cup.
    parts.append(cylinder("Boom", (-half - 0.02, cup_r - 0.006, 0.072), 0.0036, 0.15, lib["rubber"], col, axis="z", segments=10, lm="pit", yaw=-12.0))
    parts.append(cylinder("Boom_pivot", (-half - 0.02, cup_r - 0.006, 0.0), 0.009, 0.012, lib["alu_dark"], col, axis="x", segments=20, bevel=0.002, lm="pit"))
    parts.append(cylinder("Boom_mic", (-half - 0.035, cup_r - 0.009, 0.147), 0.0095, 0.028, lib["fabric_black"], col, axis="z", segments=18, bevel=0.004, lm="pit", yaw=-12.0))
    bpy.context.view_layer.update()
    hs = join(parts, "Headset")
    hs.matrix_world = M @ hs.matrix_world
    bpy.context.view_layer.update()


# ---------------------------------------------------------------- bench clutter


def mug_handle(name, x0, y0, mat, col, lm, z0=0.0) -> bpy.types.Object:
    """A D-shaped mug handle in the web XY plane (at depth z0), bulging towards +X from x0."""
    from .pitwall import sweep_rect

    pts = [(x0 + 0.022 * math.sin(math.pi * i / 16), y0 + 0.024 * math.cos(math.pi * i / 16)) for i in range(17)]
    return sweep_rect(name, pts, 0.011, 0.0075, mat, col, lm=lm, center=(0.0, 0.0, z0))


def bench_clutter(ctx: Ctx) -> None:
    """Working clutter outside the HALO clear area (x -0.6..0.6, z -4.885..-4.285):
    a multimeter with its probe leads, an ESD wrist strap on a coiled cord to
    the mat's stud, a mug of coffee, tweezers and a notepad."""
    lib = ctx.lib
    col = ctx.col("bench")
    top = C.BENCH_TOP

    # Multimeter, front right, angled to the operator.
    mx, mz, myaw = 1.06, -4.38, -18.0
    Mm = Matrix.Translation(to_b((mx, top, mz))) @ rot_b(myaw).to_matrix().to_4x4()
    mm = [
        box("Meter_boot", (0, 0.017, 0), (0.092, 0.034, 0.18), lib["boot_grey"], col, 0.006, lm="bench", round_vertical=0.012),
        box("Meter_face", (0, 0.0345, 0.0), (0.076, 0.002, 0.16), lib["plastic_black"], col, 0.002, lm="bench"),
        box("Meter_lcd", (0, 0.0362, -0.045), (0.062, 0.0012, 0.032), lib["lcd_reflective"], col, 0.0006, lm="bench"),
        cylinder("Meter_dial", (0, 0.04, 0.015), 0.019, 0.008, lib["plastic_grey"], col, segments=28, bevel=0.002, lm="bench"),
        box("Meter_dial_ptr", (0, 0.0445, 0.006), (0.004, 0.002, 0.02), lib["silkscreen"], col, 0.0006, lm="bench", yaw=-30.0),
    ]
    for k, (x, mat) in enumerate(((-0.025, lib["plastic_black"]), (0.0, lib["plastic_black"]), (0.025, lib["cable_red"]))):
        mm.append(cylinder(f"Meter_jack{k}", (x, 0.037, 0.066), 0.0045, 0.004, mat, col, segments=16, lm="bench"))
    digits = text("Meter_digits", "5.0", 0.014, lib["plastic_black"], col, lm="bench", spacing=1.05)
    place(digits, Matrix.Translation(to_b((0.004, 0.0372, -0.045))))
    mm.append(digits)
    bpy.context.view_layer.update()
    meter = join(mm, "Multimeter")
    meter.matrix_world = Mm @ meter.matrix_world
    bpy.context.view_layer.update()
    # Probe leads from the jacks, sagging over the mat to two probes lying in front.
    def world(p):
        v = Mm @ to_b(p)
        return (v.x, v.z, -v.y)

    T = top + 0.0042
    red0, blk0 = world((0.025, 0.04, 0.066)), world((-0.025, 0.04, 0.066))
    cable("Probe_lead_red", [red0, world((0.04, 0.012, 0.11)), (0.98, T, -4.22), (0.86, T, -4.24), (0.76, T, -4.3)], 0.0021, lib["cable_red"], col, "bench")
    cable("Probe_lead_black", [blk0, world((-0.03, 0.012, 0.115)), (0.95, T, -4.25), (0.84, T, -4.29), (0.72, T, -4.35)], 0.0021, lib["cable_black"], col, "bench")
    for name, (x, z, yaw, mat) in (("Probe_red", (0.715, -4.31, 64.0, lib["cable_red"])), ("Probe_black", (0.68, -4.37, 52.0, lib["plastic_black"]))):
        pr = [
            cylinder(f"{name}_grip", (0, 0.0062, 0), 0.0058, 0.09, mat, col, axis="x", segments=16, bevel=0.002, lm="bench"),
            cylinder(f"{name}_tip", (-0.058, 0.0062, 0), 0.0014, 0.03, lib["chrome"], col, axis="x", segments=8, lm="bench", radius2=0.0006),
        ]
        bpy.context.view_layer.update()
        o = join(pr, name)
        o.matrix_world = Matrix.Translation(to_b((x, top, z))) @ rot_b(yaw).to_matrix().to_4x4() @ o.matrix_world

    # ESD wrist strap: band in front right, coiled cord to the mat's ground stud.
    stud = (1.03, top + 0.006, -4.85)
    band = (0.78, top, -4.29)
    coil = []
    turns = 42
    n = turns * 10
    for i in range(n + 1):
        t = i / n
        x = stud[0] + (band[0] - stud[0]) * t
        z = stud[2] + (band[2] - stud[2]) * t
        a = t * math.pi * 2 * turns
        r = 0.0034
        # Coil axis along the cord; rings in the vertical plane across it.
        dx, dz = band[0] - stud[0], band[2] - stud[2]
        L = math.hypot(dx, dz)
        nx, nz = -dz / L, dx / L
        y = top + 0.0042 + math.sin(a) * r
        coil.append((x + nx * math.cos(a) * r, y, z + nz * math.cos(a) * r))
    cable("ESD_coil", coil, 0.0009, lib["cable_black"], col, "bench", resolution=1)
    strap = [
        cylinder("ESD_band", (0, 0.014, 0), 0.03, 0.022, lib["fabric_black"], col, axis="x", segments=32, lm="bench", caps=False),
        box("ESD_snap", (0.0, 0.03, -0.012), (0.012, 0.006, 0.014), lib["chrome"], col, 0.002, lm="bench"),
    ]
    bpy.context.view_layer.update()
    st = join(strap, "ESD_strap")
    st.matrix_world = Matrix.Translation(to_b(band)) @ rot_b(30.0).to_matrix().to_4x4() @ Matrix.Rotation(math.radians(90), 4, "Y") @ st.matrix_world

    # Mug of coffee, front left.
    mug = [
        cylinder("Bench_mug", (0, 0.048, 0), 0.04, 0.096, lib["ceramic"], col, segments=40, bevel=0.003, lm="bench"),
        cylinder("Bench_coffee", (0, 0.084, 0), 0.0365, 0.002, lib["coffee"], col, segments=40, lm="bench"),
    ]
    mug.append(mug_handle("Bench_mug_handle", 0.039, 0.05, lib["ceramic"], col, "bench"))
    bpy.context.view_layer.update()
    m = join(mug, "Bench_mug")
    m.matrix_world = Matrix.Translation(to_b((-1.12, top, -4.34))) @ rot_b(-35.0).to_matrix().to_4x4() @ m.matrix_world

    # Tweezers and a notepad with a pencil.
    tw = [
        box("Tweezer_a", (0, 0.0016, -0.003), (0.0055, 0.0011, 0.12), lib["chrome"], col, 0.0004, lm="bench", yaw=1.6),
        box("Tweezer_b", (0, 0.0016, 0.003), (0.0055, 0.0011, 0.12), lib["chrome"], col, 0.0004, lm="bench", yaw=-1.6),
    ]
    bpy.context.view_layer.update()
    t = join(tw, "Tweezers")
    t.matrix_world = Matrix.Translation(to_b((0.66, top + 0.0005, -4.47))) @ rot_b(78.0).to_matrix().to_4x4() @ t.matrix_world
    # Notepad mid-left on the mat, outside the HALO clear area, to balance the lamp side.
    box("Bench_notepad", (-0.84, top + 0.003, -4.53), (0.15, 0.006, 0.1), lib["plastic_white"], col, 0.0008, lm="bench", yaw=16.0)
    cylinder("Bench_pencil", (-0.82, top + 0.0098, -4.535), 0.0035, 0.15, lib["cable_orange"], col, axis="x", segments=6, lm="bench", yaw=12.0)


# ---------------------------------------------------------------- pit wall cabling


def monitor_cables(ctx: Ctx, layout: dict, gantry_z: float) -> None:
    """Power and video leads from each monitor's back down to the desk's cable tray."""
    lib = ctx.lib
    col = ctx.col("pit")
    for name, ((x, y, z), yaw, w, h) in layout.items():
        a = math.radians(yaw)
        back = (x - math.sin(a) * 0.05, y - 0.06, z - math.cos(a) * 0.05)
        for k, (dx, mat, r) in enumerate(((-0.03, lib["cable_black"], 0.0032), (0.03, lib["cable_black"], 0.0026))):
            p0 = (back[0] + math.cos(a) * dx, back[1], back[2] - math.sin(a) * dx)
            p1 = (p0[0] + 0.04 * (1 if k else -1), C.DESK_TOP - 0.02, C.DESK_Z[0] + 0.02)
            cable(f"Lead_{name[7:].lower()}{k}", catenary(p0, p1, 0.05, 10), r, mat, col, "pit")


# ---------------------------------------------------------------- walls


def wall_joints(ctx: Ctx) -> None:
    """Joint strips between the insulated wall panels and a dado rail, so the
    cladding reads as panels instead of one surface."""
    lib = ctx.lib
    col = ctx.col("shell")
    strip = lib["alu_dark"]
    dado = 1.1
    parts = []
    pitch = 1.2
    t, w = 0.006, 0.034
    # Back wall (z = -5) and front wall (z = 5, around the door).
    for i, x in enumerate([C.X_MIN + 0.8 + k * pitch for k in range(12)]):
        if abs(x) > C.X_MAX - 0.3:
            continue
        parts.append(box(f"Joint_b{i}", (x, (dado + C.HEIGHT) / 2, C.Z_BACK + t / 2), (w, C.HEIGHT - dado, t), strip, col, 0.001, lm="shell"))
        if abs(x) > 3.6:
            parts.append(box(f"Joint_f{i}", (x, (dado + C.HEIGHT) / 2, C.Z_FRONT - t / 2), (w, C.HEIGHT - dado, t), strip, col, 0.001, lm="shell"))
    # Side walls; the right wall's joints stop at the clerestory windows.
    win = ((-3.3 - 1.15, -3.3 + 1.15), (0.3 - 1.15, 0.3 + 1.15))
    for i, z in enumerate([C.Z_BACK + 0.8 + k * pitch for k in range(8)]):
        parts.append(box(f"Joint_l{i}", (C.X_MIN + t / 2, (dado + C.HEIGHT) / 2, z), (t, C.HEIGHT - dado, w), strip, col, 0.001, lm="shell"))
        if any(a - 0.05 < z < b + 0.05 for a, b in win):
            parts.append(box(f"Joint_r{i}a", (C.X_MAX - t / 2, (dado + 2.72) / 2, z), (t, 2.72 - dado, w), strip, col, 0.001, lm="shell"))
            parts.append(box(f"Joint_r{i}b", (C.X_MAX - t / 2, (3.63 + C.HEIGHT) / 2, z), (t, C.HEIGHT - 3.63, w), strip, col, 0.001, lm="shell"))
        else:
            parts.append(box(f"Joint_r{i}", (C.X_MAX - t / 2, (dado + C.HEIGHT) / 2, z), (t, C.HEIGHT - dado, w), strip, col, 0.001, lm="shell"))
    # Dado rail.
    r = 0.009
    parts.append(box("Dado_b", (0, dado, C.Z_BACK + r / 2), (14.0, 0.05, r), strip, col, 0.002, lm="shell"))
    parts.append(box("Dado_l", (C.X_MIN + r / 2, dado, 0), (r, 0.05, 10.0), strip, col, 0.002, lm="shell"))
    parts.append(box("Dado_r", (C.X_MAX - r / 2, dado, 0), (r, 0.05, 10.0), strip, col, 0.002, lm="shell"))
    for s in (-1, 1):
        parts.append(box(f"Dado_f{s}", (s * 5.25, dado, C.Z_FRONT - r / 2), (3.5, 0.05, r), strip, col, 0.002, lm="shell"))
    join(parts, "Wall_joints")


def wall_clock(ctx: Ctx) -> None:
    """Clock on the back wall, reading 23:47."""
    lib = ctx.lib
    col = ctx.col("props")
    cx, cy, zf = -2.05, 2.62, C.Z_BACK
    R = 0.15
    parts = [
        cylinder("Clock_rim", (cx, cy, zf + 0.022), R, 0.044, lib["alu_black"], col, axis="z", segments=48, bevel=0.008, lm="props"),
        cylinder("Clock_face", (cx, cy, zf + 0.0445), R * 0.9, 0.002, lib["plastic_white"], col, axis="z", segments=48, lm="props"),
    ]
    for k in range(12):
        a = math.radians(k * 30)
        L = 0.026 if k % 3 == 0 else 0.014
        rr = R * 0.9 - 0.006 - L / 2
        parts.append(box(f"Clock_tick{k}", (cx + math.sin(a) * rr, cy + math.cos(a) * rr, zf + 0.047), (0.004 if k % 3 == 0 else 0.0025, L, 0.002), lib["plastic_black"], col, 0.0, lm="props", roll=-math.degrees(a)))
    for name, ang, L, wdt, mat, dz in (("hour", 353.5, 0.072, 0.007, lib["plastic_black"], 0.049), ("minute", 282.0, 0.112, 0.0045, lib["plastic_black"], 0.051), ("second", 132.0, 0.118, 0.0016, lib["cable_orange"], 0.053)):
        a = math.radians(ang)
        parts.append(box(f"Clock_{name}", (cx + math.sin(a) * L * 0.38, cy + math.cos(a) * L * 0.38, zf + dz), (wdt, L, 0.0015), mat, col, 0.0, lm="props", roll=-ang))
    parts.append(cylinder("Clock_hub", (cx, cy, zf + 0.054), 0.006, 0.004, lib["plastic_black"], col, axis="z", segments=16, lm="props"))
    join(parts, "Wall_clock")
