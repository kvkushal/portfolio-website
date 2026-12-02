"""Lightmap baking.

Every object with kv_role == "baked" belongs to one atlas (obj["lm"]). For each
atlas we build a second UV map ("Lightmap"), pack all islands of the atlas
together at an even texel density (weighted by how close the camera gets),
bake Cycles' diffuse lighting (direct + indirect, without albedo) on the Metal
GPU, denoise it with OIDN, and store it as an 8-bit sRGB PNG with a scale.

Runtime contract (src/features/scene/materials.ts): the texel value, decoded
from sRGB, times lightmaps.json[atlas].scale is the baked diffuse lighting B
(Cycles DiffDir + DiffInd). three.js shades lightmaps as irradiance * albedo / pi,
so lightMapIntensity = pi * scale.
"""

from __future__ import annotations

import json
import math
import os
import re
import time

import bpy
import numpy as np

from . import grime
from .context import Ctx
from .lighting import set_render_emission, setup_cycles

ATLASES = {"floor": 2048, "shell": 2048, "bench": 2048, "pit": 2048, "props": 2048}
LM_UV = "Lightmap"
MARGIN_PX = 4

# Texel density weights: >1 for things the camera sees up close.
WEIGHTS = [
    (r"^Ceiling$", 0.45),
    (r"^Roller_door$|^Door_", 0.5),
    (r"^Duct|^Ceiling_", 0.6),
    (r"^Steel_frame$", 0.75),
    (r"fixture$", 0.6),
    (r"^CCTV$", 0.6),
    (r"^Laptop|^Phone|^Stand|^Spanner|^Pliers|^Pump|^Screwdriver|^Tape|^Solder|^Organiser|^Wire_reels|^Panel_hooks", 1.6),
    (r"^Radio|^Headset|^Keyboard|^Mug|^Notepad|^Pen$", 1.5),
    (r"^Multimeter|^Probe_|^ESD_|^Bench_|^Tweezers", 1.6),
    (r"^Plant$|^Watering|^Binders|^Plant_shelf", 1.4),
    (r"^Monitor_", 1.1),
    (r"^Platform$", 0.7),
]


def log(msg: str) -> None:
    print(f"[bake {time.strftime('%H:%M:%S')}] {msg}", flush=True)


def weight(name: str) -> float:
    for pat, w in WEIGHTS:
        if re.search(pat, name):
            return w
    return 1.0


def atlas_objects(atlas: str) -> list[bpy.types.Object]:
    return [o for o in bpy.data.objects if o.type == "MESH" and o.get("kv_role") == "baked" and o.get("lm") == atlas]


