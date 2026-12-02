/**
 * Asset locations and physical constants for the garage scene. Units are
 * metres, +Y up, +Z towards the pit wall operators (see docs/HANDOFF.md 6.4).
 */

export const GARAGE_URL = "/models/garage.glb";
export const LIGHTMAP_DIR = "/textures/garage/";
export const ENV_URL = "/hdri/garage_env.exr";
export const BENCH_PROBE_URL = "/hdri/bench_probe.exr";

/** Interior box of the garage, used for box-projected reflections. */
export const ROOM_MIN: readonly [number, number, number] = [-7, 0, -5];
export const ROOM_MAX: readonly [number, number, number] = [7, 4.5, 5];
/** Where garage_env.exr was captured (the centre of the room box). */
export const ENV_PROBE: readonly [number, number, number] = [0, 2.25, 0];

/** Lightmap atlases baked by blender/lib/bake.py. */
export const ATLASES = ["floor", "shell", "bench", "pit", "props"] as const;
export type Atlas = (typeof ATLASES)[number];

/** Lightmap scales as written by the bake; the GLB scene extras override these. */
export const DEFAULT_LIGHTMAP_SCALE: Record<Atlas, number> = {
  floor: 3.361,
  shell: 2.85,
  bench: 12.141,
  pit: 2.945,
  props: 2.929,
};

/**
 * Exposure that matches the Cycles stills (AgX, +0.4 EV, with the "Medium
 * High Contrast" look approximated in PostFX). Shots may add their own offset
 * in EV (shots.json "exposure"), the way a camera operator exposes each setup.
 */
export const EXPOSURE = 1.3195;

/**
 * LED battens in night mode (blender/lib/lighting.py TUBE_LEVEL), in
 * TUBE_ORDER: A1, A2, A3, B1, B2, B3, then the pit wall light bar. Four
 * battens are off; two are dimmed.
 */
export const TUBE_LEVELS: readonly number[] = [0, 0.1, 0, 0, 0.12, 0, 0.22];
/** LED batten colour (6500 K, linear) and the radiance of a diffuser at full output. */
export const TUBE_RGB: readonly [number, number, number] = [1.0, 0.992, 0.956];
export const TUBE_RADIANCE = 650;
/** An unlit diffuser only shows the room's light on its opal plastic. */
export const TUBE_OFF_RADIANCE = 0.035;
/** Pit wall light bar (4000 K) at full output. */
export const PIT_BAR_RGB: readonly [number, number, number] = [1.0, 0.616, 0.382];
export const PIT_BAR_RADIANCE = 84;
/** Warm task lamp bulb (3100 K). */
export const LAMP_RGB: readonly [number, number, number] = [1.0, 0.459, 0.177];
export const LAMP_RADIANCE = 340;

/**
 * Light a screen gives off while DOM content covers it (scene-linear HDR,
 * linear RGB). Every entry has a luminance of about 2.72, only just over the
 * bloom threshold (2.6), so the panel throws a faint halo and no rim; the
 * hue follows what the screen shows (the HALO command center is light).
 */
export const SCREEN_GLOW: Readonly<Record<string, readonly [number, number, number]>> = {
  SCREEN_TIMING: [2.45, 2.74, 3.35],
  SCREEN_HALO: [2.66, 2.72, 2.89],
  SCREEN_MAP: [2.53, 2.72, 3.29],
  SCREEN_STRATEGY: [2.47, 2.73, 3.37],
  SCREEN_MESSAGE: [2.47, 2.73, 3.37],
  SCREEN_LAPTOP: [2.42, 2.75, 3.28],
  SCREEN_TV_1: [2.53, 2.72, 3.31],
  SCREEN_TV_2: [2.53, 2.72, 3.31],
  SCREEN_TV_3: [2.53, 2.72, 3.31],
  SCREEN_TV_4: [2.53, 2.72, 3.31],
  SCREEN_PHONE: [2.53, 2.72, 3.29],
};

/**
 * How much a screen's glass dims its DOM content (0..1). Content is drawn
 * at full brightness over a dark, tone-mapped room; the HALO command center
 * keeps its light theme, so its panel is turned down a little more, as a
 * monitor's brightness would be at night.
 */
export const SCREEN_DIM: Readonly<Record<string, number>> = { SCREEN_HALO: 0.2 };
export const SCREEN_DIM_DEFAULT = 0.08;

/** Lighting level of the dark, standby garage before boot finishes. */
export const STANDBY_LEVEL = 0.012;
