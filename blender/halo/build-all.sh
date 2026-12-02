#!/bin/sh
# Rebuild every HALO asset: photo crops, model, x-ray layer, optimised GLB.
# Run from the repo root: sh blender/halo/build-all.sh
set -e
mise exec -- node blender/halo/textures.mjs
blender -b --factory-startup -P blender/build_halo.py 2>&1 | grep -E "\[halo\]|Error|Traceback" || true
mise exec -- node blender/halo/schematic.mjs
mise exec -- node blender/halo/optimize.mjs 2>&1 | grep -v "quantize:"
