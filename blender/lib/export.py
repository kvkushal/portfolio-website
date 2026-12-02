"""glTF export of the garage.

Static geometry is joined per lightmap atlas (one primitive per material), so
the browser draws about as many calls as there are materials. Everything the
runtime needs by name stays a separate node: SCREEN_* planes, TUBE_* diffusers,
ANCHOR_* empties, standby LEDs (joined per colour) and window glass.
"""

from __future__ import annotations

import json
import os

import bpy

from .context import Ctx
from .lighting import set_render_emission
from .util import join


def log(msg: str) -> None:
    print(f"[export] {msg}", flush=True)


def run(ctx: Ctx, out_dir: str) -> str:
    set_render_emission(ctx, False)
    lm_meta_path = os.path.join(out_dir, "lm", "lightmaps.json")
    lm_meta = {}
    if os.path.exists(lm_meta_path):
        with open(lm_meta_path, "r", encoding="utf-8") as fh:
            lm_meta = json.load(fh)

    # Remove render-only objects.
    for o in list(bpy.data.objects):
        if o.type in {"LIGHT", "CAMERA"}:
            bpy.data.objects.remove(o, do_unlink=True)

    # Join baked meshes per atlas.
    atlases = sorted({o.get("lm") for o in bpy.data.objects if o.get("kv_role") == "baked" and o.get("lm")})
    for atlas in atlases:
        objs = [o for o in bpy.data.objects if o.type == "MESH" and o.get("kv_role") == "baked" and o.get("lm") == atlas]
        if not objs:
            continue
        ob = join(objs, f"Garage_{atlas}")
        ob["kv_role"] = "baked"
        ob["lm"] = atlas
        for i, layer in enumerate(ob.data.uv_layers):
            layer.active_render = i == 0
        log(f"{ob.name}: {len(ob.data.materials)} materials, {sum(len(p.vertices) - 2 for p in ob.data.polygons)} tris")

    # Standby LEDs: one node per material.
    leds = [o for o in bpy.data.objects if o.type == "MESH" and o.get("kv_role") == "led"]
    by_mat: dict[str, list] = {}
    for o in leds:
        by_mat.setdefault(o.data.materials[0].name, []).append(o)
    for mat, objs in by_mat.items():
        ob = join(objs, "LED_" + mat.replace("LED ", "").replace(" ", "_").lower())
        ob["kv_role"] = "led"

    glass = [o for o in bpy.data.objects if o.type == "MESH" and o.get("kv_role") == "glass"]
    if glass:
        ob = join(glass, "Window_glass")
        ob["kv_role"] = "glass"

    for o in bpy.data.objects:
        if o.get("kv_role") == "screen":
            info = ctx.screens[o.name]
            o["screen"] = json.dumps({"width": round(info["w"], 5), "height": round(info["h"], 5)})

    sc = bpy.context.scene
    sc["lightmaps"] = json.dumps({k: {"file": v["file"], "scale": v["scale"], "size": v["size"]} for k, v in lm_meta.items()})
    sc["screens"] = json.dumps({k: {"width": round(v["w"], 5), "height": round(v["h"], 5)} for k, v in ctx.screens.items()})
    for key in ("kv_screens", "kv_tubes"):
        if key in sc:
            del sc[key]

    path = os.path.join(out_dir, "garage_raw.glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_yup=True,
        export_extras=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_lights=False,
        export_cameras=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        use_selection=False,
    )
    log(f"wrote {path} ({os.path.getsize(path) / 1e6:.1f} MB)")
    return path
