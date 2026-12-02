"""Physically based materials for the HALO build, plus atlas UV lookups.

The atlas (blender/out/halo/tex/atlas.png) holds the photo crops and flat
swatches written by textures.mjs. Every material that samples it uses the same
UV layer, so a part can mix photo-mapped tops with swatch-coloured sides.
"""

import json
import os

import bmesh  # noqa: F401  (imported for callers that type-check bmesh objects)
import bpy

TEX_DIR = None
_atlas = None
_bb = None


def init(tex_dir):
    global TEX_DIR, _atlas, _bb
    TEX_DIR = tex_dir
    with open(os.path.join(tex_dir, "atlas.json")) as f:
        _atlas = json.load(f)
    with open(os.path.join(tex_dir, "breadboard.json")) as f:
        _bb = json.load(f)


def rect(crop_id):
    return _atlas["rects"][crop_id]


def _to_blender_uv(u, v):
    # glTF / image space has v pointing down; Blender UVs point up.
    return (u, 1.0 - v)


def swatch(name):
    r = _atlas["rects"]["sw_" + name]["uv"]
    return _to_blender_uv((r[0] + r[2]) / 2, (r[1] + r[3]) / 2)


class PhotoFrame:
    """Maps a module's local mm coordinates (Blender convention, Y up) onto its photo crop.

    The crop's `pcb` rectangle is in photographed board mm (x right, y down).
    The module's local origin is that rectangle's centre.
    """

    def __init__(self, crop_id, source="atlas"):
        meta = _atlas if source == "atlas" else _bb
        r = meta["rects"][crop_id]
        self.id = crop_id
        self.uv0 = r["uv"]
        self.mm = r["mm"]
        x0, y0, x1, y1 = r["pcb"]
        self.cx = (x0 + x1) / 2
        self.cy = (y0 + y1) / 2
        self.w = x1 - x0
        self.h = y1 - y0

    def photo(self, lx, ly):
        return self.cx + lx, self.cy - ly

    def local(self, px, py):
        return px - self.cx, self.cy - py

    def uv(self, lx, ly):
        px, py = self.photo(lx, ly)
        mx0, my0, mx1, my1 = self.mm
        u0, v0, u1, v1 = self.uv0
        u = u0 + (px - mx0) / (mx1 - mx0) * (u1 - u0)
        v = v0 + (py - my0) / (my1 - my0) * (v1 - v0)
        return _to_blender_uv(u, v)


def bb_uv(strip, x_mm, y_mm):
    """UV on the breadboard map for a point on a strip (strip-local mm, x right, y down from its top end)."""
    r = _bb["rects"][strip]
    u0, v0, u1, v1 = r["uv"]
    _, _, w, h = r["mm"]
    return _to_blender_uv(u0 + x_mm / w * (u1 - u0), v0 + y_mm / h * (v1 - v0))


def bb_white():
    # a point in the white margin of the breadboard map
    return _to_blender_uv(4 / 512, 8 / 2048)


# ---------------------------------------------------------------- materials

_images = {}


def _image(name, colorspace="sRGB"):
    key = (name, colorspace)
    if key not in _images:
        img = bpy.data.images.load(os.path.join(TEX_DIR, name), check_existing=True)
        img.colorspace_settings.name = colorspace
        _images[key] = img
    return _images[key]


def _inp(node, *names):
    for n in names:
        if n in node.inputs:
            return node.inputs[n]
    raise KeyError(f"{node.name} has none of {names}")


def principled(name, *, color=(0.8, 0.8, 0.8), tex=None, rough=0.5, metal=0.0, coat=0.0, coat_rough=0.1,
               normal=None, normal_strength=1.0, orm=None, repeat=False, specular=0.5, ior=1.5):
    """A Principled BSDF the glTF exporter understands (base colour, metal/rough,
    normal, KHR_materials_clearcoat)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    ext = "REPEAT" if repeat else "EXTEND"

    if tex:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _image(tex)
        t.extension = ext
        t.interpolation = "Linear"
        nt.links.new(t.outputs["Color"], _inp(bsdf, "Base Color"))
    else:
        _inp(bsdf, "Base Color").default_value = (*color, 1.0)

    if orm:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _image(orm, "Non-Color")
        t.extension = ext
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], _inp(bsdf, "Roughness"))
        nt.links.new(sep.outputs["Blue"], _inp(bsdf, "Metallic"))
    else:
        _inp(bsdf, "Roughness").default_value = rough
        _inp(bsdf, "Metallic").default_value = metal

    if normal:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = _image(normal, "Non-Color")
        t.extension = ext
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = normal_strength
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], _inp(bsdf, "Normal"))

    if coat > 0:
        _inp(bsdf, "Coat Weight", "Clearcoat").default_value = coat
        _inp(bsdf, "Coat Roughness", "Clearcoat Roughness").default_value = coat_rough
    _inp(bsdf, "IOR").default_value = ior
    try:
        _inp(bsdf, "Specular IOR Level").default_value = specular
    except KeyError:
        pass
    return m


def emissive(m, color, strength):
    """Add emission to a Principled material (exported as glTF emissive + emissive_strength)."""
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    _inp(bsdf, "Emission Color", "Emission").default_value = (*color, 1.0)
    _inp(bsdf, "Emission Strength").default_value = strength
    return m


class Library:
    """All HALO materials. Names are read by the runtime (src/features/halo)."""

    def __init__(self):
        A = "atlas.png"
        self.pcb = principled("HALO_pcb", tex=A, rough=0.42, coat=1.0, coat_rough=0.09)
        self.metal = principled("HALO_metal", tex=A, rough=0.3, metal=1.0)
        self.plastic = principled("HALO_plastic", tex=A, rough=0.46)
        self.ceramic = principled("HALO_ceramic", tex=A, rough=0.62)
        self.wrap = principled("HALO_wrap", tex=A, rough=0.3, coat=0.7, coat_rough=0.14)
        self.wire = principled("HALO_wire", tex=A, rough=0.36, coat=0.35, coat_rough=0.2)
        self.tin = principled("HALO_tin", color=(0.8, 0.8, 0.79), rough=0.2, metal=1.0)
        self.gold = principled("HALO_gold", color=(0.98, 0.74, 0.37), rough=0.24, metal=1.0)
        self.rubber = principled("HALO_rubber", color=(0.021, 0.021, 0.023), rough=0.72, specular=0.35)
        self.copper = principled("HALO_copper", color=(0.95, 0.55, 0.36), rough=0.3, metal=1.0)
        self.perf = principled("HALO_perf", tex="perf_color.png", normal="perf_normal.png", orm="perf_orm.png",
                               repeat=True, coat=0.22, coat_rough=0.3, normal_strength=0.8)
        self.breadboard = principled("HALO_breadboard", tex="breadboard.png", rough=0.55)
        self.gauze = principled("HALO_gauze", tex="mesh_color.png", normal="mesh_normal.png", rough=0.4,
                                metal=1.0, repeat=True, normal_strength=1.0)
        self.lipo = principled("HALO_lipo", tex="lipo_color.png", normal="lipo_normal.png", rough=0.3,
                               metal=0.45, normal_strength=0.55)
        # USB power bank feeding the gateway: soft-touch dark grey shell, blue charge LEDs.
        self.powerbank = principled("HALO_powerbank", color=(0.034, 0.036, 0.039), rough=0.66, specular=0.38)
        self.led_blue = emissive(principled("HALO_led_blue", color=(0.01, 0.03, 0.12), rough=0.35), (0.12, 0.38, 1.0), 6.0)
