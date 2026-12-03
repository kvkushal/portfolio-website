"""Assembles the three HALO nodes as photographed (assets-src/halo/photos/full_setup.jpg):
gateway on the left, chest strap in the middle, arm strap on the right.

Positions are board millimetres measured from the rectified photos (x right,
y down from each board's top-left corner). Heights are mm above the bench.
Every part gets custom properties that the runtime reads from glTF extras:

  halo_part   stable part id, matching HALO_PARTS in src/features/halo
  explode     [x, y, z] offset in the node's frame, metres, Y up (three.js)
  xray        "board" on meshes that show the schematic layer
"""

import math

import bmesh
import bpy
from mathutils import Matrix, Vector

from . import geo, parts
from .geo import MM, catmull, resample, rounded_rect, slab, transform_bm, tube, uv_constant, v3
from .mats import swatch

PERF_T = 1.6
WIRE_R = 0.75  # 22 AWG PVC hookup wire, outer radius in mm


class Node:
    def __init__(self, name, key, lib, board_w, board_h, collection):
        self.name = name
        self.key = key
        self.lib = lib
        self.bw = board_w
        self.bh = board_h
        self.col = collection
        self.empty = bpy.data.objects.new(name, None)
        self.empty.empty_display_size = 0.02
        collection.objects.link(self.empty)
        self.empty["halo_node"] = key
        self.objects = []
        self.layout = {"board": {"w": board_w, "h": board_h}, "parts": [], "wires": [], "ports": {}}
        self.wiring = parts.Part(f"{key}-wiring", lib)

    # photo mm (x right, y down from the board's top-left) -> node-local mm (Blender, origin at board centre)
    def L(self, px, py):
        return px - self.bw / 2, self.bh / 2 - py

    def P(self, lx, ly):
        return lx + self.bw / 2, self.bh / 2 - ly

    def adopt(self, ob, part_id=None, explode=None, xray=None):
        ob.parent = self.empty
        if part_id:
            ob["halo_part"] = part_id
        if explode:
            dx, dy, dz = explode  # photo-frame mm: right, down, up
            ob["explode"] = [dx * MM, dz * MM, dy * MM]
        if xray:
            ob["xray"] = xray
        self.objects.append(ob)
        return ob

    def put(self, part, part_id, px, py, z=0.0, rz=0.0, explode=None, name=None):
        """Place a built Part with its local origin at photo (px, py), height z, rotation rz (deg, CCW from above)."""
        lx, ly = self.L(px, py)
        m = geo.mat_place(lx, ly, z, rz=rz)
        ob = part.finish(self.col)
        ob.name = name or part_id
        ob.matrix_basis = m
        self.adopt(ob, part_id, explode)
        rec = {"id": part_id, "ref": part.ref, "z": z, "height": part.height}
        if part.outline:
            rec["outline"] = [self.P(*(m @ v3(x, y, 0)).xy / MM) for x, y in part.outline]
        rec["pins"] = {k: self.P(*((m @ v3(x, y, 0)).xy / MM)) for k, (x, y) in part.pins.items()}
        self.layout["parts"].append(rec)
        return ob, m

    def port(self, name, px, py, z, extras=None):
        lx, ly = self.L(px, py)
        e = bpy.data.objects.new(name, None)
        e.empty_display_size = 0.005
        self.col.objects.link(e)
        e.location = v3(lx, ly, z)
        e.parent = self.empty
        if extras:
            for k, v in extras.items():
                e[k] = v
        self.layout["ports"][name] = [px, py, z]
        return e

    # ---------------------------------------------------------------- wires

    def wire(self, color, pts, r=WIRE_R, sides=8, samples=9, ends=True, kind="wire", net=None):
        """A PVC wire through photo-mm points (x, y, z). z is the wire centre height."""
        local = [(*self.L(x, y), z) for x, y, z in pts]
        dense = resample(catmull(local, samples), max(0.6, r * 0.9))
        bm, length = tube(dense, r, sides=sides)
        uv_constant(bm, *swatch("wire_" + color))
        self.wiring.add(bm, self.lib.wire)
        if ends:
            for q in (dense[0], dense[-1]):
                parts.solder_blob(self.wiring, q[0], q[1], q[2] - r * 0.9, r=r * 1.25, h=r * 1.3)
        self.layout["wires"].append({"color": color, "kind": kind, "net": net, "path": [[x, y] for x, y, _ in pts]})
        return dense

    def twisted_pair(self, colors, pts, r=WIRE_R, pitch=14.0):
        """Two wires twisted round each other along a shared centreline."""
        local = [(*self.L(x, y), z) for x, y, z in pts]
        centre = resample(catmull(local, 9), 0.5)
        cv = [Vector(c) for c in centre]
        s = 0.0
        tracks = ([], [])
        up = Vector((0, 0, 1))
        for i, c in enumerate(cv):
            if i:
                s += (cv[i] - cv[i - 1]).length
            t = (cv[min(i + 1, len(cv) - 1)] - cv[max(i - 1, 0)]).normalized()
            n1 = t.cross(up)
            if n1.length < 1e-6:
                n1 = Vector((1, 0, 0))
            n1.normalize()
            n2 = t.cross(n1).normalized()
            a = 2 * math.pi * s / pitch
            for k in (0, 1):
                ang = a + k * math.pi
                off = (n1 * math.cos(ang) + n2 * math.sin(ang)) * (r * 0.98)
                tracks[k].append(tuple(c + off))
        for k in (0, 1):
            bm, _ = tube(tracks[k], r, sides=8)
            uv_constant(bm, *swatch("wire_" + colors[k]))
            self.wiring.add(bm, self.lib.wire)
        self.layout["wires"].append({"color": colors[0], "kind": "pair", "path": [[x, y] for x, y, _ in pts]})
        return centre

    def ribbon(self, colors, pts, pitch=1.27, r=0.58):
        """Flat ribbon cable: conductors side by side along a centreline (photo mm)."""
        local = [(*self.L(x, y), z) for x, y, z in pts]
        centre = resample(catmull(local, 10), 0.6)
        cv = [Vector(c) for c in centre]
        n = len(colors)
        tracks = [[] for _ in range(n)]
        for i, c in enumerate(cv):
            t = (cv[min(i + 1, len(cv) - 1)] - cv[max(i - 1, 0)]).normalized()
            side = t.cross(Vector((0, 0, 1)))
            if side.length < 1e-6:
                side = Vector((1, 0, 0))
            side.normalize()
            for k in range(n):
                tracks[k].append(tuple(c + side * ((k - (n - 1) / 2) * pitch)))
        for k, col in enumerate(colors):
            bm, _ = tube(tracks[k], r, sides=7)
            uv_constant(bm, *swatch("wire_" + col))
            self.wiring.add(bm, self.lib.wire)
        self.layout["wires"].append({"color": colors[0], "kind": "ribbon", "path": [[x, y] for x, y, _ in pts]})
        return [[self.P(p[0], p[1]) for p in tr] for tr in tracks], tracks

    def finish_wiring(self):
        if len(self.wiring.bm.faces):
            ob = self.wiring.finish(self.col, angle=60)
            self.adopt(ob, None)
            ob["halo_wiring"] = self.key
        return self


