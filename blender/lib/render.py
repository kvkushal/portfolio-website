"""Cycles renders: reflection probes for the runtime and stills for the lite tier."""

from __future__ import annotations

import math
import os
import time

import bpy
from mathutils import Euler, Matrix

from .context import ANCHOR_HALO, Ctx
from .lighting import camera, set_render_emission, setup_cycles
from .util import to_b

# Probe for box-projected reflections: centre of the garage box.
ENV_PROBE = (0.0, 2.25, 0.0)
# Probe for the unbaked HALO hardware on the bench.
BENCH_PROBE = (ANCHOR_HALO[0], ANCHOR_HALO[1] + 0.3, ANCHOR_HALO[2] + 0.25)

# Lite-tier stills: output name -> shot (a name in shots.json or an inline
# shot), with f-stop.
PITWALL_STILL = {"position": [-1.05, 1.42, 4.05], "target": [-1.75, 0.98, 2.62], "fov": 46, "focus": 1.5, "exposure": 0.75}
# The bench still stands alone on the lite tier, so the boards sit in the middle of the frame.
BENCH_STILL = {"position": [0.02, 1.5, -3.78], "target": [-0.07, 0.9, -4.6], "fov": 36, "focus": 1.0, "exposure": -0.35}
STILLS = {
    "hero": ("hero", 5.6),
    "bench": (BENCH_STILL, 3.2),
    "pitwall": (PITWALL_STILL, 4.0),
    "wide": ("experience", 8.0),
}
# What each screen shows in the browser, captured flat at its design size
# (blender/screens/*.png); the stills show it instead of a blank panel.
SCREEN_IMAGES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "screens")
SCREEN_EMISSION = 0.9
# The HALO boards are their own model (blender/build_halo.py); the stills
# place its raw export on the bench so the bench still shows the hardware.
HALO_RAW = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "out", "halo", "halo_raw.glb")


def log(msg: str) -> None:
    print(f"[render {time.strftime('%H:%M:%S')}] {msg}", flush=True)


def _pano_camera(pos) -> bpy.types.Object:
    cd = bpy.data.cameras.new("Probe")
    cd.type = "PANO"
    cd.panorama_type = "EQUIRECTANGULAR"
    cd.clip_start = 0.02
    cd.clip_end = 60.0
    cam = bpy.data.objects.new("Probe", cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = to_b(pos)
    # Matches three.js equirect mapping: u = 0.5 looks along +X, u = 0.75 along +Z.
    cam.rotation_euler = Euler((math.radians(90), 0.0, math.radians(-90)))
    return cam


def _no_metadata() -> None:
    """Write no stamp metadata (Blender stores the .blend's absolute path as
    "File" by default, which must not ship in public/)."""
    r = bpy.context.scene.render
    r.use_stamp = False
    for attr in dir(r):
        if attr.startswith("use_stamp_"):
            try:
                setattr(r, attr, False)
            except (AttributeError, TypeError):
                pass


def _render_exr(path: str, w: int, h: int, samples: int) -> None:
    sc = bpy.context.scene
    setup_cycles(samples, w, h, denoise=True)
    _no_metadata()
    sc.render.image_settings.file_format = "OPEN_EXR"
    sc.render.image_settings.color_depth = "16"
    sc.render.image_settings.exr_codec = "DWAA"
    sc.render.use_compositing = False
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def env_probes(ctx: Ctx, root: str) -> None:
    out = os.path.join(root, "public", "hdri")
    os.makedirs(out, exist_ok=True)
    # Screens show live content at runtime, so the probes see them glowing at
    # about their content's average light (floor and desk reflections).
    set_render_emission(ctx, True, screen_level=0.16)
    for name, pos, (w, h), samples in (
        ("garage_env.exr", ENV_PROBE, (1024, 512), 512),
        ("bench_probe.exr", BENCH_PROBE, (512, 256), 512),
    ):
        cam = _pano_camera(pos)
        bpy.context.scene.camera = cam
        t = time.time()
        _render_exr(os.path.join(out, name), w, h, samples)
        log(f"{name} {time.time() - t:.1f}s, {os.path.getsize(os.path.join(out, name)) / 1e3:.0f} KB")
        bpy.data.objects.remove(cam, do_unlink=True)


def _screen_pictures(ctx: Ctx) -> list[tuple[bpy.types.Object, bpy.types.Material]]:
    """Swap each screen's material for its captured picture (emission). Returns what to restore."""
    swapped = []
    for o in ctx.col("screens").objects:
        path = os.path.join(SCREEN_IMAGES, f"{o.name}.png")
        if not os.path.exists(path) or not o.data.materials:
            continue
        m = bpy.data.materials.new(f"{o.name}_picture")
        m.use_nodes = True
        nt = m.node_tree
        bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(path, check_existing=True)
        tex.interpolation = "Cubic"
        uvn = nt.nodes.new("ShaderNodeUVMap")
        uvn.uv_map = "UVMap"
        nt.links.new(uvn.outputs["UV"], tex.inputs["Vector"])
        bsdf.inputs["Base Color"].default_value = (0.004, 0.005, 0.006, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.16
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = SCREEN_EMISSION
        swapped.append((o, o.data.materials[0]))
        o.data.materials[0] = m
    return swapped


def _place_halo() -> None:
    """Import the HALO boards (rig-local, origin on the mat) at ANCHOR_HALO."""
    if not os.path.exists(HALO_RAW):
        log("halo_raw.glb missing; stills without the HALO boards")
        return
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=HALO_RAW)
    new = [o for o in bpy.data.objects if o not in before]
    anchor = Matrix.Translation(to_b(ANCHOR_HALO))
    for o in new:
        if o.parent is None:
            o.matrix_world = anchor @ o.matrix_world
        if o.type in {"LIGHT", "CAMERA"}:
            o.hide_render = True
    log(f"placed {len(new)} HALO objects for the stills")


def stills(ctx: Ctx, shots: dict, out_dir: str, samples: int, only: list[str] | None = None) -> None:
    out = os.path.join(out_dir, "stills")
    os.makedirs(out, exist_ok=True)
    set_render_emission(ctx, True)
    swapped = _screen_pictures(ctx)
    _place_halo()
    setup_cycles(max(samples, 256), 1920, 1080, denoise=True)
    _no_metadata()
    sc = bpy.context.scene
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_depth = "8"
    for name, (shot, fstop) in STILLS.items():
        if only and name not in only:
            continue
        s = dict(shots[shot] if isinstance(shot, str) else shot)
        s["aperture"] = fstop
        camera(s, "Still")
        sc.render.filepath = os.path.join(out, f"{name}.png")
        t = time.time()
        bpy.ops.render.render(write_still=True)
        log(f"still {name} {time.time() - t:.1f}s")
    for o, m in swapped:
        o.data.materials[0] = m
