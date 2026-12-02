"""Lights for baking and stills, plus camera and Cycles setup.

The garage at night. The overhead LED battens run in night mode: four are
off and two are dimmed, so most of the light comes from practicals. The warm
task lamp (3100 K) is the key on the bench; the pit wall monitors, the
laptop, the phone and the TV wall throw cool light on the desk, the floor and
whatever sits near them; a dimmed light bar under the gantry rims the desk;
moonlight from the night sky comes in through the clerestory windows; standby
LEDs glow. Exitance of every emissive surface matches its light, so what the
camera sees in the stills, the lightmaps and the browser agree.
"""

from __future__ import annotations

import math

import bpy
from mathutils import Matrix, Vector

from . import context as C
from .context import Ctx
from .materials import kelvin_rgb, principled_of
from .sides import TUBE_LEN, TUBE_Y, TUBES
from .util import to_b

TUBE_POWER = 150.0  # one batten at full output
TUBE_K = 6500  # LED battens; the task lamp stays warm at 3100 K
# Night mode, 0..1 per batten (TUBE_ORDER in src/features/scene/config.ts).
TUBE_LEVEL = {
    "TUBE_A1": 0.0,
    "TUBE_A2": 0.1,
    "TUBE_A3": 0.0,
    "TUBE_B1": 0.0,
    "TUBE_B2": 0.12,
    "TUBE_B3": 0.0,
    "TUBE_PIT": 0.22,
}
PIT_BAR_POWER = 38.0
PIT_BAR_K = 4000
LAMP_POWER = 55.0
LAMP_K = 3100
# Screen glow (radiance in W/m^2/sr, colour temperature) for the content each
# screen shows: mostly dark UI; the HALO command center keeps its light theme;
# the TV wall shows test feeds.
SCREEN_GLOW = {
    "SCREEN_TIMING": (2.6, 7200),
    "SCREEN_HALO": (7.0, 6800),
    "SCREEN_MAP": (3.0, 7200),
    "SCREEN_STRATEGY": (2.4, 7800),
    "SCREEN_MESSAGE": (2.4, 7800),
    "SCREEN_LAPTOP": (2.0, 6800),
    "SCREEN_PHONE": (2.6, 7000),
    "SCREEN_TV_1": (5.0, 8200),
    "SCREEN_TV_2": (5.0, 8200),
    "SCREEN_TV_3": (3.2, 8200),
    "SCREEN_TV_4": (3.2, 8200),
}
DEFAULT_GLOW = (2.0, 7200)
# Small practicals: a warm grow light over the plant, a cool strip under the desk edge.
GROW_POWER, GROW_K = 7.0, 3500
DESK_STRIP_POWER, DESK_STRIP_K = 2.0, 5600
# Bias light behind each pit wall monitor (W per monitor), aimed back at the room.
BIAS_POWER, BIAS_K = 1.6, 6500
PIT_SCREENS = ("SCREEN_TIMING", "SCREEN_HALO", "SCREEN_MAP", "SCREEN_MESSAGE", "SCREEN_STRATEGY")
# Moonlight through the clerestory windows (a sun lamp: irradiance in W/m^2).
MOON_STRENGTH = 1.2
MOON_K = 8200
MOON_DIR = (-0.72, -0.62, -0.31)  # web axes: from the upper right, falling towards the bench side
SKY_STRENGTH = 0.22
EXPOSURE = 0.4


def _area(name, size_x, size_y, power, kelvin, col, matrix, glossy=False):
    lt = bpy.data.lights.new(name, "AREA")
    lt.shape = "RECTANGLE"
    lt.size = size_x
    lt.size_y = size_y
    lt.energy = power
    lt.use_temperature = True
    lt.temperature = kelvin
    ob = bpy.data.objects.new(name, lt)
    col.objects.link(ob)
    ob.matrix_world = matrix
    ob.visible_glossy = glossy
    return ob


def tube_level(name: str) -> float:
    return TUBE_LEVEL.get(name, 0.0)


def screen_glow(name: str) -> tuple[float, float]:
    return SCREEN_GLOW.get(name, DEFAULT_GLOW)


