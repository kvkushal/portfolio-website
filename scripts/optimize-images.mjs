#!/usr/bin/env node
/**
 * Build the project images in public/images/projects/<slug>/ from the sources
 * in assets-src/ (which are not served).
 *
 *   node scripts/optimize-images.mjs             screenshots and photos
 *   node scripts/optimize-images.mjs --posters   also grab demo-video poster frames
 *                                                (needs ffmpeg and network access)
 *
 * Every output is WebP, at most 2400 px wide (never enlarged), quality 82, with
 * all metadata removed: EXIF (including any GPS position), XMP and ICC. Pixels
 * are converted to sRGB before the profile is dropped, so colours stay the same.
 *
 * The width and height printed for each file are the values to use in
 * src/content/projects/<slug>.ts; projects.test.ts checks that they match.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp";

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = "public/images/projects";
const MAX_WIDTH = 2400;
const QUALITY = 82;
const POSTER_MAX = 1600;
const POSTER_QUALITY = 80;
const NIGHT = "#0a0b0d";

/**
 * Sources to convert. `crop` is applied in source pixels before resizing.
 * @type {{ src: string; out: string; crop?: { left: number; top: number; width: number; height: number } }[]}
 */
const IMAGES = [
  // HALO: Kushal's photos of the real boards, and simulator runs of the
  // command center (every responder is badged SIM).
  { src: "assets-src/halo/photos/full_setup.jpg", out: "halo/hardware-setup.webp" },
  { src: "assets-src/halo/photos/arm_strap.jpg", out: "halo/arm-strap.webp" },
  { src: "assets-src/halo/photos/chest_strap.jpg", out: "halo/chest-strap.webp" },
  { src: "assets-src/halo/screens/halo-live.png", out: "halo/command-center-live.webp" },
  { src: "assets-src/halo/screens/halo-analytics-1.png", out: "halo/analytics-summary.webp" },
  { src: "assets-src/halo/screens/halo-analytics-2.png", out: "halo/analytics-trends.webp" },

  // DetectAI: each source holds two phone screens side by side on white.
  // The panels are split apart so the white gutter does not show on the
  // dark site. Only the result panel of image-detection.png is used: the
  // input panel shows a racing helmet with team livery and sponsor logos.
  {
    src: "assets-src/legacy/detectai/text-detection.png",
    out: "detectai/text-input.webp",
    crop: { left: 20, top: 20, width: 1080, height: 2241 },
  },
  {
    src: "assets-src/legacy/detectai/text-detection.png",
    out: "detectai/text-result.webp",
    crop: { left: 1120, top: 20, width: 1080, height: 2241 },
  },
  {
    src: "assets-src/legacy/detectai/image-detection.png",
    out: "detectai/image-result.webp",
    crop: { left: 1120, top: 20, width: 1080, height: 2241 },
  },

  { src: "assets-src/legacy/scamshield/langflow-architecture.png", out: "scamshield/langflow-pipeline.webp" },

  { src: "assets-src/legacy/aadhaar-nexus/screenshot-1.png", out: "aadhaar-nexus/district-ranking.webp" },
  { src: "assets-src/legacy/aadhaar-nexus/screenshot-2.png", out: "aadhaar-nexus/district-scores.webp" },
  { src: "assets-src/legacy/aadhaar-nexus/screenshot-3.png", out: "aadhaar-nexus/risk-matrix.webp" },
  { src: "assets-src/legacy/aadhaar-nexus/screenshot-4.png", out: "aadhaar-nexus/state-summary.webp" },

  { src: "assets-src/legacy/hls-monitor/stream-analysis-1.png", out: "hls-monitor/stream-detail.webp" },
  { src: "assets-src/legacy/hls-monitor/stream-analysis-2.png", out: "hls-monitor/stream-diagnostics.webp" },

  { src: "assets-src/legacy/plantastic/plant-library.png", out: "plantasticcare/plant-library.webp" },
  { src: "assets-src/legacy/plantastic/forum.png", out: "plantasticcare/forum.webp" },

  // F1: only the race header and the weather panel. The predicted order
  // below them lists real team and driver names, which the site never shows.
  { src: "assets-src/legacy/f1/race-selection.png", out: "f1-race-predictor/race-picker.webp" },
  {
    src: "assets-src/legacy/f1/prediction-results.png",
    out: "f1-race-predictor/race-weather.webp",
    crop: { left: 341, top: 0, width: 1228, height: 640 },
  },
];

/**
 * Sources that stay out of public/, with the reason. Listed so a later run
 * does not add them back by accident.
 */