def _select(objs) -> None:
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def unwrap(atlas: str, objs: list[bpy.types.Object], size: int) -> None:
    for o in objs:
        me = o.data
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        if LM_UV not in me.uv_layers:
            me.uv_layers.new(name=LM_UV)
        me.uv_layers.active = me.uv_layers[LM_UV]
        # Textures keep sampling the first map.
        for i, layer in enumerate(me.uv_layers):
            layer.active_render = i == 0
    _select(objs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    # Importance weighting: scale each object's islands before packing.
    for o in objs:
        w = weight(o.name)
        if abs(w - 1.0) < 1e-6:
            continue
        s = math.sqrt(w)
        uv = o.data.uv_layers[LM_UV].data
        arr = np.empty(len(uv) * 2, np.float32)
        uv.foreach_get("uv", arr)
        arr *= s
        uv.foreach_set("uv", arr)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(udim_source="CLOSEST_UDIM", rotate=True, scale=True, margin_method="FRACTION", margin=MARGIN_PX / size)
    bpy.ops.object.mode_set(mode="OBJECT")
    def uv_range():
        lo, hi = 1.0, 0.0
        for o in objs:
            uv = o.data.uv_layers[LM_UV].data
            arr = np.empty(len(uv) * 2, np.float32)
            uv.foreach_get("uv", arr)
            lo, hi = min(lo, float(arr.min())), max(hi, float(arr.max()))
        return lo, hi

    lo, hi = uv_range()
    if lo < 0.0 or hi > 1.0:
        # The packer sometimes lays islands out in a larger square; shrink it uniformly.
        m = MARGIN_PX / size
        k = (1.0 - 2 * m) / (hi - lo)
        for o in objs:
            uv = o.data.uv_layers[LM_UV].data
            arr = np.empty(len(uv) * 2, np.float32)
            uv.foreach_get("uv", arr)
            uv.foreach_set("uv", (arr - lo) * k + m)
        lo, hi = uv_range()
    log(f"{atlas}: {len(objs)} objects unwrapped, uv range {lo:.3f}..{hi:.3f}")


class BakeMaterialState:
    """Temporarily strip normal maps and metalness for the irradiance bake and
    add the target image node to every material of an atlas."""

    def __init__(self, objs, image):
        self.links = []
        self.metal = []
        self.nodes = []
        mats = {m for o in objs for m in o.data.materials if m}
        for m in mats:
            nt = m.node_tree
            for n in nt.nodes:
                if n.type == "BSDF_PRINCIPLED":
                    for sock_name in ("Normal", "Coat Normal"):
                        sock = n.inputs[sock_name]
                        for link in list(sock.links):
                            self.links.append((m, link.from_socket, sock))
                            nt.links.remove(link)
                    met = n.inputs["Metallic"]
                    for link in list(met.links):
                        self.links.append((m, link.from_socket, met))
                        nt.links.remove(link)
                    self.metal.append((n, met.default_value))
                    met.default_value = 0.0
            tex = nt.nodes.new("ShaderNodeTexImage")
            tex.image = image
            tex.name = "__bake_target__"
            uvn = nt.nodes.new("ShaderNodeUVMap")
            uvn.uv_map = LM_UV
            nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
            nt.nodes.active = tex
            self.nodes.append((m, tex, uvn))

    def restore(self):
        for m, tex, uvn in self.nodes:
            m.node_tree.nodes.remove(tex)
            m.node_tree.nodes.remove(uvn)
        for n, v in self.metal:
            n.inputs["Metallic"].default_value = v
        for m, from_sock, to_sock in self.links:
            m.node_tree.links.new(from_sock, to_sock)


def denoise(image: bpy.types.Image) -> np.ndarray:
    """OIDN through the compositor (HDR mode). Returns HxWx4 float32."""
    sc = bpy.context.scene
    w, h = image.size
    tree = bpy.data.node_groups.new("LM_denoise", "CompositorNodeTree")
    prev_tree = sc.compositing_node_group
    sc.compositing_node_group = tree
    n_img = tree.nodes.new("CompositorNodeImage")
    n_img.image = image
    n_dn = tree.nodes.new("CompositorNodeDenoise")
    n_dn.inputs["HDR"].default_value = True
    out = tree.nodes.new("NodeGroupOutput")
    tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    tree.links.new(n_img.outputs["Image"], n_dn.inputs["Image"])
    tree.links.new(n_dn.outputs[0], out.inputs[0])
    prev = (sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage, sc.cycles.samples, sc.camera)
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.cycles.samples = 1
    if sc.camera is None:
        cam = bpy.data.objects.new("DenoiseCam", bpy.data.cameras.new("DenoiseCam"))
        sc.collection.objects.link(cam)
        sc.camera = cam
    sc.render.use_compositing = True
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "32"
    path = os.path.join(bpy.app.tempdir or "/tmp", f"{image.name}_dn.exr")
    sc.render.filepath = path
    # Hide everything so the dummy render is instant.
    hidden = []
    for o in bpy.data.objects:
        if not o.hide_render:
            o.hide_render = True
            hidden.append(o)
    bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False
    res = bpy.data.images.load(path)
    px = np.empty(w * h * 4, np.float32)
    res.pixels.foreach_get(px)
    bpy.data.images.remove(res)
    os.remove(path)
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage, sc.cycles.samples, sc.camera = prev
    sc.compositing_node_group = prev_tree
    bpy.data.node_groups.remove(tree)
    return px.reshape(h, w, 4)


def dilate(rgb: np.ndarray, mask: np.ndarray, steps: int) -> np.ndarray:
    """Grow island colours outward into empty texels (keeps mip levels clean)."""
    out = rgb.copy()
    m = mask.copy()
    for _ in range(steps):
        acc = np.zeros_like(out)
        cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            sm = np.roll(np.roll(m, dy, 0), dx, 1)
            so = np.roll(np.roll(out, dy, 0), dx, 1)
            acc += so * sm[..., None]
            cnt += sm
        grow = (~m) & (cnt > 0)
        out[grow] = acc[grow] / cnt[grow][..., None]
        m = m | grow
        if m.all():
            break
    return out


def texels(objs, size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Rasterise lightmap UV triangles: a coverage mask plus each covered
    texel's world position and normal (web axes), for grime.factor()."""
    mask = np.zeros((size, size), bool)
    pos = np.zeros((size, size, 3), np.float32)
    nrm = np.zeros((size, size, 3), np.float32)
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        uv = me.uv_layers[LM_UV].data
        arr = np.empty(len(uv) * 2, np.float32)
        uv.foreach_get("uv", arr)
        arr = arr.reshape(-1, 2) * size
        tris = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tris)
        tris = tris.reshape(-1, 3)
        vidx = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", vidx)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3)
        mw = np.array(o.matrix_world, np.float32)
        wco = co @ mw[:3, :3].T + mw[:3, 3]
        web = np.stack([wco[:, 0], wco[:, 2], -wco[:, 1]], axis=1)
        fn = np.empty(len(me.loop_triangles) * 3, np.float32)
        me.loop_triangles.foreach_get("normal", fn)
        fn = fn.reshape(-1, 3) @ np.linalg.inv(mw[:3, :3])
        fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-9
        fweb = np.stack([fn[:, 0], fn[:, 2], -fn[:, 1]], axis=1)
        for ti, t in enumerate(tris):
            p = arr[t]
            x0, y0 = np.floor(p.min(axis=0)).astype(int)
            x1, y1 = np.ceil(p.max(axis=0)).astype(int)
            x0, y0 = max(x0, 0), max(y0, 0)
            x1, y1 = min(x1, size - 1), min(y1, size - 1)
            if x1 < x0 or y1 < y0:
                continue
            ys, xs = np.mgrid[y0 : y1 + 1, x0 : x1 + 1]
            px, py = xs + 0.5, ys + 0.5
            (ax, ay), (bx, by), (cx, cy) = p
            d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(d) < 1e-12:
                continue
            l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d
            l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d
            l3 = 1 - l1 - l2
            edge = max(np.hypot(bx - ax, by - ay), np.hypot(cx - bx, cy - by), np.hypot(ax - cx, ay - cy))
            e = -0.5 * edge / abs(d)  # grow by about half a texel
            inside = (l1 >= e) & (l2 >= e) & (l3 >= e)
            if not inside.any():
                continue
            yy, xx = ys[inside], xs[inside]
            mask[yy, xx] = True
            w = np.stack([l1[inside], l2[inside], l3[inside]], axis=1)
            v = web[vidx[t]]
            pos[yy, xx] = w @ v
            nrm[yy, xx] = fweb[ti]
    return mask, pos, nrm


def coverage(objs, size: int) -> np.ndarray:
    """Rasterise lightmap UV triangles into a boolean coverage mask."""
    return texels(objs, size)[0]


def encode(name: str, px: np.ndarray, mask: np.ndarray, out_dir: str) -> float:
    rgb = np.maximum(px[..., :3], 0.0)
    lum = rgb.max(axis=-1)
    vals = lum[mask & (lum > 1e-6)]
    # Robust white point: the hottest 1% (lamp shade interior, tube housings)
    # may clip; everything else keeps its precision.
    scale = float(np.percentile(vals, 99.0)) * 1.3 if vals.size else 1.0
    scale = max(scale, 1e-4)
    lin = np.clip(rgb / scale, 0.0, 1.0)
    lin = dilate(lin, mask, 24)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    h, w = srgb.shape[:2]
    img = bpy.data.images.new(f"lm_{name}_out", w, h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    rgba = np.concatenate([srgb, np.ones((h, w, 1), np.float32)], axis=2)
    img.pixels.foreach_set(rgba.astype(np.float32).ravel())
    path = os.path.join(out_dir, f"lm_{name}.png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return scale


def run(ctx: Ctx, out_dir: str, samples: int) -> None:
    lm_dir = os.path.join(out_dir, "lm")
    os.makedirs(lm_dir, exist_ok=True)
    setup_cycles(samples, 64, 64, denoise=False)
    set_render_emission(ctx, True)
    sc = bpy.context.scene
    sc.cycles.use_adaptive_sampling = False
    sc.render.bake.margin = MARGIN_PX
    sc.render.bake.margin_type = "EXTEND"
    sc.render.bake.use_clear = True
    sc.render.bake.target = "IMAGE_TEXTURES"
    meta = {}
    for atlas, size in ATLASES.items():
        objs = atlas_objects(atlas)
        if not objs:
            continue
        t0 = time.time()
        unwrap(atlas, objs, size)
        img = bpy.data.images.new(f"LM_{atlas}", size, size, alpha=False, float_buffer=True)
        state = BakeMaterialState(objs, img)
        _select(objs)
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=MARGIN_PX + 2, use_clear=True)
        state.restore()
        log(f"{atlas}: baked in {time.time() - t0:.1f}s")
        px = denoise(img)
        mask, pos, nrm = texels(objs, size)
        # Wear and dirt that happen once in the room (see grime.py).
        px[mask, :3] *= grime.factor(atlas, pos[mask], nrm[mask])[:, None]
        scale = encode(atlas, px, mask, lm_dir)
        meta[atlas] = {"file": f"lm_{atlas}.webp", "size": size, "scale": scale, "objects": sorted(o.name for o in objs)}
        log(f"{atlas}: scale {scale:.4f}, coverage {mask.mean() * 100:.1f}%, total {time.time() - t0:.1f}s")
        bpy.data.images.remove(img)
    with open(os.path.join(lm_dir, "lightmaps.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)
