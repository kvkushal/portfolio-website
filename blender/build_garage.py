"""Build, bake and export the night garage.

Run headless with Blender 5.3:

    blender -b --factory-startup -P blender/build_garage.py -- --stage all

Stages (comma separated, run in this order when combined):
  model    fetch Poly Haven sources, build geometry, materials and lights,
           save blender/out/garage.blend
  bake     lightmap UVs, Cycles bake per atlas (Metal GPU), OIDN denoise,
           write blender/out/lm/*.png and lightmaps.json
  export   write blender/out/garage_raw.glb (scripts/optimize-models.mjs
           turns it into public/models/garage.glb)
  env      render the reflection probes to public/hdri/*.hdr
  stills   render the lite-tier stills to blender/out/stills/*.png
  preview  quick renders of the shots in --shots to --out (default /tmp)
  all      model,bake,export,env,stills

Other flags: --samples N (stills/preview), --bake-samples N, --shots a,b,c,
--out DIR, --res WxH (preview size).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.dont_write_bytecode = True  # keep __pycache__ out of blender/lib
sys.path.insert(0, HERE)

from lib import assets, materials  # noqa: E402
from lib.context import Ctx  # noqa: E402
from lib.polyhaven import PolyHaven  # noqa: E402

OUT = os.path.join(HERE, "out")
BLEND = os.path.join(OUT, "garage.blend")
SHOTS_JSON = os.path.join(ROOT, "src", "features", "scene", "rail", "shots.json")


def log(msg: str) -> None:
    print(f"[garage {time.strftime('%H:%M:%S')}] {msg}", flush=True)


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--stage", default="all")
    p.add_argument("--samples", type=int, default=256)
    p.add_argument("--bake-samples", type=int, default=768)
    p.add_argument("--shots", default="hero")
    p.add_argument("--out", default="/tmp/kv-agents/scene/prev")
    p.add_argument("--res", default="960x540")
    p.add_argument("--stills", default="", help="comma-separated still names to render (default all)")
    return p.parse_args(argv)


def fetch_assets() -> dict[str, dict[str, str]]:
    ph = PolyHaven(os.path.join(ROOT, "assets-src", "polyhaven"))
    files: dict[str, dict[str, str]] = {}
    for a in assets.ALL:
        ph.fetch(a)
        files[a.asset_id] = dict(a.files)
    ph.write_manifest(
        os.path.join(ROOT, "assets-src", "ASSET-MANIFEST.md"),
        [
            ("Procedural textures (ESD mat, ply edge, tool panel holes, laminate, felt, galvanised steel)", "Garage materials", "numpy in blender/lib/materials.py", "Project code"),
            ("Wear and dirt (tyre marks, oil stains, water streaks, dust)", "Multiplied into the lightmaps in public/textures/garage/", "numpy in blender/lib/grime.py", "Project code"),
            ("Console and multimeter lettering", "Silkscreen and LCD text on the radio console, multimeter digits", "Blender text objects in the built-in font (Bfont Regular), converted to mesh", "Font bundled with Blender 5.3"),
            ("Screen pictures (blender/screens/*.png)", "What the screens show in the lite-tier stills", "Captured from this site's own screen components at their design size", "Project asset"),
            ("Garage geometry, lightmaps, reflection probes, stills", "public/models/garage.glb, public/textures/garage/, public/hdri/, public/images/scene/", "blender/build_garage.py (Blender 5.3, Cycles)", "Project asset"),
        ],
    )
    return files


def make_ctx(files: dict[str, dict[str, str]]) -> Ctx:
    materials.configure(OUT)
    return Ctx(lib=materials.Library(files), ph=files)


def stage_model(files) -> Ctx:
    from lib import bench, lighting, pitwall, shell, sides

    bpy.ops.wm.read_factory_settings(use_empty=True)
    ctx = make_ctx(files)
    log("shell")
    shell.build(ctx)
    from lib import detail

    detail.wall_joints(ctx)
    detail.wall_clock(ctx)
    log("bench")
    bench.build_bench(ctx)
    bench.build_back_wall(ctx)
    log("pit wall")
    pitwall.build(ctx)
    log("sides")
    sides.build_tv_wall(ctx)
    sides.build_right_wall(ctx)
    sides.build_ceiling_fixtures(ctx)
    log("lights")
    lighting.build(ctx, files["kloppenheim_02_puresky"]["hdr"])
    bpy.context.scene["kv_screens"] = json.dumps(ctx.screens)
    bpy.context.scene["kv_tubes"] = json.dumps(ctx.tube_lights)
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    from lib.util import tri_count

    log(f"model saved, {tri_count(bpy.data.objects)} triangles, {len(bpy.data.objects)} objects")
    return ctx


def load_ctx(files) -> Ctx:
    bpy.ops.wm.open_mainfile(filepath=BLEND)
    ctx = make_ctx(files)
    for c in bpy.data.collections:
        ctx.cols[c.name] = c
    ctx.screens = json.loads(bpy.context.scene.get("kv_screens", "{}"))
    ctx.tube_lights = json.loads(bpy.context.scene.get("kv_tubes", "[]"))
    return ctx


def shots() -> dict:
    with open(SHOTS_JSON, "r", encoding="utf-8") as fh:
        return json.load(fh)


def stage_preview(ctx: Ctx, args) -> None:
    from lib import lighting

    w, h = (int(x) for x in args.res.split("x"))
    lighting.setup_cycles(args.samples, w, h)
    lighting.set_render_emission(ctx, True)
    os.makedirs(args.out, exist_ok=True)
    data = shots()
    for name in args.shots.split(","):
        if name not in data:
            raise SystemExit(f"unknown shot {name}")
        lighting.camera(data[name])
        bpy.context.scene.render.filepath = os.path.join(args.out, f"{name}.png")
        bpy.context.scene.render.image_settings.file_format = "PNG"
        t = time.time()
        bpy.ops.render.render(write_still=True)
        log(f"preview {name} {time.time() - t:.1f}s")


def main() -> None:
    args = parse_args()
    stages = args.stage.split(",")
    if "all" in stages:
        stages = ["model", "bake", "export", "env", "stills"]
    files = fetch_assets()
    ctx = None
    if "model" in stages:
        ctx = stage_model(files)
    if ctx is None:
        ctx = load_ctx(files)
    if "bake" in stages:
        from lib import bake

        bake.run(ctx, OUT, args.bake_samples)
        bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    if "export" in stages:
        from lib import export

        export.run(ctx, OUT)
        # Export joins meshes and drops lights; later stages need the full scene.
        ctx = load_ctx(files)
    if "env" in stages:
        from lib import render

        render.env_probes(ctx, ROOT)
    if "stills" in stages:
        from lib import render

        only = [s for s in args.stills.split(",") if s] if args.stills else None
        render.stills(ctx, shots(), OUT, args.samples, only)
    if "preview" in stages:
        stage_preview(ctx, args)
    log("done")


if __name__ == "__main__":
    main()
