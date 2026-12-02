"""The Poly Haven assets the garage uses, with what each one is for."""

from __future__ import annotations

from .polyhaven import Asset

TEX_MAPS = ("Diffuse", "nor_gl", "Rough")
TEX_MAPS_ARM = ("Diffuse", "nor_gl", "arm")

TEXTURES = [
    Asset("concrete_floor_worn_001", "textures", "2k", TEX_MAPS, "Mottling and roughness variation under the epoxy floor coat"),
    Asset("exterior_wall_cladding_03", "textures", "1k", TEX_MAPS, "Insulated wall cladding panels"),
    Asset("corrugated_iron_02", "textures", "1k", TEX_MAPS_ARM, "Ceiling deck"),
    Asset("plywood", "textures", "2k", TEX_MAPS, "Workbench top and shelf boards"),
    Asset("metal_plate", "textures", "1k", TEX_MAPS_ARM, "Diamond-plate deck of the pit wall platform"),
    Asset("painted_metal_shutter", "textures", "1k", TEX_MAPS_ARM, "Roller shutter door"),
]

MODELS = [
    Asset("desk_lamp_arm_01", "models", "1k", (), "Task lamp over the workbench"),
    Asset("potted_plant_02", "models", "1k", (), "Potted plant on the side shelf"),
    Asset("watering_can_metal_01", "models", "1k", (), "Watering can beside the plant"),
    Asset("power_box_01", "models", "1k", (), "Distribution board on the back wall"),
    Asset("security_camera_01", "models", "1k", (), "CCTV camera in a ceiling corner"),
    Asset("combination_wrench", "models", "1k", (), "Spanners on the tool panel"),
    Asset("pliers", "models", "1k", (), "Pliers on the tool panel"),
    Asset("tongue_groove_pliers", "models", "1k", (), "Water-pump pliers on the tool panel"),
    Asset("screwdriver", "models", "1k", (), "Screwdriver on the tool panel"),
    Asset("screwdrivers_02", "models", "1k", (), "Screwdrivers on the tool panel"),
    Asset("measuring_tape_01", "models", "1k", (), "Tape measure on the bench"),
    Asset("cardboard_box_01", "models", "1k", (), "Storage boxes on the shelving"),
]

HDRIS = [
    Asset("kloppenheim_02_puresky", "hdris", "2k", (), "Night sky seen through the clerestory windows"),
]

ALL = TEXTURES + MODELS + HDRIS