# ------------------------------------------------------------------- boards

def perf_board(node, w, h, margin_x, margin_y, extra=None):
    """Single-sided perf board, 2.54 mm pitch. Top/bottom tile the perf map, sides are plain FR4."""
    lib = node.lib
    p = parts.Part(f"{node.key}-board", lib)
    bm = slab(rounded_rect(w, h, 0.9, 3), 0.0, PERF_T)
    uv = geo.ensure_uv(bm)
    xr = bm.loops.layers.uv.new("xray")
    tile = 8 * 2.54
    for f in bm.faces:
        for lp in f.loops:
            co = lp.vert.co / MM
            px, py = node.P(co.x, co.y)
            if abs(f.normal.z) > 0.5:
                lp[uv].uv = ((px - margin_x + 1.27) / tile, -(py - margin_y + 1.27) / tile)
            else:
                lp[uv].uv = (0.012, 0.012)
            lp[xr].uv = (px / w, 1.0 - py / h)
    p.add(bm, lib.perf)
    if extra:
        extra(p)
    ob = p.finish(node.col, angle=30)
    node.adopt(ob, f"{node.key}-board", xray="board")
    node.layout["board"].update({"kind": "perf", "margin": [margin_x, margin_y], "pitch": 2.54})
    return ob


# --------------------------------------------------------------------- arm