def build(ctx: Ctx, world_hdr: str) -> None:
    col = ctx.col("lights")
    for name, x, z in TUBES:
        level = tube_level(name)
        if level <= 0:
            continue
        _area(f"L_{name}", TUBE_LEN - 0.04, 0.05, TUBE_POWER * level, TUBE_K, col, Matrix.Translation(to_b((x, TUBE_Y - 0.02, z))))
    # Pit wall light bar, aimed down at the desk front.
    m = Matrix.Translation(to_b((0.0, 2.235, 2.535))) @ Matrix.Rotation(math.radians(-25), 4, "X")
    _area("L_TUBE_PIT", 4.8, 0.03, PIT_BAR_POWER * tube_level("TUBE_PIT"), PIT_BAR_K, col, m)

    # Task lamp: spot at the lamp's bulb, aimed at the bench, with a soft edge.
    lamp = bpy.data.objects.get("Task_lamp")
    if lamp is not None:
        bulb = _bulb_centre(lamp)
        if bulb is not None:
            sp = bpy.data.lights.new("L_task_lamp", "SPOT")
            sp.energy = LAMP_POWER
            sp.spot_size = math.radians(72)
            sp.spot_blend = 0.75
            sp.shadow_soft_size = 0.025
            sp.use_temperature = True
            sp.temperature = LAMP_K
            ob = bpy.data.objects.new("L_task_lamp", sp)
            col.objects.link(ob)
            target = to_b((-0.05, 0.92, -4.56))
            direction = (target - bulb).normalized()
            # Sit just outside the shade opening so the shade does not block it.
            origin = bulb + direction * 0.07
            ob.matrix_world = Matrix.Translation(origin) @ direction.to_track_quat("-Z", "Y").to_matrix().to_4x4()
            ob.visible_glossy = False

    # Screen glow: one area light per display, just in front of it.
    for o in ctx.col("screens").objects:
        info = ctx.screens.get(o.name)
        if not info:
            continue
        radiance, kelvin = screen_glow(o.name)
        area = info["w"] * info["h"]
        power = radiance * area * math.pi
        m = o.matrix_world @ Matrix.Translation(Vector((0, -0.004, 0))) @ Matrix.Rotation(math.radians(-90), 4, "X")
        _area(f"L_{o.name}", info["w"], info["h"], power, kelvin, col, m)

    # Grow light over the plant, and the strip under the pit wall desk (both aimed down).
    down = Matrix.Identity(4)
    _area("L_grow", 0.026, 0.86, GROW_POWER, GROW_K, col, Matrix.Translation(to_b((C.X_MAX - 0.14, 1.98 - 0.02, 0.1))) @ down)
    _area("L_desk_strip", 4.76, 0.014, DESK_STRIP_POWER, DESK_STRIP_K, col, Matrix.Translation(to_b((0.0, C.DESK_TOP - 0.045, C.DESK_Z[1] - 0.03))) @ down)

    # Bias lights on the monitor backs, emitting away from the operators (web -z of each monitor).
    for o in ctx.col("screens").objects:
        if o.name not in PIT_SCREENS or o.name not in ctx.screens:
            continue
        info = ctx.screens[o.name]
        m = o.matrix_world @ Matrix.Translation(to_b((0.0, -0.01, -0.062))) @ Matrix.Rotation(math.radians(90), 4, "X")
        _area(f"L_bias_{o.name}", info["w"] * 0.6, info["h"] * 0.58, BIAS_POWER, BIAS_K, col, m)

    # Moonlight: a cool sun that only gets in through the clerestory windows.
    moon = bpy.data.lights.new("L_moon", "SUN")
    moon.energy = MOON_STRENGTH
    moon.angle = math.radians(1.2)
    moon.use_temperature = True
    moon.temperature = MOON_K
    ob = bpy.data.objects.new("L_moon", moon)
    col.objects.link(ob)
    d = to_b(MOON_DIR).normalized()
    ob.matrix_world = d.to_track_quat("-Z", "Y").to_matrix().to_4x4()
    ob.visible_glossy = False

    # World: night sky, seen only through the windows.
    world = bpy.data.worlds.new("Night")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(world_hdr, check_existing=True)
    bg.inputs["Strength"].default_value = SKY_STRENGTH
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def _bulb_centre(lamp: bpy.types.Object) -> Vector | None:
    me = lamp.data
    idx = None
    for i, m in enumerate(me.materials):
        if m and m.name.endswith("_light"):
            idx = i
    if idx is None:
        return None
    pts = [lamp.matrix_world @ me.vertices[v].co for p in me.polygons if p.material_index == idx for v in p.vertices]
    if not pts:
        return None
    c = Vector((0, 0, 0))
    for p in pts:
        c += p
    return c / len(pts)


def _own_material(o: bpy.types.Object) -> bpy.types.Material | None:
    """Give an emitter its own copy of its material (battens differ in level)."""
    if not o.data.materials:
        return None
    m = o.data.materials[0]
    if m is None:
        return None
    if m.get("kv_owner") != o.name:
        m = m.copy()
        m["kv_owner"] = o.name
        o.data.materials[0] = m
    return m


