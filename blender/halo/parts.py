"""Builders for every component on the HALO boards.

Each builder returns a Part: one mesh with a few material slots, built in the
module's local frame (mm, X right, Y away from the viewer, Z up, module PCB
bottom at z = 0). Feature positions are measured from the rectified photos in
board millimetres and converted through the module's PhotoFrame, so 3D
features sit exactly on the photo pixels that show them.

Each Part also records `pins` (name -> local x, y) and an `outline` for the
x-ray schematic export.
"""

import math

import bmesh
from mathutils import Matrix

from . import geo
from .geo import MM, box, circle, cylinder, lathe, mat_place, prism, rounded_rect, slab, transform_bm, tube, uv_constant, uv_planar
from .mats import PhotoFrame, swatch

HEADER = 2.5  # plastic spacer of a 0.1" male header, mm


class Part:
    def __init__(self, name, lib):
        self.name = name
        self.lib = lib
        self.bm = bmesh.new()
        self.bm.loops.layers.uv.new("UVMap")
        self.mats = []
        self.pins = {}
        self.outline = None  # list of local (x, y) mm
        self.ref = None
        self.height = 0.0

    def add(self, bm, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        idx = self.mats.index(mat)
        for f in bm.faces:
            f.material_index = idx
        me = geo.bpy.data.meshes.new("_tmp")
        bm.to_mesh(me)
        bm.free()
        self.bm.from_mesh(me)
        geo.bpy.data.meshes.remove(me)

    def transform(self, matrix):
        bmesh.ops.transform(self.bm, matrix=matrix, verts=list(self.bm.verts))
        for k, (x, y) in list(self.pins.items()):
            p = matrix @ geo.v3(x, y, 0)
            self.pins[k] = (p.x / MM, p.y / MM)
        if self.outline:
            self.outline = [((matrix @ geo.v3(x, y, 0)).x / MM, (matrix @ geo.v3(x, y, 0)).y / MM) for x, y in self.outline]

    def finish(self, collection, angle=33.0):
        ob = geo.new_object(self.name, self.bm, self.mats, collection)
        geo.shade(ob, angle)
        return ob


# ------------------------------------------------------------------ helpers

def _sw(name):
    return lambda f: swatch(name)


def photo_box(part, frame, mat, w, d, h, cx, cy, z0, side="black_plastic", r=0.0, bevel=0.0):
    bm = box(w, d, h, z0=z0, r=r, bevel=bevel, cx=cx, cy=cy)
    uv_planar(bm, frame.uv, _sw(side))
    part.add(bm, mat)


def swatch_box(part, mat, w, d, h, cx, cy, z0, sw, r=0.0, bevel=0.0):
    bm = box(w, d, h, z0=z0, r=r, bevel=bevel, cx=cx, cy=cy)
    uv_constant(bm, *swatch(sw))
    part.add(bm, mat)


def pcb(part, frame, thickness, r, holes=(), edge="pcb_blue_edge", mat=None, size=None):
    w, h = size or (frame.w, frame.h)
    hole_polys = [circle(*frame.local(px, py), hr, 20) for px, py, hr in holes]
    bm = slab(rounded_rect(w, h, r, 3), 0.0, thickness, holes=hole_polys)
    uv_planar(bm, frame.uv, _sw(edge))
    part.add(bm, mat or part.lib.pcb)
    part.outline = rounded_rect(w, h, 0.0)


def solder_joints(part, points, z, cone_r=0.95, pin_len=0.9):
    """Solder fillets with clipped pin ends on top of a board at height z."""
    for x, y in points:
        bm = lathe([(0.0, z), (cone_r, z), (cone_r * 0.62, z + 0.32), (0.44, z + 0.62), (0.0, z + 0.7)], seg=12)
        transform_bm(bm, Matrix.Translation(geo.v3(x, y, 0)))
        uv_constant(bm, 0.5, 0.5)
        part.add(bm, part.lib.tin)
        if pin_len > 0:
            pb = box(0.64, 0.64, pin_len, z0=z + 0.2, cx=x, cy=y, bevel=0.12)
            uv_constant(pb, 0.5, 0.5)
            part.add(pb, part.lib.tin)


def header_bar(part, x0, y0, x1, y1, z_top=0.0, height=HEADER):
    """Black spacer of a straight male header under a module, between two pin centres."""
    length = math.hypot(x1 - x0, y1 - y0) + 2.54
    ang = math.degrees(math.atan2(y1 - y0, x1 - x0))
    bm = box(length, 2.5, height, z0=z_top - height, bevel=0.15)
    transform_bm(bm, mat_place((x0 + x1) / 2, (y0 + y1) / 2, 0, rz=ang))
    uv_constant(bm, *swatch("black_plastic"))
    part.add(bm, part.lib.plastic)


def row(x0, y0, n, dx=2.54, dy=0.0):
    return [(x0 + i * dx, y0 + i * dy) for i in range(n)]


def solder_blob(part, x, y, z, r=1.1, h=0.7):
    bm = lathe([(0.0, z), (r, z), (r * 0.75, z + h * 0.6), (0.0, z + h)], seg=14)
    transform_bm(bm, Matrix.Translation(geo.v3(x, y, 0)))
    uv_constant(bm, 0.5, 0.5)
    part.add(bm, part.lib.tin)


def micro_usb(part, frame, cx, cy, z0, depth, width, mouth="-x", height=2.75):
    """Micro-B receptacle: tin shell, dark mouth."""
    photo_box(part, frame, part.lib.metal, depth, width, height, cx, cy, z0, side="steel", bevel=0.25)
    sign = -1 if mouth.startswith("-") else 1
    if mouth.endswith("x"):
        mx = cx + sign * (depth / 2 + 0.02)
        swatch_box(part, part.lib.plastic, 0.12, width - 1.3, height - 0.9, mx, cy, z0 + 0.45, "black_plastic")
    else:
        my = cy + sign * (depth / 2 + 0.02)
        swatch_box(part, part.lib.plastic, width - 1.3, 0.12, height - 0.9, cx, my, z0 + 0.45, "black_plastic")


def tact_button(part, frame, cx, cy, z0):
    photo_box(part, frame, part.lib.metal, 4.2, 3.2, 1.35, cx, cy, z0, side="steel", bevel=0.15)
    bm = cylinder(0.8, 0.55, z0=z0 + 1.35, seg=16, bevel=0.15, cx=cx, cy=cy)
    uv_constant(bm, *swatch("black_plastic"))
    part.add(bm, part.lib.plastic)


def chip(part, frame, w, d, h, cx, cy, z0, legs="x", pitch=1.27, n=4, bevel=0.12):
    """Moulded IC body with gull-wing legs on two sides."""
    photo_box(part, frame, part.lib.plastic, w, d, h, cx, cy, z0, bevel=bevel)
    if not legs:
        return
    for i in range(n):
        off = (i - (n - 1) / 2) * pitch
        for s in (-1, 1):
            if legs == "x":
                lx, ly, lw, ld = cx + s * (w / 2 + 0.3), cy + off, 0.7, 0.4
            else:
                lx, ly, lw, ld = cx + off, cy + s * (d / 2 + 0.3), 0.4, 0.7
            swatch_box(part, part.lib.tin, lw, ld, 0.18, lx, ly, z0, "tin")


def gold_ufl(part, cx, cy, z0, with_plug=True):
    swatch_box(part, part.lib.gold, 2.6, 2.6, 0.9, cx, cy, z0, "gold", bevel=0.1)
    if with_plug:
        bm = cylinder(1.05, 1.05, z0=z0 + 0.9, seg=16, bevel=0.12, cx=cx, cy=cy)
        uv_constant(bm, 0.5, 0.5)
        part.add(bm, part.lib.gold)


# ------------------------------------------------------------------ modules

def esp32_devkit(name, lib):
    """DOIT ESP32 DevKit V1 (30 pins), photographed on the arm board."""
    f = PhotoFrame("esp32")
    p = Part(name, lib)
    p.ref = "U1"
    t = 1.6
    holes = [(-4.75, 2.96, 1.3), (-4.8, 26.3, 1.3), (42.5, 2.8, 1.3), (42.0, 26.5, 1.3)]
    pcb(p, f, t, 1.2, holes, edge="pcb_black")
    L = f.local
    # ESP-WROOM-32: module PCB and shield can
    mx, my = L((18.5 + 44.0) / 2, 15.0)
    photo_box(p, f, lib.pcb, 25.5, 18.0, 0.8, mx, my, t, side="pcb_black")
    sx, sy = L((19.96 + 37.17) / 2, (6.7 + 22.1) / 2)
    photo_box(p, f, lib.metal, 17.21, 15.4, 2.35, sx, sy, t + 0.8, side="steel", bevel=0.28)
    # castellated pads along the module edges (tin)
    for x in [19.6 + i * 1.27 for i in range(14)]:
        for yy in (6.05, 23.95):
            ux, uy = L(x, yy)
            swatch_box(p, lib.tin, 0.7, 0.9, 0.06, ux, uy, t, "tin")
    # micro USB, EN and BOOT buttons
    ux, uy = L(-4.1, 14.75)
    micro_usb(p, f, ux, uy, t, 6.0, 7.6, mouth="-x")
    for py in (7.125, 21.9):
        bx, by = L(-3.25, py)
        tact_button(p, f, bx, by, t)
    # AMS1117 (SOT-223) with tab and legs, CP2102 (QFN-28), tantalum cap
    ax, ay = L(6.0, 10.5)
    photo_box(p, f, lib.plastic, 6.5, 3.5, 1.6, ax, ay, t, bevel=0.1)
    tx, ty = L(6.0, 7.75)
    swatch_box(p, lib.tin, 3.0, 1.8, 0.15, tx, ty, t, "tin")
    for lx in (3.7, 6.0, 8.3):
        gx, gy = L(lx, 13.0)
        swatch_box(p, lib.tin, 0.7, 1.3, 0.15, gx, gy, t, "tin")
    qx, qy = L(5.4, 20.7)
    photo_box(p, f, lib.plastic, 5.0, 5.0, 0.9, qx, qy, t, bevel=0.06)
    cx_, cy_ = L(10.8, 8.8)
    photo_box(p, f, lib.plastic, 2.8, 3.6, 1.8, cx_, cy_, t, side="kapton", bevel=0.18)
    # small passives along the column right of the regulator (0603 / 0805)
    for py in (9.7, 11.6, 13.4, 15.2, 17.1, 19.0, 20.8):
        rx, ry = L(14.7, py)
        photo_box(p, f, lib.plastic, 2.1, 1.2, 0.5, rx, ry, t, side="ferrite")
    # header pins: solder joints on top, spacer bars below
    top = [L(3.1 + i * 2.54, 2.1) for i in range(15)]
    bot = [L(3.1 + i * 2.54, 27.46) for i in range(15)]
    solder_joints(p, top + bot, t)
    header_bar(p, *top[0], *top[-1])
    header_bar(p, *bot[0], *bot[-1])
    names_top = ["VIN", "GND", "D13", "D12", "D14", "D27", "D26", "D25", "D33", "D32", "D35", "D34", "VN", "VP", "EN"]
    names_bot = ["3V3", "GND2", "D15", "D2", "D4", "RX2", "TX2", "D5", "D18", "D19", "D21", "RX0", "TX0", "D22", "D23"]
    p.pins = {**dict(zip(names_top, top)), **dict(zip(names_bot, bot))}
    p.pins["ANT"] = L(41.0, 15.0)
    p.pins["USB"] = L(-7.2, 14.75)
    p.height = t + 0.8 + 2.35
    return p


def ra02_adapter(name, lib):
    """AI-Thinker Ra-02 (SX1278, 433 MHz) on its blue 2 x 8 pin carrier."""
    f = PhotoFrame("ra02")
    p = Part(name, lib)
    p.ref = "U4"
    t = 1.2
    pcb(p, f, t, 0.5, edge="pcb_blue_edge")
    L = f.local
    mx, my = L(117.9, 52.3)
    photo_box(p, f, lib.pcb, 16.8, 16.2, 0.8, mx, my, t, side="pcb_navy")
    # shield with the corner notch for the IPEX socket
    x0, x1, y0, y1 = 109.9, 126.2, 44.75, 59.75
    nx, ny = 122.4, 49.4
    outline = [L(x0, y1), L(x1, y1), L(x1, ny), L(nx, ny), L(nx, y0), L(x0, y0)]
    bm = prism(outline, t + 0.8, t + 0.8 + 2.3, bevel=0.22)
    uv_planar(bm, f.uv, _sw("steel"))
    p.add(bm, lib.metal)
    ix, iy = L(124.2, 47.85)
    gold_ufl(p, ix, iy, t + 0.8)
    for x in [110.6 + i * 2.0 for i in range(8)]:
        for yy in (44.4, 60.2):
            px_, py_ = L(x, yy)
            swatch_box(p, lib.tin, 0.9, 0.8, 0.08, px_, py_, t + 0.8, "tin")
    top = [L(107.7 + i * 2.54, 40.5) for i in range(8)]
    bot = [L(107.7 + i * 2.54, 65.6) for i in range(8)]
    solder_joints(p, top + bot, t)
    header_bar(p, *top[0], *top[-1])
    header_bar(p, *bot[0], *bot[-1])
    p.pins = {**dict(zip(["DIO3", "DIO4", "DIO1", "DIO0", "RST", "3V3", "GND", "GND1"], top)),
              **dict(zip(["DIO2", "DIO5", "SCK", "MISO", "MOSI", "NSS", "GND2", "GND3"], bot))}
    p.pins["IPEX"] = (ix, iy)
    p.pins["ANT"] = L(110.6, 44.4)
    p.height = t + 0.8 + 2.3
    return p


def mq_module(name, lib, crop, kind):
    """Flying-Fish MQ gas sensor module: 'can' (steel cap) or 'body' (black housing)."""
    f = PhotoFrame(crop)
    p = Part(name, lib)
    t = 1.6
    if kind == "can":
        holes = [(29.2, 50.8, 1.5), (29.2, 67.0, 1.5), (57.4, 50.8, 1.5), (57.4, 67.0, 1.5)]
        sensor = (40.25, 59.1)
        pins = [(58.1, 55.2), (58.1, 57.7), (58.1, 60.2), (58.1, 62.9)]
    else:
        holes = [(27.5, 76.6, 1.5), (27.5, 93.3, 1.5), (56.4, 76.6, 1.5), (56.4, 93.3, 1.5)]
        sensor = (39.0, 85.2)
        pins = [(56.4, 81.3), (56.4, 84.1), (56.4, 86.6), (56.4, 89.0)]
    pcb(p, f, t, 0.6, holes, edge="pcb_blue_edge")
    sx, sy = f.local(*sensor)
    z = t
    if kind == "can":
        # bakelite base, crimped lip, stainless can, gauze window
        base = lathe([(0, z + 0.4), (9.6, z + 0.4), (9.7, z + 2.0), (0, z + 2.0)], seg=48)
        transform_bm(base, Matrix.Translation(geo.v3(sx, sy, 0)))
        uv_constant(base, *swatch("bakelite"))
        p.add(base, lib.plastic)
        can = lathe([(0, z + 1.8), (10.15, z + 1.8), (10.2, z + 2.7), (9.3, z + 2.8), (9.25, z + 12.6),
                     (9.0, z + 13.45), (8.4, z + 13.7), (7.35, z + 13.7), (7.2, z + 13.3), (0, z + 13.3)], seg=56)
        transform_bm(can, Matrix.Translation(geo.v3(sx, sy, 0)))
        uv_constant(can, *swatch("steel"))
        p.add(can, lib.metal)
        gauze_r, gauze_z = 7.25, z + 13.25
        p.height = 13.7
    else:
        body = lathe([(0, z + 0.3), (9.75, z + 0.3), (9.8, z + 11.6), (9.5, z + 12.45), (8.8, z + 12.75),
                      (6.6, z + 12.75), (6.25, z + 12.2), (6.0, z + 12.0), (0, z + 12.0)], seg=56)
        transform_bm(body, Matrix.Translation(geo.v3(sx, sy, 0)))
        uv_constant(body, *swatch("black_plastic"))
        p.add(body, lib.plastic)
        gauze_r, gauze_z = 6.0, z + 12.0
        p.height = 12.75
    # gauze: a slightly domed disc with its own tiling map (4 mm per tile)
    prof = [(gauze_r * (1 - i / 6), gauze_z + 0.35 * math.sin(math.pi / 2 * i / 6)) for i in range(7)]
    g = lathe([(gauze_r + 0.02, gauze_z - 0.05)] + prof, seg=40)
    transform_bm(g, Matrix.Translation(geo.v3(sx, sy, 0)))
    uv = geo.ensure_uv(g)
    for fc in g.faces:
        for lp in fc.loops:
            co = lp.vert.co / MM
            lp[uv].uv = (co.x / 4.0, co.y / 4.0)
    p.add(g, lib.gauze)
    pts = [f.local(*q) for q in pins]
    solder_joints(p, pts, t, cone_r=0.85, pin_len=0.0)
    header_bar(p, *pts[0], *pts[-1])
    p.pins = dict(zip(["VCC", "GND", "DO", "AO"], pts))
    return p


def tp4056_micro(name, lib):
    """HW-107 TP4056 charger with DW01 protection, micro USB (chest strap)."""
    f = PhotoFrame("tp4056")
    p = Part(name, lib)
    t = 1.0
    pcb(p, f, t, 0.4, edge="pcb_navy")
    L = f.local
    ux, uy = L(5.8, 22.55)
    micro_usb(p, f, ux, uy, t, 5.4, 7.5, mouth="-x", height=2.6)
    cx_, cy_ = L(12.8, 21.5)
    chip(p, f, 3.9, 4.9, 1.45, cx_, cy_, t, legs="x", n=4)
    ex, ey = L(26.15, 22.9)
    chip(p, f, 2.6, 4.4, 1.0, ex, ey, t, legs="x", n=4, pitch=0.65)
    pads = {"OUT+": (29.6, 16.0), "B+": (29.6, 20.2), "B-": (29.6, 26.3), "OUT-": (29.6, 30.2), "IN+": (6.4, 16.0), "IN-": (6.4, 29.6)}
    for k, (px, py) in pads.items():
        bx, by = L(px, py)
        solder_blob(p, bx, by, t, r=0.95, h=0.55)
        p.pins[k] = (bx, by)
    for px, py in ((6.4, 16.0), (6.4, 29.6), (29.6, 16.0), (29.6, 30.2)):
        sx, sy = L(px, py)
        bm = cylinder(0.4, 1.2, z0=-1.2, seg=8, cx=sx, cy=sy)
        uv_constant(bm, 0.5, 0.5)
        p.add(bm, lib.tin)
    p.height = 2.6 + t
    return p


def tp4056_usbc(name, lib):
    """TP4056 charger with protection, USB-C (arm strap)."""
    f = PhotoFrame("tp4056c")
    p = Part(name, lib)
    t = 1.0
    pcb(p, f, t, 0.4, edge="pcb_navy")
    L = f.local
    # USB-C receptacle: stadium shell, mouth toward the board edge (-Y)
    ux, uy = L(59.95, 69.15)
    shell = prism(rounded_rect(8.94, 3.26, 1.6, 6), -7.35 / 2, 7.35 / 2)
    transform_bm(shell, Matrix.Rotation(math.radians(90), 4, "X"))
    transform_bm(shell, Matrix.Translation(geo.v3(ux, uy, t + 1.63)))
    uv_planar(shell, f.uv, _sw("steel"))
    p.add(shell, lib.metal)
    mouth = prism(rounded_rect(7.6, 2.1, 1.0, 6), 0, 0.12)
    transform_bm(mouth, Matrix.Rotation(math.radians(90), 4, "X"))
    transform_bm(mouth, Matrix.Translation(geo.v3(ux, uy - 7.35 / 2 - 0.02, t + 1.63)))
    uv_constant(mouth, *swatch("black_plastic"))
    p.add(mouth, lib.plastic)
    cx_, cy_ = L(61.4, 59.9)
    chip(p, f, 3.9, 4.9, 1.45, cx_, cy_, t, legs="x", n=4)
    ex, ey = L(62.7, 51.6)
    chip(p, f, 4.4, 3.0, 1.0, ex, ey, t, legs="y", n=4, pitch=0.65)
    dx, dy = L(56.3, 51.9)
    chip(p, f, 2.9, 1.6, 1.0, dx, dy, t, legs="y", n=3, pitch=0.95)
    pads = {"B+": (57.6, 47.4), "B-": (64.5, 47.4), "OUT+": (51.8, 47.3), "OUT-": (66.7, 47.3), "IN+": (52.6, 70.0), "IN-": (66.4, 70.0)}
    for k, (px, py) in pads.items():
        bx, by = L(px, py)
        solder_blob(p, bx, by, t, r=0.85, h=0.5)
        p.pins[k] = (bx, by)
    p.height = 3.26 + t
    return p


def mt3608(name, lib):
    """MT3608 2 A boost converter module (same board on both straps)."""
    f = PhotoFrame("mt3608")
    p = Part(name, lib)
    t = 1.2
    pcb(p, f, t, 0.8, edge="pcb_blue_edge")
    L = f.local
    # shielded power inductor (22 uH, marked 220): square ferrite base, round core
    ix, iy = L(31.4, 61.0)
    photo_box(p, f, lib.plastic, 9.6, 9.6, 1.3, ix, iy, t, side="ferrite", r=0.8, bevel=0.2)
    core = cylinder(4.3, 3.2, z0=t + 1.3, seg=40, bevel=0.35, cx=ix, cy=iy)
    uv_planar(core, f.uv, _sw("ferrite"))
    p.add(core, lib.plastic)
    for s in (-1, 1):
        swatch_box(p, lib.tin, 1.2, 3.2, 1.0, ix + s * 4.9, iy, t, "tin")
    # 3296W trimmer (10 k) with its brass screw toward the board edge
    tx, ty = L(18.9, 66.3)
    photo_box(p, f, lib.plastic, 9.6, 9.8, 4.8, tx, ty, t, side="trimmer_blue", bevel=0.3)
    screw = cylinder(1.1, 1.6, z0=0, seg=16, bevel=0.2)
    transform_bm(screw, Matrix.Rotation(math.radians(90), 4, "X"))
    transform_bm(screw, Matrix.Translation(geo.v3(tx - 3.3, ty - 4.9, t + 3.3)))
    uv_constant(screw, 0.5, 0.5)
    p.add(screw, lib.gold)
    # SS34 Schottky, MT3608 (SOT-23-6), two 1206 capacitors
    dx, dy = L(19.2, 57.6)
    photo_box(p, f, lib.plastic, 4.3, 2.6, 2.1, dx, dy, t, bevel=0.15)
    for s in (-1, 1):
        swatch_box(p, lib.tin, 0.9, 1.6, 0.4, dx + s * 2.5, dy, t, "tin")
    cx_, cy_ = L(33.0, 68.4)
    chip(p, f, 2.9, 1.6, 1.0, cx_, cy_, t, legs="y", n=3, pitch=0.95)
    for px in (28.65, 36.75):
        kx, ky = L(px, 68.9)
        photo_box(p, f, lib.ceramic, 1.6, 3.2, 1.2, kx, ky, t, side="ceramic_tan", bevel=0.12)
        for s in (-1, 1):
            swatch_box(p, lib.tin, 1.62, 0.45, 1.22, kx, ky + s * 1.38, t, "tin")
    pads = {"VOUT+": (10.5, 60.1), "VOUT-": (10.5, 67.9), "VIN+": (41.6, 59.9), "VIN-": (41.6, 67.4)}
    for k, (px, py) in pads.items():
        bx, by = L(px, py)
        solder_blob(p, bx, by, t, r=1.35, h=0.8)
        p.pins[k] = (bx, by)
        bm = cylinder(0.45, 1.2, z0=-1.2, seg=8, cx=bx, cy=by)
        uv_constant(bm, 0.5, 0.5)
        p.add(bm, lib.tin)
    p.height = 4.8 + t
    return p


def gps_module(name, lib):
    """GY-GPS6MV2 (HW-248) with the u-blox NEO-6M, backup cell and u.FL."""
    f = PhotoFrame("gps")
    p = Part(name, lib)
    t = 1.2
    holes = [(108.4, 71.6, 1.5), (108.7, 92.6, 1.5), (138.8, 83.5, 1.5), (139.0, 92.6, 1.5)]
    pcb(p, f, t, 0.5, holes, edge="pcb_blue_edge")
    L = f.local
    nx, ny = L(125.55, 82.2)
    swatch_box(p, lib.metal, 12.5, 15.6, 2.3, nx, ny, t, "steel", bevel=0.2)
    photo_box(p, f, lib.plastic, 12.1, 15.2, 0.06, nx, ny, t + 2.3, side="ceramic_white")
    ux, uy = L(139.2, 76.5)
    gold_ufl(p, ux, uy, t)
    bx, by = L(114.5, 92.1)
    cell = cylinder(2.9, 1.4, z0=t, seg=24, bevel=0.2, cx=bx, cy=by)
    uv_planar(cell, f.uv, _sw("steel"))
    p.add(cell, lib.metal)
    ex, ey = L(127.4, 93.0)
    chip(p, f, 4.0, 3.0, 1.35, ex, ey, t, legs="y", n=4)
    rx, ry = L(113.4, 81.2)
    chip(p, f, 1.6, 2.9, 1.1, rx, ry, t, legs="x", n=3, pitch=0.95)
    pts = [L(107.1, 77.9 + i * 2.5) for i in range(4)]
    solder_joints(p, pts, t, cone_r=0.9)
    header_bar(p, *pts[0], *pts[-1])
    p.pins = dict(zip(["VCC", "RX", "TX", "GND"], pts))
    p.pins["UFL"] = (ux, uy)
    p.height = t + 2.36
    return p


def patch_antenna(name, lib):
    """25 x 25 x 4 mm ceramic GPS patch with its feed point."""
    f = PhotoFrame("patch")
    p = Part(name, lib)
    bm = box(25.0, 25.0, 4.0, z0=0.0, r=1.4, bevel=0.35)
    uv_planar(bm, f.uv, _sw("ceramic_tan"))
    p.add(bm, lib.ceramic)
    solder_blob(p, 0.78, -1.91, 4.0, r=1.35, h=0.65)
    p.outline = rounded_rect(25.0, 25.0, 0.0)
    p.ref = "AE2"
    p.height = 4.65
    return p


def bme280(name, lib):
    """GY-BME280 (purple, 6 pins)."""
    f = PhotoFrame("bme280")
    p = Part(name, lib)
    t = 1.0
    pcb(p, f, t, 0.5, [(4.3, 45.0, 1.3), (14.45, 45.0, 1.3)], edge="pcb_purple")
    L = f.local
    sx, sy = L(9.4, 43.7)
    photo_box(p, f, lib.metal, 2.5, 2.5, 0.93, sx, sy, t, side="steel", bevel=0.08)
    for px in (5.75, 7.35, 8.95, 10.55, 12.15):
        cx_, cy_ = L(px, 38.95)
        photo_box(p, f, lib.ceramic, 0.9, 1.6, 0.5, cx_, cy_, t, side="ceramic_tan")
    pts = [L(3.05 + i * 2.54, 37.3) for i in range(6)]
    solder_joints(p, pts, t, cone_r=0.85)
    header_bar(p, *pts[0], *pts[-1])
    p.pins = dict(zip(["VCC", "GND", "SCL", "SDA", "CSB", "SDO"], pts))
    p.height = t + 0.93
    return p


def gy521_flat(name, lib):
    """GY-521 (MPU6050) lying flat in its own frame; the caller stands it up."""
    f = PhotoFrame("gy521")
    p = Part(name, lib)
    t = 1.6
    pcb(p, f, t, 0.6, [(2.2, 2.2, 1.05), (19.0, 2.2, 1.05)], edge="pcb_blue_edge")
    L = f.local
    qx, qy = L(10.6, 6.6)
    photo_box(p, f, lib.plastic, 4.0, 4.0, 0.9, qx, qy, t, bevel=0.05)
    rx, ry = L(16.65, 8.2)
    chip(p, f, 2.9, 1.6, 1.1, rx, ry, t, legs="y", n=3, pitch=0.95)
    for px, py in ((4.8, 4.8), (4.8, 6.3), (4.8, 7.8), (16.4, 4.8), (16.4, 6.3)):
        cx_, cy_ = L(px, py)
        photo_box(p, f, lib.ceramic, 1.6, 0.8, 0.55, cx_, cy_, t, side="ceramic_tan")
    lx, ly = L(5.8, 9.2)
    photo_box(p, f, lib.plastic, 1.0, 0.55, 0.4, lx, ly, t, side="white_plastic")
    pts = [L(10.6 + (i - 3.5) * 2.54, 14.2) for i in range(8)]
    solder_joints(p, pts, t, cone_r=0.8, pin_len=0.0)
    p.pins = dict(zip(["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"], pts))
    return p


def right_angle_header(part, x0, y_body, n, z_pin, y_leg, y_tip):
    """1 x n right-angle header lying on a board: legs drop at y_leg, pins run to y_tip at height z_pin."""
    lib = part.lib
    body = box(n * 2.54, 2.5, 2.5, z0=z_pin - 1.25, bevel=0.15, cx=x0 + (n - 1) * 1.27, cy=y_body)
    uv_constant(body, *swatch("black_plastic"))
    part.add(body, lib.plastic)
    s = 1.0 if y_leg > y_tip else -1.0
    for i in range(n):
        x = x0 + i * 2.54
        path = [(x, y_tip, z_pin), (x, y_leg - s * 1.0, z_pin), (x, y_leg - s * 0.2, z_pin - 0.2),
                (x, y_leg, z_pin - 1.0), (x, y_leg, -1.6)]
        pts = geo.catmull(path, 5)
        bm, _ = tube(pts, 0.34, sides=4)
        uv_constant(bm, 0.5, 0.5)
        part.add(bm, lib.tin)


def max30102(name, lib):
    """MAX30102 pulse oximeter breakout at the end of the arm ribbon."""
    f = PhotoFrame("max30102")
    p = Part(name, lib)
    t = 1.0
    pcb(p, f, t, 0.5, edge="pcb_purple")
    L = f.local
    ox, oy = L(7.0, 4.85)
    photo_box(p, f, lib.plastic, 5.6, 3.3, 1.55, ox, oy, t, bevel=0.1)
    for px, py in ((2.4, 3.6), (2.4, 5.4), (11.6, 3.6), (11.6, 5.4)):
        cx_, cy_ = L(px, py)
        photo_box(p, f, lib.plastic, 1.6, 0.8, 0.5, cx_, cy_, t, side="ferrite")
    pts = [L(7.0 + (i - 3) * 1.85, 11.4) for i in range(7)]
    solder_joints(p, pts, t, cone_r=0.6, pin_len=0.0)
    p.pins = dict(zip(["VIN", "SCL", "SDA", "INT", "IRD", "RD", "GND"], pts))
    p.height = t + 1.55
    return p


def cell_18650(name, lib, length=65.0, r=9.3):
    """18650 Li-ion cell (TSCOPE, 3.7 V 2000 mAh) lying along X, resting on z = 0."""
    p = Part(name, lib)
    rr = rect_uv("cell")
    circ = 2 * math.pi * r
    side = lathe([(r - 0.45, 0.25), (r, 0.75), (r, length - 0.75), (r - 0.45, length - 0.25)], seg=64)
    uv = geo.ensure_uv(side)
    for fc in side.faces:
        for lp in fc.loops:
            co = lp.vert.co / MM
            ang = math.atan2(co.y, co.x)  # lathe frame: 0 = +X
            if ang < 0:
                ang += 2 * math.pi
            a = math.degrees(ang)
            # fix the seam: use the face centre to decide which side of 0/360 a vertex belongs to
            fc_ang = math.degrees(math.atan2(fc.calc_center_median().y, fc.calc_center_median().x)) % 360
            if fc_ang > 270 and a < 90:
                a += 360
            if fc_ang < 90 and a > 270:
                a -= 360
            u = co.z / length
            # after laying the cell down, lathe angle 180 deg points up; the strip's v=0 (top) is its centre row
            vmm = (a - 180.0) / 360.0 * circ
            lp[uv].uv = rr(u, 0.5 + vmm / circ)
    p.add(side, lib.wrap)
    # ends: shrink-wrap lip, nickel cap, positive button
    for z0, z1, sign in ((0.0, 0.25, -1), (length - 0.25, length, 1)):
        lip = lathe([(r - 0.45, z1 if sign < 0 else z0), (r - 2.2, z1 if sign < 0 else z0)], seg=48)
        uv_constant(lip, *swatch("blue_wrap"))
        p.add(lip, lib.wrap)
    neg = lathe([(r - 2.2, 0.25), (r - 2.4, 0.05), (0.0, 0.05)], seg=48)
    uv_constant(neg, 0.5, 0.5)
    p.add(neg, lib.tin)
    pos = lathe([(r - 2.2, length - 0.25), (4.3, length - 0.1), (3.9, length + 0.2), (3.6, length + 0.75), (0.0, length + 0.8)], seg=40)
    uv_constant(pos, 0.5, 0.5)
    p.add(pos, lib.tin)
    # lay along +X with the + end at +X, centred
    p.transform(Matrix.Translation(geo.v3(0, 0, r)) @ Matrix.Rotation(math.radians(90), 4, "Y")
                @ Matrix.Translation(geo.v3(0, 0, -length / 2)))
    p.outline = rounded_rect(length, 2 * r, 0.0)
    p.ref = "BT1"
    p.height = 2 * r
    return p


def rect_uv(crop_id):
    """(s, t) in 0..1 over a crop (t down) -> Blender UV."""
    from .mats import rect
    u0, v0, u1, v1 = rect(crop_id)["uv"]
    return lambda s, t: (u0 + s * (u1 - u0), 1.0 - (v0 + t * (v1 - v0)))


def lipo_403048(name, lib):
    """403048 LiPo pouch (3.7 V 800 mAh): 30 x 48 x 4 mm with the label crop on top."""
    f = PhotoFrame("lipo")
    p = Part(name, lib)
    w, d, h = f.w, f.h, 4.0
    bm = box(w, d, h, z0=0.0, r=1.0, bevel=1.1)
    mx0, my0, mx1, my1 = f.mm

    def top(x, y):
        px, py = f.photo(x, y)
        return ((px - mx0) / (mx1 - mx0), 1.0 - (py - my0) / (my1 - my0))

    uv_planar(bm, top, lambda fc: (0.97, 0.5), up=0.3)
    p.add(bm, lib.lipo)
    p.outline = rounded_rect(w, d, 0.0)
    p.ref = "BT1"
    p.height = h
    return p


def rocker_switch(name, lib):
    """KCD11 mini rocker switch, built upright (terminals down) at the origin."""
    p = Part(name, lib)
    swatch_box(p, lib.plastic, 15.0, 10.5, 1.6, 0, 0, 0, "black_plastic", r=0.6, bevel=0.3)
    swatch_box(p, lib.plastic, 13.0, 8.6, 9.0, 0, 0, -9.0, "black_plastic", r=0.4, bevel=0.2)
    rocker = box(11.2, 6.6, 2.2, z0=0.0, r=0.5, bevel=0.5)
    transform_bm(rocker, mat_place(0, 0, 1.4, ry=-7))
    uv_constant(rocker, *swatch("black_plastic"))
    p.add(rocker, lib.plastic)
    swatch_box(p, lib.plastic, 1.6, 1.6, 0.1, -3.2, 0, 2.95, "white_plastic", r=0.8)
    for s in (-1, 1):
        swatch_box(p, lib.tin, 0.8, 4.8, 6.5, s * 2.6, 0, -15.5, "tin")
    p.pins = {"T1": (-2.6, 0), "T2": (2.6, 0)}
    p.ref = "SW1"
    return p


def sma_whip(name, lib, coax_len=0.0):
    """SMA jack on the coax, right-angle SMA plug and the 433 MHz rubber whip.

    Built along +X from the coax end at the origin; the whip leaves the elbow
    in the XY plane at +65 degrees, lying on the bench (z = 0 is the bench).
    """
    p = Part(name, lib)
    zc = 4.9  # axis height: the whip's base radius, so it rests on the bench

    def along_x(bm, x0):
        transform_bm(bm, Matrix.Translation(geo.v3(x0, 0, zc)) @ Matrix.Rotation(math.radians(90), 4, "Y"))
        uv_constant(bm, 0.5, 0.5)
        return bm

    p.add(along_x(lathe([(0, 0), (1.7, 0), (1.7, 5.5), (2.3, 6.0), (0, 6.0)], seg=24), 0.0), lib.gold)
    p.add(along_x(lathe([(0, 6.0), (4.6, 6.0), (4.6, 8.8), (0, 8.8)], seg=6), 0.0), lib.gold)  # hex
    thread = [(0, 8.8)]
    for i in range(14):
        z = 8.8 + i * 0.5
        thread += [(3.15, z + 0.1), (2.95, z + 0.35)]
    thread += [(3.0, 15.8), (0, 15.8)]
    p.add(along_x(lathe(thread, seg=28), 0.0), lib.gold)
    seg = 36
    nut = lathe([(0, 15.6), (4.0, 15.6), (4.0, 21.4), (3.6, 21.8), (0, 21.8)], seg=seg)
    for v in nut.verts:
        a = math.atan2(v.co.y, v.co.x)
        rr = math.hypot(v.co.x, v.co.y)
        if rr > 3.9 * MM:
            k = 1.0 - 0.035 * (1 if int(round(a / (2 * math.pi / seg))) % 2 else 0)
            v.co.x *= k
            v.co.y *= k
    p.add(along_x(nut, 0.0), lib.gold)
    elbow = lathe([(0, 21.8), (3.3, 21.8), (3.3, 27.6), (2.4, 28.6), (0, 28.6)], seg=28)
    p.add(along_x(elbow, 0.0), lib.gold)
    # whip
    ang = 65.6
    whip = lathe([(0, 0), (3.4, 0), (3.4, 2.0), (4.7, 2.2), (4.9, 3.0), (4.75, 5.5), (4.9, 6.2), (4.7, 8.4),
                  (4.4, 20.0), (4.0, 34.0), (3.75, 42.0), (3.6, 44.5), (3.0, 46.6), (1.8, 47.8), (0, 48.2)], seg=40)
    transform_bm(whip, Matrix.Translation(geo.v3(25.0, 0, zc)) @ Matrix.Rotation(math.radians(ang), 4, "Z")
                 @ Matrix.Rotation(math.radians(90), 4, "Y") @ Matrix.Translation(geo.v3(0, 0, -1.5)))
    uv_constant(whip, 0.5, 0.5)
    p.add(whip, lib.rubber)
    collar = lathe([(0, 0), (3.5, 0), (3.5, 2.0), (0, 2.0)], seg=28)
    transform_bm(collar, Matrix.Translation(geo.v3(25.0, 0, zc)) @ Matrix.Rotation(math.radians(ang), 4, "Z")
                 @ Matrix.Rotation(math.radians(90), 4, "Y") @ Matrix.Translation(geo.v3(0, 0, -1.5)))
    uv_constant(collar, 0.5, 0.5)
    p.add(collar, lib.gold)
    dirx, diry = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    p.pins = {"COAX": (0.0, 0.0), "TIP": (25.0 + dirx * 46.0, diry * 46.0), "MID": (25.0 + dirx * 24.0, diry * 24.0)}
    p.height = zc + 4.9
    p.ref = "AE1"
    return p


def helical_tip(part, base, direction, length=10.6, turns=8, radius=1.5, wire=0.32):
    """Brass spring antenna at the end of the gateway wire."""
    d = direction.normalized()
    ref = geo.Vector((0, 0, 1)) if abs(d.z) < 0.9 else geo.Vector((1, 0, 0))
    n1 = d.cross(ref).normalized()
    n2 = d.cross(n1).normalized()
    pts = []
    steps = turns * 16
    for i in range(steps + 1):
        t = i / steps
        a = 2 * math.pi * turns * t
        c = base + d * (length * t) + (n1 * math.cos(a) + n2 * math.sin(a)) * radius
        pts.append((c.x, c.y, c.z))
    bm, _ = tube(pts, wire, sides=6)
    uv_constant(bm, 0.5, 0.5)
    part.add(bm, part.lib.gold)


def breadboard_strip(name, lib, strip, w=18.5, h=165.0, height=8.5):
    """Half of a split 830-point breadboard, top face mapped to the breadboard drawing."""
    from .mats import bb_uv, bb_white
    p = Part(name, lib)
    bm = box(w, h, height, z0=0.0, r=0.5, bevel=0.45)

    def top(x, y):
        return bb_uv(strip, x + w / 2, h / 2 - y)

    uv_planar(bm, top, lambda fc: bb_white())
    p.add(bm, lib.breadboard)
    p.outline = rounded_rect(w, h, 0.0)
    p.height = height
    return p


def dupont_housing(part, x, y, z, rz=0.0):
    swatch_box_rot(part, part.lib.plastic, 2.5, 2.5, 6.0, x, y, z, rz, "black_plastic")


def swatch_box_rot(part, mat, w, d, h, x, y, z0, rz, sw):
    bm = box(w, d, h, z0=0.0, bevel=0.2)
    transform_bm(bm, mat_place(x, y, z0, rz=rz))
    uv_constant(bm, *swatch(sw))
    part.add(bm, mat)


def micro_usb_plug(part, x, y, z, rz, length=16.0):
    """Moulded micro-B plug (white overmould, tin tongue) pointing along local -X, origin at the tongue tip."""
    lib = part.lib
    tongue = box(6.0, 6.6, 1.8, z0=-0.9, bevel=0.2, cx=3.0)
    transform_bm(tongue, mat_place(x, y, z, rz=rz))
    uv_constant(tongue, 0.5, 0.5)
    part.add(tongue, lib.tin)
    mould = box(length - 6.0, 10.5, 6.0, z0=-3.0, r=1.0, bevel=1.4, cx=6.0 + (length - 6.0) / 2)
    transform_bm(mould, mat_place(x, y, z, rz=rz))
    uv_constant(mould, *swatch("usb_white"))
    part.add(mould, lib.plastic)
    relief = lathe([(0, 0), (2.9, 0), (2.5, 5.0), (2.1, 9.0), (0, 9.0)], seg=20)
    transform_bm(relief, mat_place(x, y, z, rz=rz) @ Matrix.Translation(geo.v3(length, 0, 0)) @ Matrix.Rotation(math.radians(90), 4, "Y"))
    uv_constant(relief, *swatch("usb_white"))
    part.add(relief, lib.plastic)


def usb_a_plug(part, x, y, z, rz, length=17.0):
    """Moulded USB-A plug pushed into a receptacle along local -X. Origin at the
    receptacle face: the steel shell sits inside the port (1 mm shows), the
    white overmould and its strain-relief boot trail along +X."""
    lib = part.lib
    shell = box(12.0, 12.0, 4.5, z0=-2.25, bevel=0.2, cx=-5.0)
    transform_bm(shell, mat_place(x, y, z, rz=rz))
    uv_constant(shell, 0.5, 0.5)
    part.add(shell, lib.tin)
    mould = box(length, 15.5, 7.6, z0=-3.8, r=1.6, bevel=1.2, cx=1.0 + length / 2)
    transform_bm(mould, mat_place(x, y, z, rz=rz))
    uv_constant(mould, *swatch("usb_white"))
    part.add(mould, lib.plastic)
    relief = lathe([(0, 0), (3.2, 0), (2.7, 4.5), (2.15, 9.0), (0, 9.0)], seg=20)
    transform_bm(relief, mat_place(x, y, z, rz=rz) @ Matrix.Translation(geo.v3(1.0 + length, 0, 0)) @ Matrix.Rotation(math.radians(90), 4, "Y"))
    uv_constant(relief, *swatch("usb_white"))
    part.add(relief, lib.plastic)


def power_bank(part, cx, cy, port_z, w=90.0, d=60.0, h=22.0):
    """Pocket USB power bank lying flat (mm, node-local, centre cx/cy on the bench):
    a soft-touch shell with rounded corners and bevelled edges, the USB-A output
    and an empty USB-C input on its +X end, four charge LEDs (three lit) and a
    button on the top near that end. Returns the output port's face x."""
    lib = part.lib
    body = box(w, d, h, z0=0.0, r=7.0, bevel=1.8, cx=cx, cy=cy, seg=5)
    uv_constant(body, 0.5, 0.5)
    part.add(body, lib.powerbank)
    fx = cx + w / 2
    # USB-A receptacle surround and the USB-C input beside it.
    for (yy, ww, hh) in ((0.0, 13.6, 6.2), (17.0, 9.4, 3.6)):
        sur = box(0.8, ww, hh, z0=port_z - hh / 2, cx=fx + 0.2, cy=cy + yy)
        uv_constant(sur, 0.5, 0.5)
        part.add(sur, lib.rubber)
    for k in range(4):
        led = cylinder(0.85, 0.4, z0=h - 0.1, seg=16, cx=fx - 9.0, cy=cy - 9.0 + k * 4.6)
        uv_constant(led, 0.5, 0.5)
        part.add(led, lib.led_blue if k < 3 else lib.rubber)
    btn = cylinder(2.3, 0.55, z0=h - 0.2, seg=24, bevel=0.2, cx=fx - 9.0, cy=cy + 13.5)
    uv_constant(btn, 0.5, 0.5)
    part.add(btn, lib.rubber)
    return fx
