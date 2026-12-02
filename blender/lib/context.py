"""Shared build context: layout constants, collections and the material library."""

from __future__ import annotations

from dataclasses import dataclass, field

import bpy

from .materials import Library
from .util import collection

# Interior of the garage in web axes (metres).
X_MIN, X_MAX = -7.0, 7.0
Z_BACK, Z_FRONT = -5.0, 5.0
HEIGHT = 4.5

# Workbench against the back wall.
BENCH_X = (-1.25, 1.25)
BENCH_Z = (-4.96, -4.21)
BENCH_TOP = 0.92  # top surface of the ESD mat
ANCHOR_HALO = (0.0, BENCH_TOP, -4.585)

# Pit wall at the front.
PLATFORM_H = 0.12
DESK_TOP = PLATFORM_H + 0.735
DESK_Z = (2.4, 3.2)


@dataclass
class Ctx:
    lib: Library
    ph: dict[str, dict[str, str]]  # Poly Haven asset id -> files
    cols: dict[str, bpy.types.Collection] = field(default_factory=dict)
    screens: dict[str, dict] = field(default_factory=dict)  # name -> {w, h}
    tube_lights: list[str] = field(default_factory=list)

    def col(self, name: str) -> bpy.types.Collection:
        if name not in self.cols:
            root = collection("Garage")
            self.cols[name] = collection(name, root)
        return self.cols[name]

    def model(self, asset_id: str) -> str:
        return self.ph[asset_id]["gltf"]
