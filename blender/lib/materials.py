"""PBR materials for the garage.

Materials use only node patterns the glTF exporter understands (image ->
Principled input, Separate Color for packed roughness/metal, Normal Map,
Math:Round for alpha clip), so Cycles renders and the exported GLB match.
Colour work (tinting Poly Haven albedo, remapping roughness ranges) happens
on the pixels with numpy and the results are written to blender/out/tex/,
so the textures the browser gets are exactly what Cycles baked with.
"""

from __future__ import annotations

import math
import os

import bpy
import numpy as np

OUT_TEX = ""  # set by configure()
_cache: dict[str, bpy.types.Material] = {}


def configure(out_dir: str) -> None:
    global OUT_TEX
    OUT_TEX = os.path.join(out_dir, "tex")
    os.makedirs(OUT_TEX, exist_ok=True)


# ---------------------------------------------------------------- colour

def srgb_to_lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h: str) -> tuple[float, float, float, float]:
    h = h.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), 1.0)


def kelvin_rgb(k: float) -> tuple[float, float, float]:
    """Approximate linear RGB of a blackbody (normalised to max 1)."""
    t = k / 100.0
    if t <= 66:
        r = 255.0
        g = 99.4708025861 * math.log(t) - 161.1195681661
        b = 0.0 if t <= 19 else 138.5177312231 * math.log(t - 10) - 305.0447927307
    else:
        r = 329.698727446 * ((t - 60) ** -0.1332047592)
        g = 288.1221695283 * ((t - 60) ** -0.0755148492)
        b = 255.0
    rgb = [max(0.0, min(255.0, x)) / 255.0 for x in (r, g, b)]
    lin = [srgb_to_lin(x) for x in rgb]
    m = max(lin)
    return (lin[0] / m, lin[1] / m, lin[2] / m)


# ---------------------------------------------------------------- pixels

def load_px(path: str) -> np.ndarray:
    """Raw file values (no colour transform), float32 HxWx4, row 0 = bottom."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)


def save_px(arr: np.ndarray, name: str) -> str:
    """Write raw values to an 8-bit PNG in OUT_TEX. Returns the path."""
    path = os.path.join(OUT_TEX, name)
    h, w = arr.shape[:2]
    if arr.shape[2] == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), np.float32)], axis=2)
    img = bpy.data.images.new(name, w, h, alpha=True, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.clip(arr, 0, 1).astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path


def resize_px(arr: np.ndarray, size: int) -> np.ndarray:
    """Box-filter downscale by an integer factor to `size` (square inputs)."""
    h = arr.shape[0]
    if h == size:
        return arr
    f = h // size
    return arr[: size * f, : size * f].reshape(size, f, size, f, arr.shape[2]).mean(axis=(1, 3))


def luminance(arr: np.ndarray) -> np.ndarray:
    return arr[..., 0] * 0.2126 + arr[..., 1] * 0.7152 + arr[..., 2] * 0.0722


def periodic_noise(size: int, scale: float, seed: int, octaves: int = 4, falloff: float = 0.55) -> np.ndarray:
    """Tileable fractal noise in 0..1 built in the frequency domain."""
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size), np.float32)
    amp = 1.0
    total = 0.0
    fy = np.fft.fftfreq(size)[:, None]
    fx = np.fft.fftfreq(size)[None, :]
    r = np.sqrt(fx * fx + fy * fy)
    for o in range(octaves):
        f0 = scale * (2**o) / size
        white = rng.standard_normal((size, size))
        spec = np.fft.fft2(white) * np.exp(-((r / max(f0, 1e-6)) ** 2))
        layer = np.real(np.fft.ifft2(spec)).astype(np.float32)
        layer = (layer - layer.mean()) / (layer.std() + 1e-8)
        out += layer * amp
        total += amp
        amp *= falloff
    out /= total
    out = (out - out.min()) / (out.max() - out.min() + 1e-8)
    return out


def normal_from_height(h: np.ndarray, strength: float) -> np.ndarray:
    """Tangent-space normal map (OpenGL / glTF convention), tileable."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def percentile_norm(x: np.ndarray, lo: float = 2.0, hi: float = 98.0) -> np.ndarray:
    a, b = np.percentile(x, [lo, hi])
    return np.clip((x - a) / max(b - a, 1e-6), 0, 1)


# ---------------------------------------------------------------- node helpers