const EXCLUDED = {
  "assets-src/halo/screens/report-dashboard.png":
    "real responder data: non-simulated IDs, map positions and alert history",
  "assets-src/halo/reference/*": "figures from the capstone report, not for the site",
  "assets-src/legacy/plantastic/care.png": "the page is mostly illustrations that look third-party",
  "assets-src/legacy/*/system-diagram.png": "old generic diagrams; the site draws its own from the content data",
  "assets-src/legacy/*.png": "old thumbnails (one shows a district total that conflicts with the sources)",
};

/**
 * Poster frames for the demo videos, read straight from the CDN. ffmpeg seeks
 * with HTTP range requests, so only a few MB are fetched per video. The times
 * avoid frames with personal email addresses or third-party footage.
 * @type {{ url: string; at: number; out: string }[]}
 */
const POSTERS = [
  {
    url: "https://res.cloudinary.com/dywnxdmgf/video/upload/v1767200263/demo_qctole.mp4",
    at: 53,
    out: "detectai/demo-poster.webp",
  },
  {
    url: "https://res.cloudinary.com/dywnxdmgf/video/upload/v1767200326/demo_sso1we.mp4",
    at: 37,
    out: "scamshield/demo-poster.webp",
  },
  {
    url: "https://res.cloudinary.com/dywnxdmgf/video/upload/demo_qy1rc4.mp4",
    at: 42,
    out: "aadhaar-nexus/demo-poster.webp",
  },
  {
    url: "https://res.cloudinary.com/dywnxdmgf/video/upload/demo_k96uee.mp4",
    at: 24,
    out: "hls-monitor/demo-poster.webp",
  },
  {
    url: "https://res.cloudinary.com/dywnxdmgf/video/upload/v1767200997/demo_wol0l0.mp4",
    at: 43,
    out: "plantasticcare/demo-poster.webp",
  },
];

/** @param {string} out */
async function prepare(out) {
  const file = path.join(root, OUT_DIR, out);
  await mkdir(path.dirname(file), { recursive: true });
  return file;
}

/** @param {(typeof IMAGES)[number]} job */
async function convertImage(job) {
  const input = path.join(root, job.src);
  const output = await prepare(job.out);

  // Screenshots are PNGs with an alpha channel that is fully opaque. Dropping
  // it keeps the WebP smaller; anything really transparent sits on the site
  // background instead.
  const { isOpaque } = await sharp(input).stats();

  let pipeline = sharp(input, { failOn: "error" }).autoOrient();
  if (job.crop) pipeline = pipeline.extract(job.crop);
  pipeline = isOpaque ? pipeline.removeAlpha() : pipeline.flatten({ background: NIGHT });

  return pipeline
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .webp({ quality: QUALITY, effort: 6, smartSubsample: true })
    .toFile(output);
}

/** @param {(typeof POSTERS)[number]} job */
async function grabPoster(job) {
  const output = await prepare(job.out);
  const dir = await mkdtemp(path.join(tmpdir(), "kv-poster-"));
  const frame = path.join(dir, "frame.png");
  try {
    await execFileAsync("ffmpeg", ["-v", "error", "-y", "-ss", String(job.at), "-i", job.url, "-frames:v", "1", frame], {
      timeout: 120_000,
    });
    return await sharp(frame)
      .resize({ width: POSTER_MAX, height: POSTER_MAX, fit: "inside", withoutEnlargement: true })
      .webp({ quality: POSTER_QUALITY, effort: 6, smartSubsample: true })
      .toFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * @param {string} out
 * @param {{ width: number; height: number; size: number }} info
 */
function report(out, info) {
  const kb = (info.size / 1024).toFixed(0).padStart(5);
  console.log(`${`${OUT_DIR}/${out}`.padEnd(62)} ${`${info.width}x${info.height}`.padStart(10)} ${kb} KB`);
}

async function main() {
  const withPosters = process.argv.includes("--posters");

  for (const job of IMAGES) {
    report(job.out, await convertImage(job));
  }

  if (withPosters) {
    for (const job of POSTERS) {
      report(job.out, await grabPoster(job));
    }
  } else {
    for (const job of POSTERS) {
      const exists = await stat(path.join(root, OUT_DIR, job.out)).then(
        () => true,
        () => false,
      );
      if (!exists) console.warn(`missing ${OUT_DIR}/${job.out}: run with --posters to create it`);
    }
  }

  console.log(`\nSkipped on purpose: ${Object.keys(EXCLUDED).length} source groups (see EXCLUDED in this script).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