def build_arm(lib, col):
    n = Node("ARM_NODE", "arm", lib, 98.3, 73.5, col)

    def header2(p):
        # 1 x 2 male header near the boost converter
        for y in (52.4, 54.95):
            lx, ly = n.L(3.2, y)
            parts.swatch_box(p, lib.plastic, 2.5, 2.54, 2.5, lx, ly, PERF_T, "black_plastic", bevel=0.15)
            pin = geo.box(0.64, 0.64, 6.0, z0=PERF_T + 0.2, cx=lx, cy=ly, bevel=0.15)
            uv_constant(pin, 0.5, 0.5)
            p.add(pin, lib.tin)

    perf_board(n, 98.3, 73.5, 2.16, 2.46, extra=header2)
    z_mod = PERF_T + parts.HEADER

    n.put(parts.esp32_devkit("arm-esp32", lib), "arm-esp32", 18.825, 14.835, z_mod, explode=(-10, -20, 58))
    n.put(parts.bme280("arm-bme280", lib), "arm-bme280", 9.375, 41.55, z_mod, explode=(-16, -2, 40))

    # GY-521 stands on its edge behind a right-angle header, face toward the viewer
    g = parts.gy521_flat("arm-mpu6050", lib)
    g.transform(Matrix.Translation(v3(0, 0, PERF_T + 0.3 + 7.8)) @ Matrix.Rotation(math.radians(90), 4, "X"))
    parts.right_angle_header(g, -3.5 * 2.54, 1.25, 8, PERF_T + 0.3 + 1.4, 3.7, -2.4)
    g.outline = [(-10.6, 0.0), (10.6, 0.0), (10.6, -1.6), (-10.6, -1.6)]
    g.ref = "U3"
    g.height = 17.5
    n.put(g, "arm-mpu6050", 32.5, 42.7, 0.0, explode=(6, -4, 66))

    n.put(parts.mt3608("arm-mt3608", lib), "arm-mt3608", 26.09, 63.6, PERF_T + 1.2, explode=(-8, 22, 28))
    n.put(parts.tp4056_usbc("arm-tp4056", lib), "arm-tp4056", 59.0, 58.15, PERF_T + 1.2, explode=(16, 20, 44))
    n.put(parts.lipo_403048("arm-cell", lib), "arm-cell", 83.8, 25.45, PERF_T, explode=(30, -12, 34))

    n.put(parts.max30102("arm-max30102", lib), "arm-max30102", 107.0, 111.0, 0.0, rz=-24, explode=(8, 6, 34))
    tape = parts.Part("arm-max30102-tape", lib)
    tb = geo.box(19.0, 7.6, 3.6, z0=0.0, r=1.5, bevel=1.2)
    uv_constant(tb, *swatch("tape_black"))
    tape.add(tb, lib.rubber)
    tob = tape.finish(col)
    tob.matrix_basis = geo.mat_place(*n.L(100.4, 103.2), 0.0, rz=-58)
    n.adopt(tob, None)
    tob.parent = n.empty

    sw = parts.rocker_switch("arm-switch", lib)
    sw.transform(geo.mat_place(0, 0, 5.25, rx=90))
    n.put(sw, "arm-switch", 15.0, 93.0, 0.0, rz=-50.2, explode=(0, 0, 12))

    # ---- wiring (measured from arm_strap.jpg, laid out as in full_setup.jpg)
    n.wire("red", [(70.6, 1.6, 5.4), (67.6, 3.4, 5.8), (64.6, 9.0, 5.2), (63.2, 18.0, 3.3), (61.8, 30.0, 2.5),
                   (59.8, 40.0, 2.5), (57.9, 45.4, 4.1), (57.6, 47.3, 4.6)], r=0.62, net="VBAT")
    n.wire("black", [(71.9, 1.6, 5.4), (69.0, 4.2, 5.8), (66.0, 11.0, 4.8), (63.8, 20.0, 3.1), (60.0, 30.5, 2.4),
                     (58.6, 37.5, 2.4), (61.0, 43.0, 2.6), (64.0, 45.8, 3.9), (64.5, 47.3, 4.6)], r=0.62, net="GND")
    ribbon_path = [(49.2, 30.6, 2.3), (52.2, 24.0, 3.4), (55.8, 14.0, 4.8), (60.2, 4.0, 6.2), (66.0, -4.0, 4.0),
                   (76.0, -8.5, 0.6), (104.0, -16.0, 0.6), (127.0, -6.0, 0.6), (134.0, 17.0, 0.6), (131.0, 41.0, 0.6),
                   (122.0, 62.0, 0.6), (110.0, 82.0, 0.6), (103.5, 97.0, 0.6), (101.2, 101.5, 1.3)]
    n.ribbon(["gray", "blue", "purple", "green"], ribbon_path)
    # stripped ends of the ribbon conductors into the board
    for k, (ex, ey) in enumerate([(46.6, 33.9), (47.9, 33.5), (49.4, 32.4), (50.9, 31.0)]):
        sx = 49.2 + (k - 1.5) * 1.27 * 0.9
        n.wire(["gray", "blue", "purple", "green"][k], [(sx, 30.4, 2.3), ((sx + ex) / 2, (30.4 + ey) / 2, 2.6), (ex, ey, 1.9)],
               r=0.58, samples=6, net="I2C")
    n.twisted_pair(("green", "black"), [(27.2, 82.8, 4.8), (31.0, 80.4, 1.6), (38.0, 77.2, 0.9), (45.8, 74.6, 2.6),
                                        (47.2, 66.0, 2.6), (47.0, 56.0, 2.6)])
    n.wire("green", [(47.0, 56.0, 2.6), (47.3, 51.0, 2.4), (47.3, 48.0, 1.9)], net="SW")
    n.wire("black", [(47.0, 56.0, 2.6), (45.6, 58.0, 3.0), (43.0, 59.4, 4.0), (41.8, 59.9, 3.9)], net="SW")
    thin = 0.42
    n.wire("white", [(3.3, 29.8, 1.7), (3.4, 31.5, 4.2), (3.3, 34.0, 4.0), (3.2, 35.6, 1.7)], r=thin, net="3V3")
    n.wire("green", [(5.9, 29.8, 1.7), (6.0, 31.6, 3.8), (5.9, 34.0, 3.6), (5.8, 35.6, 1.7)], r=thin, net="GND")
    n.wire("white", [(8.4, 31.6, 1.7), (12.0, 31.2, 2.6), (20.0, 30.6, 2.4), (25.0, 30.4, 2.4), (27.8, 30.6, 1.7)], r=thin, net="SDA")
    n.wire("green", [(28.6, 29.8, 1.7), (28.8, 32.0, 3.6), (28.6, 34.5, 3.4), (28.5, 36.4, 1.7)], r=thin, net="SDA")
    n.wire("white", [(36.2, 29.8, 1.7), (35.0, 31.6, 3.9), (32.4, 34.2, 3.6), (31.0, 36.6, 1.7)], r=thin, net="SCL")

    # ports
    ant = pin_photo(n, "arm-esp32", "ANT")
    n.port("PORT_ARM_ESPNOW", ant[0], ant[1], z_mod + 1.6 + 1.2)
    return n.finish_wiring()


