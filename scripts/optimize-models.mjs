#!/usr/bin/env node
/**
 * Optimise the Blender exports for the web.
 *
 *   node scripts/optimize-models.mjs [--garage] [--lightmaps] [--stills] [--all]
 *
 * garage     blender/out/garage_raw.glb -> public/models/garage.glb
 *            (dedup, prune, weld, WebP textures at most 2048 px, meshopt
 *            geometry with quantisation). Fails if the result is over 8 MB.
 * lightmaps  blender/out/lm/lm_*.png -> public/textures/garage/lm_*.webp
 * stills     blender/out/stills/*.png -> public/images/scene/*.webp (< 300 KB)
 *
 * Uses the glTF Transform packages that ship with @gltf-transform/cli, plus
 * sharp and meshoptimizer from devDependencies.
 */
import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, meshopt, prune, textureCompress, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "blender", "out");
const GLB_BUDGET = 8 * 1024 * 1024;
const STILL_BUDGET = 300 * 1024;

const args = new Set(process.argv.slice(2));
const all = args.size === 0 || args.has("--all");

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function garage() {
  const src = path.join(OUT, "garage_raw.glb");
  const dst = path.join(ROOT, "public", "models", "garage.glb");
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  const doc = await io.read(src);

  // Empty ANCHOR_* nodes and the second UV set (lightmaps) must survive.
  await doc.transform(
    dedup(),
    prune({ keepLeaves: true, keepAttributes: true, keepIndices: true, keepSolidTextures: false }),
    weld(),
  );

  // Small props never fill much of the frame: 512 px is enough for them.
  // Normal maps keep more quality than colour. Everything ends up WebP.
  const small = "(wrench|pliers|screwdriver|measuring_tape|watering_can|security_camera|power_box|cardboard_box|desk_lamp|_pot_|metal_plate|plate_|deck_|corrugated|painted_metal_shutter|shutter_)";
  const isSmall = new RegExp(small);
  const notSmall = new RegExp(`^(?!.*${small}).*$`);
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: "webp", pattern: isSmall, slots: /^normalTexture$/, resize: [512, 512], quality: 88 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", pattern: isSmall, slots: /^(?!normalTexture$).*/, resize: [512, 512], quality: 82 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", pattern: notSmall, slots: /^normalTexture$/, resize: [1024, 1024], quality: 88 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", pattern: notSmall, slots: /^(?!normalTexture$).*/, resize: [1024, 1024], quality: 82 }),
  );

  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "high" }));
  await mkdir(path.dirname(dst), { recursive: true });
  await io.write(dst, doc);
  const size = (await stat(dst)).size;
  console.log(`garage.glb ${mb(size)} (budget ${mb(GLB_BUDGET)})`);
  if (size > GLB_BUDGET) {
    throw new Error("garage.glb is over its 8 MB budget");
  }
}

async function lightmaps() {
  const dir = path.join(OUT, "lm");
  const dst = path.join(ROOT, "public", "textures", "garage");
  await mkdir(dst, { recursive: true });
  let total = 0;
  for (const f of (await readdir(dir)).filter((n) => /^lm_.*\.png$/.test(n))) {
    const out = path.join(dst, f.replace(/\.png$/, ".webp"));
    await sharp(path.join(dir, f)).webp({ quality: 90, smartSubsample: true, effort: 6 }).toFile(out);
    const size = (await stat(out)).size;
    total += size;
    console.log(`${path.basename(out)} ${mb(size)}`);
  }
  console.log(`lightmaps total ${mb(total)}`);
}

async function stills() {
  const dir = path.join(OUT, "stills");
  const dst = path.join(ROOT, "public", "images", "scene");
  await mkdir(dst, { recursive: true });
  for (const f of (await readdir(dir)).filter((n) => n.endsWith(".png"))) {
    const out = path.join(dst, f.replace(/\.png$/, ".webp"));
    // Step quality down until the still fits its budget.
    for (const quality of [80, 74, 68, 62, 56]) {
      await sharp(path.join(dir, f)).webp({ quality, smartSubsample: true, effort: 6 }).toFile(out);
      if ((await stat(out)).size <= STILL_BUDGET) break;
    }
    const size = (await stat(out)).size;
    console.log(`${path.basename(out)} ${(size / 1024).toFixed(0)} KB`);
    if (size > STILL_BUDGET) throw new Error(`${f} is over its 300 KB budget`);
  }
}

if (all || args.has("--garage")) await garage();
if (all || args.has("--lightmaps")) await lightmaps();
if (all || args.has("--stills")) await stills();
