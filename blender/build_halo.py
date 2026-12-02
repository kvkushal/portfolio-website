"""Build Kushal's HALO hardware (arm strap, chest strap, LoRa gateway) and export
public/models/halo.glb.

Pipeline (run from the repo root):

  node blender/halo/textures.mjs                       # photo crops -> blender/out/halo/tex
  blender -b --factory-startup -P blender/build_halo.py   # model + export raw GLB + layout
  node blender/halo/schematic.mjs                      # x-ray layer -> public/textures/halo
  node blender/halo/optimize.mjs                       # meshopt + WebP -> public/models/halo.glb

Options after `--`: --out <glb>  --blend (also save a .blend for inspection)

Units are metres, Y up after export. Each component is its own node with
custom properties (glTF extras): halo_part, explode, xray. See
blender/halo/nodes.py for the measured layout.
"""

import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
sys.path.insert(0, HERE)

import bpy  # noqa: E402

from halo import mats, nodes  # noqa: E402

OUT_DIR = os.path.join(REPO, "blender", "out", "halo")


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = os.path.join(OUT_DIR, "halo_raw.glb")
    blend = "--blend" in argv
    if "--out" in argv:
        out = os.path.abspath(argv[argv.index("--out") + 1])
    return out, blend


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    return scene


def main():
    out, save_blend = args()
    os.makedirs(OUT_DIR, exist_ok=True)
    scene = reset()
    mats.init(os.path.join(OUT_DIR, "tex"))
    lib = mats.Library()
    col = bpy.data.collections.new("HALO")
    scene.collection.children.link(col)

    root = bpy.data.objects.new("HALO", None)
    col.objects.link(root)
    root["halo_root"] = True

    built = [nodes.build_gateway(lib, col), nodes.build_chest(lib, col), nodes.build_arm(lib, col)]
    nodes.place_nodes(root, built)

    tris = 0
    for ob in col.objects:
        if ob.type == "MESH":
            ob.data.calc_loop_triangles()
            tris += len(ob.data.loop_triangles)
    print(f"[halo] objects={len(col.objects)} triangles={tris}")

    layout = {n.key: n.layout for n in built}
    with open(os.path.join(OUT_DIR, "layout.json"), "w") as f:
        json.dump(layout, f, indent=1)

    if save_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, "halo.blend"), compress=True)

    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        use_selection=False,
        export_extras=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
    )
    print(f"[halo] wrote {out}")


main()