def _new(name: str) -> tuple[bpy.types.Material, bpy.types.NodeTree, bpy.types.Node]:
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (400, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m, nt, bsdf


def _img_node(nt, path: str, colorspace: str, x: float, y: float, interpolation: str = "Linear"):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = img
    n.interpolation = interpolation
    n.location = (x, y)
    uvn = nt.nodes.new("ShaderNodeUVMap")
    uvn.uv_map = "UVMap"
    uvn.location = (x - 220, y)
    nt.links.new(uvn.outputs["UV"], n.inputs["Vector"])
    return n


def pbr(
    name: str,
    base: tuple | str = (0.5, 0.5, 0.5, 1.0),
    rough: float | str = 0.5,
    metal: float | str = 0.0,
    normal: str | None = None,
    normal_strength: float = 1.0,
    rm: str | None = None,  # packed texture: G = roughness, B = metal
    emission: tuple | None = None,
    emission_strength: float = 0.0,
    alpha_clip: bool = False,
    coat: float = 0.0,
    coat_rough: float = 0.05,
    ior: float = 1.5,
    specular: float = 0.5,
) -> bpy.types.Material:
    if name in _cache:
        return _cache[name]
    m, nt, bsdf = _new(name)
    m["kv_mat"] = name

    if isinstance(base, str):
        n = _img_node(nt, base, "sRGB", -600, 300)
        nt.links.new(n.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_clip:
            rnd = nt.nodes.new("ShaderNodeMath")
            rnd.operation = "ROUND"
            rnd.location = (-250, 100)
            nt.links.new(n.outputs["Alpha"], rnd.inputs[0])
            nt.links.new(rnd.outputs[0], bsdf.inputs["Alpha"])
    else:
        bsdf.inputs["Base Color"].default_value = base

    if rm:
        n = _img_node(nt, rm, "Non-Color", -600, 0)
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-300, 0)
        nt.links.new(n.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    else:
        if isinstance(rough, str):
            n = _img_node(nt, rough, "Non-Color", -600, 0)
            nt.links.new(n.outputs["Color"], bsdf.inputs["Roughness"])
        else:
            bsdf.inputs["Roughness"].default_value = rough
        if isinstance(metal, str):
            n = _img_node(nt, metal, "Non-Color", -600, -150)
            nt.links.new(n.outputs["Color"], bsdf.inputs["Metallic"])
        else:
            bsdf.inputs["Metallic"].default_value = metal

    if normal:
        n = _img_node(nt, normal, "Non-Color", -600, -350)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.location = (-250, -350)
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(n.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
        m["kv_normal_node"] = nm.name

    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    if coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_rough

    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Specular IOR Level"].default_value = specular
    _cache[name] = m
    return m


def principled_of(m: bpy.types.Material) -> bpy.types.Node | None:
    if not m or not m.use_nodes:
        return None
    for n in m.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            return n
    return None


# ---------------------------------------------------------------- library

class Library:
    """Builds the garage materials once and hands them out by key."""

    def __init__(self, ph_files: dict[str, dict[str, str]]):
        self.ph = ph_files  # asset_id -> {map: path}
        self.m: dict[str, bpy.types.Material] = {}

    def __getitem__(self, key: str) -> bpy.types.Material:
        if key not in self.m:
            self.m[key] = getattr(self, "_" + key)()
        return self.m[key]

    def _tex(self, asset: str, mp: str) -> np.ndarray:
        return load_px(self.ph[asset][mp])

    # ---- floor: dark epoxy over concrete, roughness varies with wear
    def _epoxy(self):
        alb = self._tex("concrete_floor_worn_001", "Diffuse")
        rough = self._tex("concrete_floor_worn_001", "Rough")
        nor = self._tex("concrete_floor_worn_001", "nor_gl")
        size = 2048
        lum = luminance(alb[..., :3])
        var = lum / (lum.mean() + 1e-6)
        target = np.array([0.2, 0.208, 0.218], np.float32)  # sRGB of the coat
        col = target[None, None, :] * (var[..., None] ** 0.35)
        broad = periodic_noise(size, 2.0, 11, 3)
        col *= (0.94 + 0.12 * broad)[..., None]
        base = save_px(np.clip(col, 0, 1), "epoxy_base.png")
        r = percentile_norm(rough[..., 0])
        wear = periodic_noise(size, 5.0, 12, 4)
        rr = 0.11 + 0.12 * r + 0.07 * np.clip((wear - 0.5) * 2.0, 0, 1)
        rpath = save_px(np.repeat(rr[..., None], 3, axis=2), "epoxy_rough.png")
        n = nor[..., :3] * 2 - 1
        n[..., :2] *= 0.35
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        npath = save_px(n * 0.5 + 0.5, "epoxy_normal.png")
        return pbr("Epoxy floor", base, rpath, 0.0, npath, 1.0)

    def _safety_line(self):
        return pbr("Floor paint line", hex_lin("#e2561f"), 0.34, 0.0)

    # ---- walls: insulated cladding panels, cool light grey
    def _cladding(self):
        alb = self._tex("exterior_wall_cladding_03", "Diffuse")
        rough = self._tex("exterior_wall_cladding_03", "Rough")
        lum = luminance(alb[..., :3])
        var = lum / (lum.mean() + 1e-6)
        target = np.array([0.31, 0.322, 0.335], np.float32)
        col = target[None, None, :] * (var[..., None] ** 0.8)
        base = save_px(np.clip(col, 0, 1), "cladding_base.png")
        r = 0.55 + 0.25 * percentile_norm(rough[..., 0])
        rpath = save_px(np.repeat(r[..., None], 3, axis=2), "cladding_rough.png")
        return pbr("Wall cladding", base, rpath, 0.0, self.ph["exterior_wall_cladding_03"]["nor_gl"], 0.8)

    def _wall_dark(self):
        alb = self._tex("exterior_wall_cladding_03", "Diffuse")
        lum = luminance(alb[..., :3])
        var = lum / (lum.mean() + 1e-6)
        target = np.array([0.15, 0.155, 0.165], np.float32)
        col = target[None, None, :] * (var[..., None] ** 0.6)
        base = save_px(np.clip(col, 0, 1), "wall_dark_base.png")
        return pbr("Wall dado", base, 0.62, 0.0, self.ph["exterior_wall_cladding_03"]["nor_gl"], 0.6)

    def _ceiling(self):
        alb = self._tex("corrugated_iron_02", "Diffuse")
        arm = self._tex("corrugated_iron_02", "arm")
        lum = luminance(alb[..., :3])
        var = lum / (lum.mean() + 1e-6)
        target = np.array([0.1, 0.104, 0.108], np.float32)
        col = target[None, None, :] * (var[..., None] ** 0.5)
        base = save_px(np.clip(col, 0, 1), "deck_base.png")
        rm = np.zeros_like(arm[..., :3])
        rm[..., 1] = 0.45 + 0.3 * percentile_norm(arm[..., 1])
        rpath = save_px(rm, "deck_rm.png")
        return pbr("Ceiling deck", base, rm=rpath, normal=self.ph["corrugated_iron_02"]["nor_gl"], normal_strength=1.0)

    def _beam(self):
        return pbr("Steel beam", hex_lin("#25282c"), 0.5, 0.0)

    def _skirting(self):
        return pbr("Skirting", hex_lin("#1b1d20"), 0.55, 0.0)

    # ---- workbench
    def _powder_anthracite(self):
        return pbr("Powder coat anthracite", hex_lin("#353a3f"), 0.42, 0.0)

    def _powder_grey(self):
        return pbr("Powder coat grey", hex_lin("#71777d"), 0.45, 0.0)

    def _plywood(self):
        alb = self._tex("plywood", "Diffuse")
        rough = self._tex("plywood", "Rough")
        grey = luminance(alb[..., :3])[..., None]
        ply = alb[..., :3] * 0.75 + grey * 0.25
        base = save_px(np.clip(ply * 0.86, 0, 1), "plywood_base.png")
        r = 0.48 + 0.25 * percentile_norm(rough[..., 0])
        rpath = save_px(np.repeat(r[..., None], 3, axis=2), "plywood_rough.png")
        return pbr("Plywood", base, rpath, 0.0, self.ph["plywood"]["nor_gl"], 0.5)

    def _plywood_edge(self):
        # Birch ply edge: thin alternating veneer layers.
        size = 256
        rng = np.random.default_rng(4)
        rows = np.zeros(size, np.float32)
        y = 0
        dark = False
        while y < size:
            h = int(rng.integers(9, 14))
            rows[y : y + h] = 0.8 if not dark else 0.52
            if dark:
                rows[y : y + 2] = 0.42
            y += h
            dark = not dark
        grain = periodic_noise(size, 18, 5, 3)
        light = np.array([0.66, 0.56, 0.44], np.float32)
        col = light[None, None, :] * rows[:, None, None] * (0.9 + 0.2 * grain[..., None])
        base = save_px(np.clip(col, 0, 1), "plyedge_base.png")
        return pbr("Plywood edge", base, 0.6, 0.0)

    def _esd_mat(self):
        size = 512
        n1 = periodic_noise(size, 40, 21, 3)
        n2 = periodic_noise(size, 3, 22, 2)
        speck = (periodic_noise(size, 160, 24, 1) > 0.72).astype(np.float32)
        col = np.array([0.255, 0.275, 0.295], np.float32)[None, None, :] * (0.93 + 0.1 * n2[..., None] + 0.06 * speck[..., None])
        base = save_px(col, "esd_base.png")
        r = 0.8 + 0.1 * n1 + 0.06 * n2
        rpath = save_px(np.repeat(r[..., None], 3, axis=2), "esd_rough.png")
        npath = save_px(normal_from_height(periodic_noise(size, 90, 23, 2), 2.0), "esd_normal.png")
        return pbr("ESD mat", base, rpath, 0.0, npath, 0.4, specular=0.35)

    def _pegboard(self):
        # 10 mm square holes on a 38 mm pitch; one hole per tile.
        size = 64
        a = np.ones((size, size), np.float32)
        hole = int(round(size * 10 / 38))
        o = (size - hole) // 2
        a[o : o + hole, o : o + hole] = 0.0
        col = np.array(hex_lin("#3b4046")[:3], np.float32)
        srgb = np.where(col <= 0.0031308, col * 12.92, 1.055 * col ** (1 / 2.4) - 0.055)
        rgba = np.concatenate([np.broadcast_to(srgb, (size, size, 3)), a[..., None]], axis=2)
        base = save_px(rgba, "pegboard_base.png")
        return pbr("Tool panel", base, 0.45, 0.0, alpha_clip=True)

    # ---- metals and plastics
    def _alu_brushed(self):
        size = 512
        streak = periodic_noise(size, 6, 31, 2)
        streak = np.repeat(streak.mean(axis=1, keepdims=True), size, axis=1)  # horizontal brushing
        fine = periodic_noise(size, 120, 32, 2)
        r = 0.26 + 0.1 * streak + 0.05 * fine
        rm = np.zeros((size, size, 3), np.float32)
        rm[..., 1] = r
        rm[..., 2] = 1.0
        rpath = save_px(rm, "alu_brushed_rm.png")
        return pbr("Brushed aluminium", hex_lin("#c2c5c9"), rm=rpath)

    def _alu_dark(self):
        return pbr("Anodised aluminium dark", hex_lin("#3c3f43"), 0.38, 1.0)

    def _alu_black(self):
        return pbr("Anodised aluminium black", hex_lin("#1f2124"), 0.42, 1.0)

    def _alu_space_grey(self):
        return pbr("Laptop aluminium", hex_lin("#7d8186"), 0.33, 1.0)

    def _chrome(self):
        return pbr("Chrome", hex_lin("#e3e5e8"), 0.1, 1.0)

    def _steel_galv(self):
        size = 512
        n = periodic_noise(size, 14, 41, 4)
        col = np.array([0.6, 0.62, 0.64], np.float32)[None, None, :] * (0.85 + 0.3 * n[..., None])
        base = save_px(col, "galv_base.png")
        rm = np.zeros((size, size, 3), np.float32)
        rm[..., 1] = 0.38 + 0.25 * n
        rm[..., 2] = 1.0
        rpath = save_px(rm, "galv_rm.png")
        return pbr("Galvanised steel", base, rm=rpath)

    def _plastic_black(self):
        return pbr("Plastic black matte", hex_lin("#1a1b1d"), 0.52, 0.0)

    def _plastic_black_gloss(self):
        return pbr("Plastic black gloss", hex_lin("#121315"), 0.18, 0.0)

    def _plastic_grey(self):
        return pbr("Plastic grey", hex_lin("#4a4e53"), 0.5, 0.0)

    def _plastic_white(self):
        return pbr("Plastic white", hex_lin("#d9dbdd"), 0.45, 0.0)

    def _rubber(self):
        return pbr("Rubber black", hex_lin("#141516"), 0.75, 0.0)

    def _cable_black(self):
        return pbr("Cable black", hex_lin("#18191b"), 0.45, 0.0)

    def _cable_grey(self):
        return pbr("Cable grey", hex_lin("#6c7075"), 0.45, 0.0)

    def _cable_orange(self):
        return pbr("Cable orange", hex_lin("#c9541c"), 0.45, 0.0)

    def _cable_blue(self):
        return pbr("Cable blue", hex_lin("#2c5a8a"), 0.45, 0.0)

    def _fabric_black(self):
        size = 256
        n = periodic_noise(size, 60, 51, 2)
        col = np.array([0.105, 0.108, 0.115], np.float32)[None, None, :] * (0.9 + 0.2 * n[..., None])
        base = save_px(col, "fabric_base.png")
        npath = save_px(normal_from_height(periodic_noise(size, 70, 52, 1), 3.0), "fabric_normal.png")
        return pbr("Seat fabric", base, 0.88, 0.0, npath, 0.5)

    def _desk_laminate(self):
        size = 512
        n = periodic_noise(size, 8, 61, 3)
        col = np.array([0.15, 0.155, 0.165], np.float32)[None, None, :] * (0.96 + 0.08 * n[..., None])
        base = save_px(col, "laminate_base.png")
        r = 0.7 + 0.12 * periodic_noise(size, 20, 62, 3)
        rpath = save_px(np.repeat(r[..., None], 3, axis=2), "laminate_rough.png")
        return pbr("Desk laminate", base, rpath, 0.0, specular=0.35)

    def _diamond_plate(self):
        alb = self._tex("metal_plate", "Diffuse")
        arm = self._tex("metal_plate", "arm")
        lum = luminance(alb[..., :3])
        var = percentile_norm(lum)
        col = np.array([0.5, 0.52, 0.54], np.float32)[None, None, :] * (0.75 + 0.35 * var[..., None])
        base = save_px(np.clip(col, 0, 1), "plate_base.png")
        rm = np.zeros_like(arm[..., :3])
        rm[..., 1] = 0.32 + 0.3 * percentile_norm(arm[..., 1])
        rm[..., 2] = 1.0
        rpath = save_px(rm, "plate_rm.png")
        return pbr("Tread plate", base, rm=rpath, normal=self.ph["metal_plate"]["nor_gl"], normal_strength=1.0)

    def _shutter(self):
        alb = self._tex("painted_metal_shutter", "Diffuse")
        arm = self._tex("painted_metal_shutter", "arm")
        lum = luminance(alb[..., :3])
        var = lum / (lum.mean() + 1e-6)
        col = np.array([0.33, 0.345, 0.36], np.float32)[None, None, :] * (var[..., None] ** 0.7)
        base = save_px(np.clip(col, 0, 1), "shutter_base.png")
        rm = np.zeros_like(arm[..., :3])
        rm[..., 1] = 0.42 + 0.3 * percentile_norm(arm[..., 1])
        rpath = save_px(rm, "shutter_rm.png")
        return pbr("Roller shutter", base, rm=rpath, normal=self.ph["painted_metal_shutter"]["nor_gl"], normal_strength=1.0)

    def _acoustic(self):
        size = 256
        n = periodic_noise(size, 50, 71, 3)
        col = np.array([0.135, 0.14, 0.15], np.float32)[None, None, :] * (0.92 + 0.16 * n[..., None])
        base = save_px(col, "felt_base.png")
        npath = save_px(normal_from_height(periodic_noise(size, 80, 72, 2), 2.5), "felt_normal.png")
        return pbr("Acoustic felt", base, 0.95, 0.0, npath, 0.6)

    def _paint_red(self):
        return pbr("Paint red", hex_lin("#a3221d"), 0.32, 0.0)

    def _case_black(self):
        size = 256
        n = normal_from_height(periodic_noise(size, 110, 81, 1), 1.5)
        npath = save_px(n, "case_normal.png")
        return pbr("Hard case plastic", hex_lin("#1c1d1f"), 0.6, 0.0, npath, 0.6)

    def _case_orange(self):
        return pbr("Hard case orange", hex_lin("#b8481b"), 0.55, 0.0)

    def _bin_grey(self):
        return pbr("Parts bin", hex_lin("#5d6268"), 0.5, 0.0)

    def _window_frame(self):
        return pbr("Window frame", hex_lin("#2a2d31"), 0.42, 0.7)

    def _glass(self):
        return pbr("Window glass", hex_lin("#0b0e13"), 0.04, 0.0)

    # ---- displays and lights
    def _screen(self):
        return pbr("Screen", hex_lin("#040506"), 0.2, 0.0, specular=0.3)

    def _bezel(self):
        return pbr("Monitor bezel", hex_lin("#141517"), 0.45, 0.0)

    def _tube(self):
        c = kelvin_rgb(6000)
        return pbr("LED tube diffuser", (0.92, 0.92, 0.92, 1.0), 0.3, 0.0, emission=(c[0], c[1], c[2], 1.0), emission_strength=1.0)

    def _tube_bar(self):
        c = kelvin_rgb(6000)
        return pbr("LED bar diffuser", (0.92, 0.92, 0.92, 1.0), 0.3, 0.0, emission=(c[0], c[1], c[2], 1.0), emission_strength=1.0)

    def _housing_white(self):
        return pbr("Fixture housing", hex_lin("#cfd2d5"), 0.48, 0.0)

    def _led_red(self):
        return pbr("LED red", (0.2, 0.01, 0.01, 1), 0.3, 0.0, emission=(1.0, 0.05, 0.03, 1), emission_strength=6.0)

    def _led_green(self):
        return pbr("LED green", (0.01, 0.2, 0.05, 1), 0.3, 0.0, emission=(0.1, 1.0, 0.3, 1), emission_strength=5.0)

    def _led_amber(self):
        return pbr("LED amber", (0.2, 0.1, 0.0, 1), 0.3, 0.0, emission=(1.0, 0.45, 0.05, 1), emission_strength=5.0)

    def _led_white(self):
        return pbr("LED white", (0.3, 0.3, 0.3, 1), 0.3, 0.0, emission=(1.0, 0.95, 0.9, 1), emission_strength=4.0)

    def _led_blue(self):
        return pbr("LED blue", (0.0, 0.05, 0.2, 1), 0.3, 0.0, emission=(0.1, 0.35, 1.0, 1), emission_strength=4.0)

    def _led_strip_warm(self):
        c = kelvin_rgb(3500)
        return pbr("LED strip warm", (0.8, 0.8, 0.8, 1), 0.3, 0.0, emission=(c[0], c[1], c[2], 1), emission_strength=9.0)

    def _led_bias(self):
        # Bias-light strip on the back of each pit wall monitor (cool white, soft).
        c = kelvin_rgb(6500)
        return pbr("LED bias", (0.8, 0.8, 0.8, 1), 0.3, 0.0, emission=(c[0], c[1], c[2], 1), emission_strength=2.6)

    def _led_strip_cool(self):
        c = kelvin_rgb(5600)
        return pbr("LED strip cool", (0.8, 0.8, 0.8, 1), 0.3, 0.0, emission=(c[0], c[1], c[2], 1), emission_strength=7.0)

    def _display_amber(self):
        return pbr("Console display", (0.02, 0.01, 0.0, 1), 0.2, 0.0, emission=(1.0, 0.42, 0.08, 1), emission_strength=1.2)

    # ---- radio console, headset and bench clutter
    def _lcd_field(self):
        # Amber LCD backlight behind the segments (dim).
        return pbr("LED lcd", (0.03, 0.012, 0.0, 1), 0.25, 0.0, emission=(1.0, 0.36, 0.05, 1), emission_strength=0.085)

    def _lcd_segment(self):
        return pbr("LED lcd segment", (0.2, 0.08, 0.0, 1), 0.25, 0.0, emission=(1.0, 0.52, 0.12, 1), emission_strength=4.5)

    def _lcd_ghost(self):
        # Unlit segments still show faintly on a backlit LCD.
        return pbr("LED lcd ghost", (0.04, 0.015, 0.0, 1), 0.25, 0.0, emission=(1.0, 0.36, 0.05, 1), emission_strength=0.16)

    def _silkscreen(self):
        return pbr("Silkscreen", hex_lin("#cfd3d6"), 0.55, 0.0)

    def _rubber_orange(self):
        # Push-to-talk key: the safety orange, as rubber.
        return pbr("Rubber orange", hex_lin("#d9531e"), 0.6, 0.0)

    def _leatherette(self):
        return pbr("Leatherette", hex_lin("#121315"), 0.4, 0.0, coat=0.15, coat_rough=0.35)

    def _lcd_reflective(self):
        # Multimeter LCD: a grey-green reflective panel, unlit.
        return pbr("LCD reflective", hex_lin("#7b8678"), 0.22, 0.0)

    def _boot_grey(self):
        return pbr("Meter boot", hex_lin("#2d3034"), 0.7, 0.0)

    def _cable_red(self):
        return pbr("Cable red", hex_lin("#9e1f1b"), 0.42, 0.0)

    def _ceramic(self):
        return pbr("Mug ceramic", hex_lin("#e4e2dd"), 0.18, 0.0, coat=0.6, coat_rough=0.05)

    def _coffee(self):
        return pbr("Coffee", hex_lin("#1b0f08"), 0.08, 0.0)