def set_render_emission(ctx: Ctx, on: bool, screen_level: float = 0.012) -> None:
    """Emissive surfaces for Cycles: lit battens glow and stay out of diffuse
    lighting (the area lights do that), off battens are plain diffusers;
    screens show a dim picture glow (screen_level x their radiance; the
    reflection probes use a brighter level, since the browser shows content
    on them); the lamp bulb and LEDs glow."""
    tube_rgb = kelvin_rgb(TUBE_K)
    bar_rgb = kelvin_rgb(PIT_BAR_K)
    # Exitance of each emitter matches its area light (power / area).
    batten = TUBE_POWER / ((TUBE_LEN - 0.04) * 0.05)
    bar = PIT_BAR_POWER / (4.8 * 0.03)
    for o in ctx.col("tubes").objects:
        level = tube_level(o.name)
        o.visible_diffuse = level <= 0
        o.visible_shadow = level <= 0
        is_bar = o.name == "TUBE_PIT"
        m = _own_material(o)
        b = principled_of(m)
        if b:
            b.inputs["Emission Color"].default_value = (*(bar_rgb if is_bar else tube_rgb), 1.0)
            strength = (bar if is_bar else batten) * level
            b.inputs["Emission Strength"].default_value = strength if on else (1.0 if level > 0 else 0.0)
    for o in ctx.col("screens").objects:
        o.visible_diffuse = False
        radiance, kelvin = screen_glow(o.name)
        rgb = kelvin_rgb(kelvin)
        for m in o.data.materials:
            b = principled_of(m)
            if b:
                b.inputs["Emission Color"].default_value = (*rgb, 1.0)
                # A dark picture: the camera sees a glow, not a white panel.
                b.inputs["Emission Strength"].default_value = screen_level * radiance if on else 0.0
    lamp = bpy.data.objects.get("Task_lamp")
    if lamp is not None:
        for m in lamp.data.materials:
            if m and m.name.endswith("_light"):
                b = principled_of(m)
                if b:
                    b.inputs["Emission Color"].default_value = (*kelvin_rgb(LAMP_K), 1.0)
                    b.inputs["Emission Strength"].default_value = 1100.0 if on else 1.0
    # Window glass lets the moon and the sky in (shadow rays pass through it).
    for o in ctx.col("glass").objects:
        o.visible_shadow = not on
    glass = bpy.data.materials.get("Window glass")
    if glass is not None:
        b = principled_of(glass)
        if b:
            b.inputs["Transmission Weight"].default_value = 1.0 if on else 0.0
            b.inputs["Roughness"].default_value = 0.02


def setup_cycles(samples: int, width: int, height: int, denoise: bool = True) -> None:
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.refresh_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    sc.cycles.device = "GPU"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.01
    sc.cycles.use_denoising = denoise
    sc.cycles.max_bounces = 8
    sc.cycles.diffuse_bounces = 4
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 4
    sc.cycles.transparent_max_bounces = 8
    sc.cycles.sample_clamp_indirect = 6.0
    sc.cycles.blur_glossy = 0.6
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.render.resolution_x = width
    sc.render.resolution_y = height
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = EXPOSURE
    sc.render.film_transparent = False


def camera(shot: dict, name: str = "Cam", aspect: float | None = None) -> bpy.types.Object:
    cam = bpy.data.objects.get(name)
    if cam is None:
        cd = bpy.data.cameras.new(name)
        cam = bpy.data.objects.new(name, cd)
        bpy.context.scene.collection.objects.link(cam)
    cd = cam.data
    cd.sensor_fit = "VERTICAL"
    cd.angle_y = math.radians(shot["fov"])
    cd.clip_start = 0.05
    cd.clip_end = 60.0
    pos = to_b(shot["position"])
    tgt = to_b(shot["target"])
    cam.matrix_world = Matrix.Translation(pos) @ (tgt - pos).normalized().to_track_quat("-Z", "Y").to_matrix().to_4x4()
    focus = shot.get("focus")
    cd.dof.use_dof = focus is not None and shot.get("aperture", 0) > 0
    if cd.dof.use_dof:
        cd.dof.focus_distance = focus
        cd.dof.aperture_fstop = shot.get("aperture", 4.0)
    # Per-shot exposure offset (EV), as a camera operator would set it.
    bpy.context.scene.view_settings.exposure = EXPOSURE + float(shot.get("exposure", 0.0))
    bpy.context.scene.camera = cam
    return cam