def pin_photo(node, part_id, pin):
    for rec in node.layout["parts"]:
        if rec["id"] == part_id:
            return rec["pins"][pin]
    raise KeyError(part_id)


# ------------------------------------------------------------------- chest

def build_chest(lib, col):
    n = Node("CHEST_NODE", "chest", lib, 150.0, 100.0, col)
    perf_board(n, 150.0, 100.0, 2.61, 3.01)
    z_mod = PERF_T + parts.HEADER

    n.put(parts.tp4056_micro("chest-tp4056", lib), "chest-tp4056", 18.3, 23.05, PERF_T + 1.2, explode=(-34, -16, 44))

    cell = parts.cell_18650("chest-cell", lib)
    foam = geo.box(57.0, 5.8, 4.0, z0=0.0, r=0.8, bevel=0.5, cx=88.5 - 81.6, cy=-(24.0 - 12.0))
    uv_constant(foam, *swatch("foam_white"))
    cell.add(foam, lib.plastic)
    n.put(cell, "chest-cell", 81.6, 12.0, PERF_T, explode=(0, -24, 34))

    n.put(parts.mt3608("chest-mt3608", lib), "chest-mt3608", 11.6, 76.35, PERF_T + 1.2, rz=-90, explode=(-40, 14, 28))
    n.put(parts.mq_module("chest-mq7", lib, "mq_a", "can"), "chest-mq7", 43.65, 58.95, z_mod, explode=(-20, -6, 66))
    n.put(parts.mq_module("chest-mq135", lib, "mq_b", "body"), "chest-mq135", 42.15, 84.75, z_mod, explode=(-24, 24, 46))
    n.put(parts.esp32_devkit("chest-esp32", lib), "chest-esp32", 79.25, 73.6, z_mod, rz=90, explode=(2, 12, 56))
    n.put(parts.ra02_adapter("chest-ra02", lib), "chest-ra02", 115.875, 53.125, z_mod, explode=(22, -8, 68))
    n.put(parts.gps_module("chest-gps", lib), "chest-gps", 123.55, 82.4, z_mod, explode=(32, 24, 46))
    n.put(parts.patch_antenna("chest-patch", lib), "chest-patch", 140.4, 33.35, PERF_T + 0.8, rz=9.9, explode=(42, -18, 76))

    sma = parts.sma_whip("chest-antenna", lib)
    n.put(sma, "chest-antenna", 124.0, -5.0, 0.0, explode=(8, -12, 22))

    sw = parts.rocker_switch("chest-switch", lib)
    sw.transform(geo.mat_place(0, 0, 5.25, rx=90))
    n.put(sw, "chest-switch", 58.5, -44.5, 0.0, rz=90, explode=(0, 0, 12))

    # ---- wiring
    n.twisted_pair(("green", "black"), [(42.6, -44.5, 4.8), (38.0, -46.8, 1.8), (29.3, -56.7, 0.9), (7.0, -66.0, 0.9),
                                        (-7.8, -80.7, 0.9), (-17.0, -88.0, 0.9), (-21.0, -80.0, 0.9), (-18.9, -71.0, 0.9),
                                        (-11.5, -54.8, 0.9), (-0.4, -29.0, 0.9), (16.3, -12.2, 0.9), (25.6, -3.0, 1.2),
                                        (28.8, 2.0, 2.6), (29.6, 7.6, 2.6)])
    n.wire("green", [(29.6, 7.6, 2.6), (30.2, 10.4, 2.3), (30.6, 12.4, 1.9)], net="SW")
    n.wire("black", [(29.6, 7.6, 2.6), (31.6, 9.6, 2.3), (33.0, 11.0, 1.9)], net="SW")
    n.wire("red", [(49.6, 8.4, 9.0), (46.0, 10.5, 6.5), (41.0, 14.6, 3.2), (35.0, 18.6, 3.0), (31.2, 20.2, 4.2)], r=0.65, net="VBAT")
    n.wire("black", [(49.6, 14.6, 8.0), (47.6, 20.0, 4.0), (49.0, 27.0, 2.6), (53.4, 35.0, 2.6), (57.2, 42.0, 3.2),
                     (60.4, 47.0, 7.2), (62.6, 42.0, 3.4), (62.6, 34.0, 2.6), (58.4, 28.4, 2.6), (46.0, 27.2, 2.6),
                     (36.0, 26.6, 2.8), (31.2, 26.3, 4.2)], r=0.65, net="GND")
    n.wire("red", [(31.2, 16.0, 4.2), (37.0, 17.0, 3.0), (46.5, 24.0, 2.8), (56.0, 33.0, 2.8), (64.5, 41.5, 2.8),
                   (69.8, 47.0, 4.6), (72.6, 50.2, 7.2)], r=0.65, net="5V")
    n.wire("black", [(124.2, 47.85, 8.9), (126.6, 47.4, 9.8), (129.6, 50.4, 8.2), (133.0, 58.0, 6.0), (134.2, 66.0, 6.2),
                     (131.4, 74.0, 9.8), (124.0, 96.0, 7.4), (117.0, 103.4, 0.9), (96.0, 107.2, 0.9), (60.0, 106.0, 0.9),
                     (20.0, 104.5, 0.9), (-10.0, 98.0, 0.9), (-24.0, 82.0, 0.9), (-40.0, 62.0, 0.9), (-48.5, 30.0, 0.9),
                     (-42.0, 12.0, 0.9), (-24.0, 1.5, 0.9), (-6.0, -2.8, 0.9), (20.0, -3.4, 0.9), (50.0, -3.8, 0.9),
                     (85.0, -5.4, 0.9), (110.0, -5.8, 0.9), (119.5, -5.2, 2.4), (123.6, -5.0, 4.9)],
           r=0.9, sides=8, ends=False, kind="coax", net="RF")
    n.wire("black", [(141.0, 46.0, 1.9), (141.3, 50.0, 2.1), (140.6, 58.0, 2.1), (139.7, 66.0, 2.5), (139.3, 72.0, 6.2),
                     (139.2, 76.5, 7.3)], r=0.55, ends=False, kind="coax", net="RF")

    esp = pin_photo(n, "chest-esp32", "ANT")
    n.port("PORT_CHEST_ESPNOW", esp[0], esp[1], z_mod + 1.6 + 1.2)
    mid = pin_photo(n, "chest-antenna", "MID")
    n.port("PORT_CHEST_LORA", mid[0], mid[1], 4.9)
    return n.finish_wiring()


