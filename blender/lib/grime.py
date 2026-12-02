"""Wear and dirt baked into the lightmaps.

The garage's surface textures tile (the floor every 2.4 m, the cladding every
2 m), so anything that should happen once in the room (a tyre mark, an oil
stain, a water streak under a window, dust along the skirting) cannot live in
them. Instead each lightmap texel's world position and normal are rasterised
from the lightmap UVs, a procedural dirt factor is computed in world space,
and the baked irradiance is multiplied by it before encoding. At runtime the
lightmap multiplies the albedo, so the result reads as darker, duller
material, and the reflection occlusion that is derived from the lightmap
makes dirty areas reflect less. No extra texture bytes.

All coordinates are web axes (metres, +Y up, +Z towards the pit wall).
"""

from __future__ import annotations

import numpy as np

from . import context as C


def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 144665) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF).astype(np.float32) / 65535.0


def value_noise(p: np.ndarray, scale: float, seed: int) -> np.ndarray:
    """Smooth 3D value noise in 0..1 for points p (N x 3)."""
    q = p / scale
    i = np.floor(q).astype(np.int64)
    f = q - i
    u = f * f * (3 - 2 * f)
    out = np.zeros(len(p), np.float32)
    for dx in (0, 1):
        wx = u[:, 0] if dx else 1 - u[:, 0]
        for dy in (0, 1):
            wy = u[:, 1] if dy else 1 - u[:, 1]
            for dz in (0, 1):
                wz = u[:, 2] if dz else 1 - u[:, 2]
                out += wx * wy * wz * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def fbm(p: np.ndarray, scale: float, seed: int, octaves: int = 4, gain: float = 0.5) -> np.ndarray:
    total = np.zeros(len(p), np.float32)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        total += amp * value_noise(p, scale / (2**o), seed + o * 31)
        norm += amp
        amp *= gain
    return total / norm


def _smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _arc_distance(x, z, cx, cz, r):
    return np.abs(np.hypot(x - cx, z - cz) - r)


def floor_dirt(p: np.ndarray) -> np.ndarray:
    """Epoxy floor: mottling, a worn walkway, tyre marks, oil stains, dust at the walls."""
    x, z = p[:, 0], p[:, 2]
    f = np.ones(len(p), np.float32)
    broad = fbm(p, 1.6, 3, 3)
    f *= 0.9 + 0.14 * broad
    # Worn walkway from the pit wall to the bench: lighter, scuffed.
    walk = np.exp(-((x - 0.15) / 0.75) ** 2) * _smooth(-4.2, -3.2, z) * (1 - _smooth(2.0, 2.4, z))
    scuff = fbm(p, 0.09, 11, 3)
    f *= 1.0 + walk * (0.05 + 0.06 * scuff)
    # Tyre marks: two pairs of rubber arcs where a car is pushed in and turned.
    marks = np.zeros(len(p), np.float32)
    for cx, cz, r, z0, z1 in ((-4.6, 1.6, 4.1, -2.6, 4.9), (-4.6, 1.6, 5.7, -2.2, 4.9), (5.2, -1.0, 3.9, -3.8, 1.2), (5.2, -1.0, 5.4, -3.6, 1.0)):
        d = _arc_distance(x, z, cx, cz, r)
        band = np.exp(-((d / 0.085) ** 2)) * _smooth(z0, z0 + 0.8, z) * (1 - _smooth(z1 - 0.8, z1, z))
        marks = np.maximum(marks, band)
    tread = 0.55 + 0.45 * fbm(p, 0.05, 17, 2)
    breakup = _smooth(0.35, 0.7, fbm(p, 0.6, 19, 3))
    f *= 1.0 - 0.32 * marks * tread * breakup
    # Oil and coolant stains.
    for sx, sz, rad, depth in ((1.4, -1.9, 0.6, 0.26), (-2.3, -0.6, 0.38, 0.2), (2.9, 0.9, 0.3, 0.18), (-1.9, -4.2, 0.45, 0.18), (5.9, 2.6, 0.5, 0.22)):
        seed = int(sx * 10 + sz * 7) & 1023
        edge = fbm(p, 0.22, seed, 4)
        d = np.hypot(x - sx, z - sz) / rad + (edge - 0.5) * 1.1
        core = 1 - _smooth(0.2, 1.15, d)
        # Splash rings and drips: the stain is darker at its rim, lighter in the middle.
        rim = np.exp(-(((d - 0.8) / 0.16) ** 2)) * 0.35
        f *= 1.0 - depth * (core * (0.75 + 0.25 * fbm(p, 0.05, seed + 5, 2)) + rim)
    # Dust and grime collecting along the walls.
    wall = np.minimum.reduce([x - C.X_MIN, C.X_MAX - x, z - C.Z_BACK, C.Z_FRONT - z])
    f *= 1.0 - 0.22 * (1 - _smooth(0.05, 0.55, wall)) * (0.6 + 0.4 * fbm(p, 0.3, 23, 2))
    # Under the bench and the shelving: darker.
    under = (1 - _smooth(-4.2, -3.9, z)) * (1 - _smooth(3.6, 3.9, np.abs(x - 0.6)))
    f *= 1.0 - 0.12 * under
    return f


