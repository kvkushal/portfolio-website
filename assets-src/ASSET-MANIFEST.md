# Asset manifest

Every third-party asset used to build the garage scene. Poly Haven assets are CC0 1.0
(public domain, https://polyhaven.com/license); credit is not required but authors are
listed. Sources are downloaded by `blender/build_garage.py` into `assets-src/polyhaven/`
(git-ignored) and re-fetched from the URLs below when missing.

| Asset | Kind | Resolution | Used for | Authors | Source | Licence |
|---|---|---|---|---|---|---|
| Kloppenheim 02 (Pure Sky) (`kloppenheim_02_puresky`) | hdri | 2k | Night sky seen through the clerestory windows | Greg Zaal, Jarod Guest | https://polyhaven.com/a/kloppenheim_02_puresky (files: https://api.polyhaven.com/files/kloppenheim_02_puresky) | CC0 1.0 |
| Cardboard Box 01 (`cardboard_box_01`) | model | 1k | Storage boxes on the shelving | Rahul Chaudhary | https://polyhaven.com/a/cardboard_box_01 (files: https://api.polyhaven.com/files/cardboard_box_01) | CC0 1.0 |
| Combination Wrench (`combination_wrench`) | model | 1k | Spanners on the tool panel | BKS | https://polyhaven.com/a/combination_wrench (files: https://api.polyhaven.com/files/combination_wrench) | CC0 1.0 |
| Desk Lamp Arm 01 (`desk_lamp_arm_01`) | model | 1k | Task lamp over the workbench | Kuutti Siitonen, Yann Kervran | https://polyhaven.com/a/desk_lamp_arm_01 (files: https://api.polyhaven.com/files/desk_lamp_arm_01) | CC0 1.0 |
| Measuring Tape 01 (`measuring_tape_01`) | model | 1k | Tape measure on the bench | Kuutti Siitonen | https://polyhaven.com/a/measuring_tape_01 (files: https://api.polyhaven.com/files/measuring_tape_01) | CC0 1.0 |
| Pliers (`pliers`) | model | 1k | Pliers on the tool panel | PierreB3D | https://polyhaven.com/a/pliers (files: https://api.polyhaven.com/files/pliers) | CC0 1.0 |
| Potted Plant 02 (`potted_plant_02`) | model | 1k | Potted plant on the side shelf | Rico Cilliers | https://polyhaven.com/a/potted_plant_02 (files: https://api.polyhaven.com/files/potted_plant_02) | CC0 1.0 |
| Power Box 01 (`power_box_01`) | model | 1k | Distribution board on the back wall | Rico Cilliers, Yann Kervran | https://polyhaven.com/a/power_box_01 (files: https://api.polyhaven.com/files/power_box_01) | CC0 1.0 |
| Screwdriver (`screwdriver`) | model | 1k | Screwdriver on the tool panel | PierreB3D | https://polyhaven.com/a/screwdriver (files: https://api.polyhaven.com/files/screwdriver) | CC0 1.0 |
| Screwdrivers 02 (`screwdrivers_02`) | model | 1k | Screwdrivers on the tool panel | BKS | https://polyhaven.com/a/screwdrivers_02 (files: https://api.polyhaven.com/files/screwdrivers_02) | CC0 1.0 |
| Security Camera 01 (`security_camera_01`) | model | 1k | CCTV camera in a ceiling corner | Alexander Otterbeck, Yann Kervran | https://polyhaven.com/a/security_camera_01 (files: https://api.polyhaven.com/files/security_camera_01) | CC0 1.0 |
| Tongue & Groove Pliers (`tongue_groove_pliers`) | model | 1k | Water-pump pliers on the tool panel | BKS | https://polyhaven.com/a/tongue_groove_pliers (files: https://api.polyhaven.com/files/tongue_groove_pliers) | CC0 1.0 |
| Watering Can Metal 01 (`watering_can_metal_01`) | model | 1k | Watering can beside the plant | Charles Nderitu | https://polyhaven.com/a/watering_can_metal_01 (files: https://api.polyhaven.com/files/watering_can_metal_01) | CC0 1.0 |
| Concrete Floor Worn 001 (`concrete_floor_worn_001`) | texture | 2k | Mottling and roughness variation under the epoxy floor coat | Dimitrios Savva, Rico Cilliers | https://polyhaven.com/a/concrete_floor_worn_001 (files: https://api.polyhaven.com/files/concrete_floor_worn_001) | CC0 1.0 |
| Corrugated Iron 02 (`corrugated_iron_02`) | texture | 1k | Ceiling deck | Jenelle van Heerden, Sergej Majboroda | https://polyhaven.com/a/corrugated_iron_02 (files: https://api.polyhaven.com/files/corrugated_iron_02) | CC0 1.0 |
| Exterior Wall Cladding 03 (`exterior_wall_cladding_03`) | texture | 1k | Insulated wall cladding panels | Charlotte Baglioni | https://polyhaven.com/a/exterior_wall_cladding_03 (files: https://api.polyhaven.com/files/exterior_wall_cladding_03) | CC0 1.0 |
| Metal Plate (`metal_plate`) | texture | 1k | Diamond-plate deck of the pit wall platform | Rob Tuytel | https://polyhaven.com/a/metal_plate (files: https://api.polyhaven.com/files/metal_plate) | CC0 1.0 |
| Painted Metal Shutter (`painted_metal_shutter`) | texture | 1k | Roller shutter door | Charlotte Baglioni, Dario Barresi, Rico Cilliers | https://polyhaven.com/a/painted_metal_shutter (files: https://api.polyhaven.com/files/painted_metal_shutter) | CC0 1.0 |
| Plywood (`plywood`) | texture | 2k | Workbench top and shelf boards | Rob Tuytel | https://polyhaven.com/a/plywood (files: https://api.polyhaven.com/files/plywood) | CC0 1.0 |

## Made for this project

| Asset | Used for | Made with | Licence |
|---|---|---|---|
| Procedural textures (ESD mat, ply edge, tool panel holes, laminate, felt, galvanised steel) | Garage materials | numpy in blender/lib/materials.py | Project code |
| Wear and dirt (tyre marks, oil stains, water streaks, dust) | Multiplied into the lightmaps in public/textures/garage/ | numpy in blender/lib/grime.py | Project code |
| Console and multimeter lettering | Silkscreen and LCD text on the radio console, multimeter digits | Blender text objects in the built-in font (Bfont Regular), converted to mesh | Font bundled with Blender 5.3 |
| Screen pictures (blender/screens/*.png) | What the screens show in the lite-tier stills | Captured from this site's own screen components at their design size | Project asset |
| Garage geometry, lightmaps, reflection probes, stills | public/models/garage.glb, public/textures/garage/, public/hdri/, public/images/scene/ | blender/build_garage.py (Blender 5.3, Cycles) | Project asset |