# ----------------------------------------------------------------- gateway

def build_gateway(lib, col):
    # Gateway frame: x from the left strip's outer edge, y down from the strips' top end.
    n = Node("GATEWAY", "gateway", lib, 38.2, 165.0, col)
    bb = parts.Part("gateway-breadboard", lib)
    left = parts.breadboard_strip("_bb_left", lib, "bb_left")
    right = parts.breadboard_strip("_bb_right", lib, "bb_right")
    # move each strip into the gateway frame (origin at the frame centre) and merge
    for strip, cx, rz in ((left, 9.25, 0.0), (right, 28.95, 1.4)):
        lx, ly = n.L(cx, 82.5)
        pivot = v3(*n.L(cx, 0.0), 0)
        m = Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(rz), 4, "Z") @ Matrix.Translation(-pivot) @ Matrix.Translation(v3(lx, ly, 0))
        strip.transform(m)
        tmp = strip.finish(col)
        bmx = bmesh.new()
        bmx.from_mesh(tmp.data)
        xr = bmx.loops.layers.uv.new("xray")
        for f in bmx.faces:
            for lp in f.loops:
                co = lp.vert.co / MM
                px, py = n.P(co.x, co.y)
                lp[xr].uv = ((px + 3.0) / 47.0, 1.0 - (py + 2.0) / 169.0)
        bb.add(bmx, lib.breadboard)
        bpy.data.objects.remove(tmp)
    ob = bb.finish(col, angle=30)
    n.adopt(ob, "gateway-breadboard", xray="board")
    n.layout["board"].update({"kind": "breadboard", "xrayWindow": [-3.0, -2.0, 44.0, 167.0]})

    z_mod = 8.5 + parts.HEADER
    n.put(parts.esp32_devkit("gateway-esp32", lib), "gateway-esp32", 19.1, 66.0, z_mod, rz=90, explode=(0, 14, 48))
    n.put(parts.ra02_adapter("gateway-ra02", lib), "gateway-ra02", 19.4, 14.0, z_mod, rz=90, explode=(0, -16, 62))

    # wire antenna: thin black lead, heat-shrink sleeve, brass helix
    ant = parts.Part("gateway-antenna", lib)
    a0 = pin_photo(n, "gateway-ra02", "ANT")
    path = [(a0[0], a0[1], z_mod + 1.2 + 0.6), (a0[0] - 1.0, a0[1] - 4.0, z_mod + 2.0), (12.0, -10.0, 9.0), (18.0, -22.0, 2.4),
            (23.0, -36.0, 0.7), (30.0, -55.0, 0.7), (38.0, -72.0, 0.7), (43.5, -84.0, 0.8)]
    local = [(*n.L(x, y), z) for x, y, z in path]
    dense = resample(catmull(local, 10), 0.6)
    bm_, _ = tube(dense, 0.55, sides=7)
    uv_constant(bm_, *swatch("wire_black"))
    ant.add(bm_, lib.wire)
    s0 = Vector((*n.L(43.5, -84.0), 1.25))
    s1 = Vector((*n.L(48.6, -94.0), 1.25))
    sleeve = geo.lathe([(0, 0), (1.25, 0), (1.25, (s1 - s0).length), (0, (s1 - s0).length)], seg=16)
    d = (s1 - s0).normalized()
    rot = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    transform_bm(sleeve, Matrix.Translation(s0 * MM) @ rot)
    uv_constant(sleeve, 0.5, 0.5)
    ant.add(sleeve, lib.rubber)
    parts.helical_tip(ant, s1 + d * 0.2, d, length=10.6, turns=9, radius=1.45, wire=0.33)
    ob = ant.finish(col, angle=50)
    n.adopt(ob, "gateway-antenna", explode=(0, -10, 24))
    n.layout["wires"].append({"color": "black", "kind": "antenna", "path": [[x, y] for x, y, _ in path]})

    # USB cable from the DevKit's micro-B port, over the breadboard's left edge
    # and along the mat into a USB power bank beside the gateway (USB-A plug
    # with a strain-relief boot at that end too). Kushal asked for the gateway
    # to have a battery like the two straps.
    usb = parts.Part("gateway-usb", lib)
    up = pin_photo(n, "gateway-esp32", "USB")
    ux, uy = n.L(up[0], up[1] + 0.6)
    zc = z_mod + 1.6 + 1.4
    parts.micro_usb_plug(usb, ux, uy, zc, rz=-90)
    bank_c = (-105.0, 140.0)  # photo mm, left of the breadboard
    port_z = 8.0
    bank = parts.Part("gateway-powerbank", lib)
    bx, by = n.L(*bank_c)
    face_x = parts.power_bank(bank, bx, by, port_z)
    face_px = face_x + n.bw / 2  # back to photo mm
    parts.usb_a_plug(usb, face_x, by, port_z, rz=0)
    boot_end = face_px + 1.0 + 17.0 + 9.0  # where the strain relief ends
    cable_pts = [(up[0], up[1] + 22.0, zc), (up[0] - 0.6, up[1] + 30.0, zc - 1.5), (up[0] - 4.0, up[1] + 40.0, 11.6),
                 (up[0] - 10.0, up[1] + 52.0, 10.6), (1.0, 151.5, 10.35), (-1.2, 152.5, 9.9), (-3.4, 153.2, 7.6),
                 (-6.0, 154.0, 4.6), (-9.5, 154.6, 2.4), (-13.0, 155.0, 1.8), (-21.0, 153.0, 1.8),
                 (boot_end + 5.5, 148.0, 2.4), (boot_end + 2.5, 143.0, 4.8), (boot_end + 0.6, bank_c[1] + 0.5, 7.4),
                 (boot_end - 3.0, bank_c[1], port_z)]
    local = [(*n.L(x, y), z) for x, y, z in cable_pts]
    dense = resample(catmull(local, 10), 1.0)
    bm_, _ = tube(dense, 1.75, sides=10)
    uv_constant(bm_, *swatch("usb_white"))
    usb.add(bm_, lib.plastic)
    ob = usb.finish(col, angle=50)
    n.adopt(ob, "gateway-usb")
    ob = bank.finish(col, angle=40)
    ob.name = "gateway-powerbank"
    n.adopt(ob)
    # The hand-off to the command center leaves from the DevKit's USB port (the cable powers the gateway).
    start = dense[0]
    n.port("PORT_GATEWAY_USB", up[0], up[1], zc, extras={"path": [start[0] * MM, start[2] * MM, -start[1] * MM]})
    n.port("PORT_GATEWAY_USB_END", face_px, bank_c[1], port_z)
    n.port("PORT_GATEWAY_LORA", 51.2, -98.7, 1.25)
    n.layout["wires"].append({"color": "white", "kind": "usb", "path": [[x, y] for x, y, _ in cable_pts]})
    n.layout["powerbank"] = {"centre": list(bank_c), "size": [90.0, 60.0, 22.0], "port": [face_px, bank_c[1], port_z]}

    # jumper wires between the Ra-02 rows and the DevKit rows (solid-core, Dupont-free)
    jr = 0.72
    rows = lambda k: 3.76 + k * 2.54  # noqa: E731  breadboard row centres
    jumpers = [
        ("brown", [(6.2, rows(1), 8.6), (3.6, rows(1), 14.0), (-1.0, 9.0, 18.0), (-4.2, 20.0, 18.0), (-1.4, 36.0, 19.0),
                   (10.0, 49.0, 22.0), (24.0, 56.0, 21.0), (33.0, 58.6, 14.0), (32.0, rows(22), 8.6)]),
        ("gray", [(11.3, rows(0), 8.6), (11.5, 1.6, 16.0), (16.0, 0.6, 22.0), (22.0, 6.0, 25.0), (22.6, 20.0, 24.0),
                  (21.0, 40.0, 22.4), (16.0, 60.0, 21.0), (10.0, 78.0, 18.0), (7.0, 86.0, 13.0), (6.2, rows(33), 8.6)]),
        ("white", [(32.0, rows(6), 8.6), (36.4, rows(6), 15.0), (42.0, 21.0, 18.0), (44.4, 30.0, 17.0), (36.0, 52.0, 20.4),
                   (28.0, 70.0, 19.0), (30.0, 75.6, 15.0), (32.0, rows(29), 8.6)]),
        ("blue", [(32.0, rows(1), 8.6), (35.2, 4.4, 15.0), (37.4, 10.0, 22.0), (35.4, 30.0, 23.4), (26.0, 55.0, 21.4),
                  (18.0, 72.0, 19.0), (12.0, 77.0, 15.6), (6.2, rows(29), 8.6)]),
        ("red", [(32.0, rows(3), 8.6), (37.2, rows(3), 14.0), (46.0, 13.0, 18.0), (50.0, 25.0, 17.0), (44.0, 45.0, 19.4),
                 (30.0, 60.0, 21.4), (20.0, 63.0, 21.0), (12.0, 64.4, 15.0), (6.2, rows(24), 8.6)]),
        ("yellow", [(32.0, rows(4), 8.6), (38.2, rows(4), 14.0), (44.4, 20.0, 16.4), (42.0, 40.0, 18.4), (32.0, 62.0, 20.4),
                    (24.0, 78.0, 19.0), (14.0, 80.4, 15.0), (6.2, rows(30), 8.6)]),
        ("orange", [(32.0, rows(5), 8.6), (38.4, rows(5), 13.0), (41.4, rows(6), 13.0), (38.4, rows(7), 11.0), (32.0, rows(7), 8.6)]),
        ("orange", [(29.46, rows(33), 8.6), (34.6, 95.0, 14.0), (24.0, 104.0, 12.4), (0.0, 112.0, 8.0), (-14.0, 124.0, 3.0),
                    (-12.0, 145.0, 1.2), (-2.0, 156.0, 2.2), (4.6, 159.8, 11.0), (6.2, rows(62) - 0.6, 14.4)]),
        ("orange", [(32.0, rows(34), 8.6), (44.0, 96.0, 12.0), (54.0, 112.0, 7.0), (56.4, 132.0, 2.0), (50.0, 150.0, 3.0),
                    (40.0, 158.4, 10.0), (32.0, rows(62) - 0.6, 14.4)]),
    ]
    for color, pts in jumpers:
        n.wire(color, pts, r=jr, ends=False, kind="jumper", net="SPI" if color not in ("orange",) else "PWR")
    for x in (6.2, 32.0):
        parts.dupont_housing(n.wiring, *n.L(x, rows(62) - 0.6), 8.5)

    return n.finish_wiring()


# ------------------------------------------------------------------ layout

# Bench layout from full_setup.jpg, in chest-board photo mm. The HALO origin
# (ANCHOR_HALO) sits at (98, -6.5) so the whole spread is centred.
ORIGIN = (98.0, -6.5)
PLACEMENTS = {
    "chest": ((75.0, 50.0), 0.0),
    "arm": ((258.0, 52.4), -1.0),
    # gateway frame centre (20.25, 82.5) sits at chest (-108, 47)
    "gateway": ((-108.0, 47.0), 0.0),
}


def place_nodes(root, nodes):
    for n in nodes:
        (cx, cy), rz = PLACEMENTS[n.key]
        n.empty.parent = root
        n.empty.location = v3(cx - ORIGIN[0], -(cy - ORIGIN[1]), 0)
        n.empty.rotation_euler = (0, 0, math.radians(rz))
        n.layout["placement"] = {"x": (cx - ORIGIN[0]) * MM, "y": -(cy - ORIGIN[1]) * MM, "rz": rz}