def shell_dirt(p: np.ndarray, n: np.ndarray) -> np.ndarray:
    """Walls, ceiling and structure: mottling, dirt above the skirting, water
    streaks under the windows, soot above the battens, darker corners."""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    f = np.ones(len(p), np.float32)
    f *= 0.88 + 0.16 * fbm(p, 0.9, 41, 4)
    vertical = np.abs(n[:, 1]) < 0.5
    # Dirt band above the skirting, ragged.
    rag = fbm(p, 0.18, 43, 3)
    f *= np.where(vertical, 1.0 - 0.25 * (1 - _smooth(0.05, 0.45 + 0.25 * rag, y)), 1.0)
    # Water streaks under the clerestory windows on the right wall.
    right = (x > C.X_MAX - 0.05) & vertical
    streak = fbm(np.stack([z * 9.0, y * 0.35, x], axis=1), 1.0, 47, 3)
    under_win = np.zeros(len(p), np.float32)
    for cz, w in ((-3.3, 2.3), (0.3, 2.3)):
        inside = _smooth(cz - w / 2 - 0.05, cz - w / 2 + 0.2, z) * (1 - _smooth(cz + w / 2 - 0.2, cz + w / 2 + 0.05, z))
        under_win = np.maximum(under_win, inside * (1 - _smooth(0.6, 2.75, y)) * _smooth(0.0, 2.7, y))
    f *= np.where(right, 1.0 - 0.3 * under_win * _smooth(0.45, 0.75, streak), 1.0)
    # Corners and the top of the walls collect dust.
    corner = 1 - _smooth(0.0, 0.6, np.sort(np.stack([x - C.X_MIN, C.X_MAX - x, z - C.Z_BACK, C.Z_FRONT - z], axis=1), axis=1)[:, 1])
    f *= 1.0 - 0.18 * corner
    f *= np.where(vertical, 1.0 - 0.16 * _smooth(3.4, 4.5, y), 1.0)
    # Ceiling deck: soot above the battens, darker away from the middle.
    ceiling = (y > C.HEIGHT - 0.4) & ~vertical
    soot = np.zeros(len(p), np.float32)
    for bx in (-4.2, 0.0, 4.2):
        for bz in (-3.5, 0.35):
            soot = np.maximum(soot, np.exp(-(((x - bx) / 1.1) ** 2) - ((z - bz) / 0.45) ** 2))
    f *= np.where(ceiling, (1.0 - 0.2 * soot) * (0.85 + 0.15 * fbm(p, 0.7, 53, 3)), 1.0)
    return f


def props_dirt(p: np.ndarray) -> np.ndarray:
    """Props, bench and pit wall: a light mottle so painted metal and plastics
    are not perfectly even."""
    return 0.93 + 0.1 * fbm(p, 0.35, 61, 3)


def factor(atlas: str, p: np.ndarray, n: np.ndarray) -> np.ndarray:
    if atlas == "floor":
        return floor_dirt(p)
    if atlas == "shell":
        return shell_dirt(p, n)
    return props_dirt(p)
