#!/usr/bin/env node
/**
 * HALO texture build, step 4: optimise blender/out/halo/halo_raw.glb into
 * public/models/halo.glb (meshopt geometry, WebP textures, 2048 px max).
 * Node names, hierarchy and extras are kept: the runtime looks parts up by name
 * and reads explode offsets from extras, so nothing is flattened or joined.
 *
 *   node blender/halo/optimize.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { REPO } from "./photo.mjs";

const input = path.join(REPO, "blender/out/halo/halo_raw.glb");
const output = path.join(REPO, "public/models/halo.glb");

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });

/**
 * Blender's bmesh operators return faces whose loops start at a vertex that
 * changes from run to run, so two builds of the same source export the same
 * triangles in a different order and rotation. Rotating each triangle to
 * start at its lowest index and sorting the list makes rebuilds
 * byte-identical; meshopt reorders for the vertex cache afterwards.
 */
function canonicalTriangles() {
  return (document) => {
    const seen = new Set();
    for (const mesh of document.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const indices = prim.getIndices();
        if (!indices || seen.has(indices) || prim.getMode() !== 4) continue;
        seen.add(indices);
        const a = indices.getArray();
        const tris = [];
        for (let t = 0; t < a.length; t += 3) {
          const [i0, i1, i2] = [a[t], a[t + 1], a[t + 2]];
          tris.push(i0 <= i1 && i0 <= i2 ? [i0, i1, i2] : i1 <= i2 ? [i1, i2, i0] : [i2, i0, i1]);
        }
        tris.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
        const out = new a.constructor(a.length);
        tris.forEach((tri, k) => out.set(tri, k * 3));
        indices.setArray(out);
      }
    }
  };
}

const doc = await io.read(input);
await doc.transform(
  dedup(),
  // before weld: weld numbers the merged vertices in the order the triangles visit them
  canonicalTriangles(),
  // index buffers that only differed in order are now equal
  dedup(),
  weld(),
  textureCompress({ encoder: sharp, targetFormat: "webp", slots: /^(?!normalTexture).*$/, resize: [2048, 2048], quality: 92, effort: 90 }),
  textureCompress({ encoder: sharp, targetFormat: "webp", slots: /^normalTexture$/, resize: [1024, 1024], quality: 94, effort: 90 }),
  prune({ keepLeaves: true, keepAttributes: true, keepExtras: true }),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await fs.mkdir(path.dirname(output), { recursive: true });
await io.write(output, doc);

const root = doc.getRoot();
const size = (await fs.stat(output)).size;
let texBytes = 0;
for (const t of root.listTextures()) texBytes += t.getImage()?.byteLength ?? 0;
console.log(
  `halo.glb ${(size / 1024 / 1024).toFixed(2)} MB (textures ${(texBytes / 1024 / 1024).toFixed(2)} MB, ` +
    `${root.listNodes().length} nodes, ${root.listMeshes().length} meshes, ${root.listMaterials().length} materials)`,
);
for (const t of root.listTextures()) {
  console.log(`  ${t.getName() || t.getURI()} ${t.getMimeType()} ${t.getSize()?.join("x")} ${((t.getImage()?.byteLength ?? 0) / 1024).toFixed(0)} KB`);
}
