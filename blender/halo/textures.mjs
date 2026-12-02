#!/usr/bin/env node
/**
 * HALO texture build, step 1 of 3 (see blender/build_halo.py).
 *
 *   node blender/halo/textures.mjs
 *
 * Rectifies the reference photos in assets-src/halo/photos onto millimetre
 * grids, cuts every module top out of them, draws the parts the photos do not
 * show (the MPU6050 face, the MAX30102 board, the breadboard strips), builds
 * tiling perf board and sensor mesh maps, and packs it all into
 * blender/out/tex/. atlas.json records where each crop landed so the Blender
 * script can UV-map geometry onto the same photo pixels it was measured from.
 */
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { REPO, rectify, toSharp } from "./photo.mjs";

const OUT = path.join(REPO, "blender/out/halo/tex");
const PPM = 14; // atlas resolution, pixels per millimetre
const ATLAS = 2048;
const PAD = 6;

/**
 * Photo crops in board millimetres (x right, y down from the board's top-left
 * corner, as photographed). `pcb` is the module outline; `margin` adds photo
 * pixels around it so features that overhang the outline (connectors, screws)
 * still find texture.
 */
const CROPS = [
  { id: "esp32", plane: "arm", pcb: [-6.6, 1.0, 44.25, 28.67], margin: 1.2 },
  { id: "bme280", plane: "arm", pcb: [2.05, 36.1, 16.7, 47.0], margin: 0.8 },
  { id: "mt3608", plane: "arm", pcb: [7.73, 54.8, 44.45, 72.4], margin: 1.2 },
  { id: "tp4056c", plane: "arm", pcb: [49.9, 44.5, 68.1, 71.8], margin: 1.6 },
  { id: "lipo", plane: "arm", pcb: [69.6, 0.9, 98.0, 50.0], margin: 0.6 },
  { id: "tp4056", plane: "chest", pcb: [4.2, 14.7, 32.4, 31.4], margin: 1.4 },
  { id: "mq_a", plane: "chest", pcb: [27.6, 48.6, 59.7, 69.3], margin: 0.8 },
  { id: "mq_b", plane: "chest", pcb: [25.6, 74.1, 58.7, 95.4], margin: 0.8 },
  { id: "ra02", plane: "chest", pcb: [105.75, 39.0, 126.0, 67.25], margin: 0.8 },
  { id: "gps", plane: "chest", pcb: [105.6, 69.4, 141.5, 95.4], margin: 0.8 },
];

// GPS patch antenna: a rotated square on the chest board.
const PATCH = { center: [140.4, 33.35], side: 24.6, rot: -9.9 };

// 18650 cell on the chest board (65 mm long, label redrawn from the photo).
const CELL = { length: 65 };
const CELL_R = 9.3; // modelled radius, mm

const SWATCHES = {
  pcb_black: "#141516",
  pcb_blue: "#1d3f86",
  pcb_blue_edge: "#2a4c86",
  pcb_navy: "#132a5c",
  pcb_purple: "#4a1f6e",
  fr4_edge: "#cdc8a0",
  white_plastic: "#e9e7e1",
  black_plastic: "#121212",
  steel: "#c9cacc",
  tin: "#d9d9d6",
  gold: "#e0b45a",
  brass: "#c99b4a",
  ceramic_tan: "#b9764a",
  ceramic_white: "#efece3",
  kapton: "#e2a81c",
  blue_wrap: "#2c6fe0",
  pouch: "#cfd1d3",
  tape_black: "#1a1a1a",
  ferrite: "#2a2a2a",
  trimmer_blue: "#3f6fd6",
  bakelite: "#2b2420",
  foam_white: "#f1f0ea",
  wire_red: "#c8141a",
  wire_black: "#151515",
  wire_green: "#1d8a3c",
  wire_blue: "#2349c0",
  wire_purple: "#5a3aa6",
  wire_gray: "#8d9094",
  wire_white: "#e8e8e4",
  wire_yellow: "#e9c51e",
  wire_orange: "#ee7a1c",
  wire_brown: "#6b3b20",
  usb_white: "#ecebe6",
};

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

function rgbBuffer(width, height, fill = [0, 0, 0]) {
  const b = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    b[i * 3] = fill[0];
    b[i * 3 + 1] = fill[1];
    b[i * 3 + 2] = fill[2];
  }
  return { data: b, width, height };
}

function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

async function svgRaw(svg, width, height) {
  const { data, info } = await sharp(Buffer.from(svg)).resize(width, height).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

// ---------------------------------------------------------------- photo crops

async function cropModule(c) {
  const [x0, y0, x1, y1] = c.pcb;
  const m = c.margin;
  const raw = await rectify(c.plane, [x0 - m, y0 - m, x1 + m, y1 + m], PPM);
  return { ...raw, id: c.id, mm: [x0 - m, y0 - m, x1 + m, y1 + m], pcb: c.pcb };
}

async function cropPatch() {
  const { center, side, rot } = PATCH;
  const a = (rot * Math.PI) / 180;
  const half = side / 2 + 0.4;
  // Output is the patch's own square; rotate back into board mm.
  const raw = await rectify("chest", [-half, -half, half, half], PPM, (u, v) => [
    center[0] + u * Math.cos(a) - v * Math.sin(a),
    center[1] + u * Math.sin(a) + v * Math.cos(a),
  ]);
  return { ...raw, id: "patch", mm: [-half, -half, half, half], pcb: [-side / 2, -side / 2, side / 2, side / 2] };
}

/**
 * 18650 wrap, unrolled: u runs along the cell (65 mm), v around it (arc length,
 * 0 = top, + toward the front). The photographed label has wires lying across
 * it, so it is redrawn from the photo: same words, positions and sizes.
 */
function cellSvg() {
  const L = CELL.length;
  const circ = 2 * Math.PI * CELL_R;
  const v = (mm) => mm + circ / 2; // v = 0 at the top of the cell sits at the strip centre
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L} ${circ}" width="${Math.round(L * PPM)}" height="${Math.round(circ * PPM)}">`;
  s += `<defs><filter id="ink"><feTurbulence type="fractalNoise" baseFrequency="3.2" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.25 1.62"/><feComposite in="SourceGraphic" operator="in"/></filter>`;
  s += `<linearGradient id="wrap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a68d6"/><stop offset="0.5" stop-color="#2f74e6"/><stop offset="1" stop-color="#2a68d6"/></linearGradient></defs>`;
  s += `<rect width="${L}" height="${circ}" fill="url(#wrap)"/>`;
  // paper: from 26 degrees behind the top to 150 degrees round the front
  const p0 = v((-26 * Math.PI / 180) * CELL_R);
  const p1 = v((150 * Math.PI / 180) * CELL_R);
  s += `<rect x="10.1" y="${p0}" width="46.1" height="${p1 - p0}" fill="#f1f0ea"/>`;
  s += `<rect x="10.1" y="${p0}" width="46.1" height="0.25" fill="#d9d8d0"/>`;
  s += `<g filter="url(#ink)">`;
  s += `<text x="12.6" y="${v(-0.2)}" font-family="American Typewriter, Courier New, serif" font-weight="bold" font-size="3.3" letter-spacing="0.25" fill="#161616">TSCOPE</text>`;
  s += `<text x="11.6" y="${v(3.7)}" font-family="${SANS}" font-size="2.75" fill="#1b1b1b">3.7V 2000mAH</text>`;
  s += `<text x="35.6" y="${v(2.2)}" font-family="${SANS}" font-weight="bold" font-size="1.95" fill="#1b1b1b" textLength="18.2" lengthAdjust="spacingAndGlyphs">Lithium Ion Battery</text>`;
  s += `<text x="43.3" y="${v(7.9)}" font-family="${SANS}" font-size="1.35" fill="#1b1b1b">04/26</text>`;
  s += `<text x="10.6" y="${v(10.6)}" font-family="${SANS}" font-size="1.05" fill="#2a2a2a" textLength="26" lengthAdjust="spacingAndGlyphs">RECHARGEABLE LI-ON BATTERY</text>`;
  s += `<text x="10.6" y="${v(12.3)}" font-family="${SANS}" font-size="1.05" fill="#2a2a2a" textLength="25.4" lengthAdjust="spacingAndGlyphs">USE ONLY SPECIFIC CHARGER</text>`;
  s += `</g>`;
  // barcode
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let x = 40.4;
  while (x < 50.4) {
    const w = 0.12 + rnd() * 0.32;
    if (rnd() > 0.38) s += `<rect x="${x}" y="${v(3.6)}" width="${w}" height="2.6" fill="#1a1a1a"/>`;
    x += w + 0.08 + rnd() * 0.14;
  }
  s += `</svg>`;
  return { svg: s, w: L, h: circ };
}

/** Columns of near-black pixels (a cable lying across a crop) are filled from above and below. */
function inpaintDark(raw, crop, rectMm, maxLum = 62) {
  const [mx0, my0] = crop.mm;
  const toPx = (x, y) => [Math.round((x - mx0) * PPM), Math.round((y - my0) * PPM)];
  const [i0, j0] = toPx(rectMm[0], rectMm[1]);
  const [i1, j1] = toPx(rectMm[2], rectMm[3]);
  const { data, width, height } = raw;
  const lum = (i, j) => {
    const k = (j * width + i) * 3;
    return Math.max(data[k], data[k + 1], data[k + 2]);
  };
  for (let i = Math.max(0, i0); i < Math.min(width, i1); i++) {
    let j = Math.max(0, j0);
    while (j < Math.min(height, j1)) {
      if (lum(i, j) >= maxLum) {
        j++;
        continue;
      }
      const a = j;
      while (j < Math.min(height, j1) && lum(i, j) < maxLum) j++;
      const b = j;
      if (b - a > 60) continue; // too long to be a cable crossing
      const top = Math.max(0, a - 3), bot = Math.min(height - 1, b + 2);
      for (let jj = a; jj < b; jj++) {
        const t = (jj - a + 1) / (b - a + 1);
        for (let c = 0; c < 3; c++) {
          data[(jj * width + i) * 3 + c] = data[(top * width + i) * 3 + c] * (1 - t) + data[(bot * width + i) * 3 + c] * t;
        }
      }
    }
  }
}

/** Replace green insulation (a jumper lying across a crop) with the pixels beside it. */
function inpaintGreen(raw, crop, rectMm, shiftMm) {
  const [mx0, my0] = crop.mm;
  const { data, width, height } = raw;
  const i0 = Math.max(0, Math.round((rectMm[0] - mx0) * PPM));
  const i1 = Math.min(width, Math.round((rectMm[2] - mx0) * PPM));
  const j0 = Math.max(0, Math.round((rectMm[1] - my0) * PPM));
  const j1 = Math.min(height, Math.round((rectMm[3] - my0) * PPM));
  const shift = Math.round(shiftMm * PPM);
  for (let j = j0; j < j1; j++) {
    for (let i = i0; i < i1; i++) {
      const k = (j * width + i) * 3;
      const r = data[k], g = data[k + 1], b = data[k + 2];
      const greenish = g > r + 14 && g > b + 8;
      const lightEdge = g > 110 && r > 90 && b > 70 && Math.abs(r - g) < 30; // specular on the insulation
      if (!greenish && !lightEdge) continue;
      const si = Math.min(width - 1, Math.max(0, i + shift));
      const s2 = (j * width + si) * 3;
      data[k] = data[s2];
      data[k + 1] = data[s2 + 1];
      data[k + 2] = data[s2 + 2];
    }
  }
}

/** The LiPo's top seal has the ribbon lying over it; copy clean Kapton from further right. */
function patchLipo(raw) {
  const { data, width, height } = raw;
  const jMax = Math.round(height * 0.2);
  const iMax = Math.round(width * 0.46);
  const off = Math.round(width * 0.44);
  for (let j = 0; j < jMax; j++) {
    for (let i = 0; i < iMax; i++) {
      const k = (j * width + i) * 3;
      const r = data[k], g = data[k + 1], b = data[k + 2];
      const wire = b > r + 10 || g > r + 6 || Math.max(r, g, b) < 95 || (r > 150 && g < 90);
      if (!wire) continue;
      const s2 = (j * width + i + off) * 3;
      data[k] = data[s2];
      data[k + 1] = data[s2 + 1];
      data[k + 2] = data[s2 + 2];
    }
  }
}

// ------------------------------------------------------------ drawn textures

const MONO = "Menlo, monospace";
const SANS = "Helvetica, Arial, sans-serif";

/** GY-521 (MPU6050) face. The photos only show this module edge-on. 21.2 x 15.6 mm. */
function gy521Svg() {
  const w = 21.2, h = 15.6;
  const pins = ["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"];
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * PPM}" height="${h * PPM}">`;
  s += `<rect width="${w}" height="${h}" fill="#1c3f8f"/>`;
  s += `<rect x="0.25" y="0.25" width="${w - 0.5}" height="${h - 0.5}" rx="0.6" fill="none" stroke="#2b56b0" stroke-width="0.15"/>`;
  // mounting holes, top corners
  for (const x of [2.2, w - 2.2]) {
    s += `<circle cx="${x}" cy="2.2" r="1.55" fill="#d7c38a"/><circle cx="${x}" cy="2.2" r="1.05" fill="#0b0b0b"/>`;
  }
  // header pads along the bottom edge
  pins.forEach((p, i) => {
    const x = w / 2 + (i - 3.5) * 2.54;
    s += `<circle cx="${x}" cy="${h - 1.4}" r="0.78" fill="#d9d4c2"/><circle cx="${x}" cy="${h - 1.4}" r="0.42" fill="#111"/>`;
    s += `<text x="${x}" y="${h - 2.75}" font-family="${MONO}" font-size="0.82" fill="#eef1f6" text-anchor="middle">${p}</text>`;
  });
  // MPU-6050 QFN 4x4 with pin-1 dot, and its decoupling parts
  s += `<rect x="${w / 2 - 2}" y="4.6" width="4" height="4" rx="0.15" fill="#151515"/>`;
  s += `<circle cx="${w / 2 - 1.45}" cy="5.15" r="0.18" fill="#3a3a3a"/>`;
  s += `<text x="${w / 2}" y="6.9" font-family="${MONO}" font-size="0.5" fill="#6d6d6d" text-anchor="middle">MPU-6050</text>`;
  s += `<rect x="${w / 2 - 2.55}" y="4.05" width="5.1" height="5.1" fill="none" stroke="#e8edf6" stroke-width="0.12"/>`;
  const smd = (x, y, ww, hh, body) =>
    `<rect x="${x}" y="${y}" width="${ww}" height="${hh}" fill="${body}"/><rect x="${x}" y="${y}" width="${ww * 0.22}" height="${hh}" fill="#cfcfc8"/><rect x="${x + ww * 0.78}" y="${y}" width="${ww * 0.22}" height="${hh}" fill="#cfcfc8"/>`;
  s += smd(4.0, 4.4, 1.6, 0.8, "#2b2b2b");
  s += smd(4.0, 5.9, 1.6, 0.8, "#b49a72");
  s += smd(4.0, 7.4, 1.6, 0.8, "#2b2b2b");
  s += smd(15.6, 4.4, 1.6, 0.8, "#b49a72");
  s += smd(15.6, 5.9, 1.6, 0.8, "#2b2b2b");
  // LDO (SOT-23-5) and power LED
  s += `<rect x="15.2" y="7.4" width="2.9" height="1.6" fill="#181818"/>`;
  for (let i = 0; i < 3; i++) s += `<rect x="${15.4 + i * 0.95}" y="9.0" width="0.4" height="0.5" fill="#cfcfc8"/>`;
  s += `<rect x="5.3" y="8.9" width="1.0" height="0.55" fill="#f4f1e6"/><rect x="5.45" y="9.0" width="0.7" height="0.35" fill="#ff5a4a" opacity="0.6"/>`;
  s += `<text x="${w / 2}" y="2.6" font-family="${SANS}" font-size="1.05" font-weight="bold" fill="#eef1f6" text-anchor="middle">GY-521</text>`;
  // copper pour texture, faint traces
  s += `<path d="M3 11.2 H18.2 M5 3.6 V10.4 M16.3 3.6 V10.4" stroke="#24499c" stroke-width="0.35" fill="none"/>`;
  s += `</svg>`;
  return { svg: s, w, h };
}

/** MAX30102 breakout at the end of the arm ribbon: purple, 14 x 12.5 mm. */
function max30102Svg() {
  const w = 14, h = 12.5;
  const pins = ["VIN", "SCL", "SDA", "INT", "IRD", "RD", "GND"];
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * PPM}" height="${h * PPM}">`;
  s += `<rect width="${w}" height="${h}" fill="#4f2176"/>`;
  pins.forEach((p, i) => {
    const x = w / 2 + (i - 3) * 1.85;
    s += `<circle cx="${x}" cy="${h - 1.1}" r="0.55" fill="#d8cfa8"/><circle cx="${x}" cy="${h - 1.1}" r="0.3" fill="#111"/>`;
    s += `<text x="${x}" y="${h - 2.1}" font-family="${MONO}" font-size="0.55" fill="#f1eaf8" text-anchor="middle">${p}</text>`;
  });
  // optical package with LED and photodiode windows
  s += `<rect x="${w / 2 - 2.8}" y="3.2" width="5.6" height="3.3" rx="0.25" fill="#141414"/>`;
  s += `<rect x="${w / 2 - 2.5}" y="3.5" width="2.0" height="2.7" rx="0.2" fill="#3d3d44"/>`;
  s += `<rect x="${w / 2 + 0.2}" y="3.5" width="2.3" height="2.7" rx="0.2" fill="#2a2d33"/>`;
  s += `<circle cx="${w / 2 - 1.5}" cy="4.2" r="0.32" fill="#c8a24a"/><circle cx="${w / 2 - 1.5}" cy="5.4" r="0.32" fill="#c8a24a"/>`;
  s += `<rect x="${w / 2 + 0.7}" y="4.1" width="1.3" height="1.4" fill="#6f6a5a"/>`;
  s += `<text x="${w / 2}" y="2.2" font-family="${SANS}" font-size="0.95" font-weight="bold" fill="#f1eaf8" text-anchor="middle">MAX30102</text>`;
  for (const [x, y] of [[1.6, 3.2], [1.6, 5.0], [w - 3.2, 3.2], [w - 3.2, 5.0]]) {
    s += `<rect x="${x}" y="${y}" width="1.6" height="0.8" fill="#1d1d1d"/><rect x="${x}" y="${y}" width="0.35" height="0.8" fill="#cfcfc8"/><rect x="${x + 1.25}" y="${y}" width="0.35" height="0.8" fill="#cfcfc8"/>`;
  }
  s += `</svg>`;
  return { svg: s, w, h };
}

/** One half of a split 830-point breadboard: 18.5 x 165 mm, 63 rows of five. */
function breadboardSvg(letters) {
  const w = 18.5, h = 165;
  const x0 = letters[0] === "a" ? 6.2 : 2.14; // outer margin is where the power rail was cut off
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${Math.round(w * 12)}" height="${Math.round(h * 12)}">`;
  s += `<rect width="${w}" height="${h}" fill="#e9e7e1"/>`;
  // faint moulding: a slightly darker groove along the cut channel edge
  const channelX = letters[0] === "a" ? w - 0.6 : 0.6;
  s += `<rect x="${channelX - 0.3}" y="0" width="0.6" height="${h}" fill="#dcd9d1"/>`;
  const y0 = (h - 62 * 2.54) / 2;
  for (let r = 0; r < 63; r++) {
    const y = y0 + r * 2.54;
    for (let c = 0; c < 5; c++) {
      const x = x0 + c * 2.54;
      s += `<rect x="${x - 0.55}" y="${y - 0.55}" width="1.1" height="1.1" fill="#d2cfc6"/>`;
      s += `<rect x="${x - 0.42}" y="${y - 0.42}" width="0.84" height="0.84" fill="#2a2926"/>`;
    }
    const n = r + 1;
    if (n === 1 || n % 5 === 0) {
      const tx = letters[0] === "a" ? x0 - 2.2 : x0 + 4 * 2.54 + 2.2;
      s += `<text x="${tx}" y="${y + 0.45}" font-family="${SANS}" font-size="1.25" fill="#9a9891" text-anchor="middle">${n}</text>`;
    }
  }
  letters.split("").forEach((L, c) => {
    const x = x0 + c * 2.54;
    for (const y of [y0 - 2.4, y0 + 62 * 2.54 + 3.2]) {
      s += `<text x="${x}" y="${y}" font-family="${SANS}" font-size="1.3" fill="#9a9891" text-anchor="middle">${L}</text>`;
    }
  });
  s += `</svg>`;
  return { svg: s, w, h };
}

// --------------------------------------------------------- tiling textures

/** Perf board tile: 8 x 8 holes at 2.54 mm, colour sampled from the photos. */
async function perfTile(fr4) {
  const holes = 8;
  const size = 512;
  const pitchPx = size / holes;
  const color = Buffer.alloc(size * size * 3);
  const height = new Float32Array(size * size);
  const rough = Buffer.alloc(size * size * 3);
  // deterministic noise
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blotch = new Float32Array(64 * 64).map(() => rnd());
  const sampleBlotch = (u, v) => {
    const x = u * 64, y = v * 64;
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const at = (a, b) => blotch[((b + 64) % 64) * 64 + ((a + 64) % 64)];
    return at(xi, yi) * (1 - fx) * (1 - fy) + at(xi + 1, yi) * fx * (1 - fy) + at(xi, yi + 1) * (1 - fx) * fy + at(xi + 1, yi + 1) * fx * fy;
  };
  const holeR = (0.5 / 2.54) * pitchPx; // 1.0 mm hole
  const ringR = (0.78 / 2.54) * pitchPx;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const cx = (Math.floor(i / pitchPx) + 0.5) * pitchPx;
      const cy = (Math.floor(j / pitchPx) + 0.5) * pitchPx;
      const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy);
      const n = 0.92 + 0.12 * sampleBlotch(i / size, j / size) + 0.03 * (rnd() - 0.5);
      let r = fr4[0] * n, g = fr4[1] * n, b = fr4[2] * n;
      let h = 1;
      let ro = 120; // roughness 0..255 (green channel in glTF)
      if (d < ringR) {
        // the drilled wall catches light: a pale ring, then the dark hole
        const t = Math.min(1, Math.max(0, (ringR - d) / (ringR - holeR)));
        r = r * (1 - 0.35 * t) + 205 * 0.35 * t;
        g = g * (1 - 0.35 * t) + 192 * 0.35 * t;
        b = b * (1 - 0.35 * t) + 140 * 0.35 * t;
        h = 1 - 0.25 * t;
      }
      if (d < holeR) {
        const t = Math.min(1, (holeR - d) / 2.2);
        r = r * (1 - t) + 26 * t;
        g = g * (1 - t) + 26 * t;
        b = b * (1 - t) + 18 * t;
        h = 0.75 - 0.75 * t;
        ro = 220;
      }
      const k = (j * size + i) * 3;
      color[k] = Math.max(0, Math.min(255, r));
      color[k + 1] = Math.max(0, Math.min(255, g));
      color[k + 2] = Math.max(0, Math.min(255, b));
      height[j * size + i] = h;
      rough[k] = 255; // occlusion
      rough[k + 1] = Math.min(255, ro + 30 * (sampleBlotch((i + 17) / size, (j + 31) / size) - 0.5));
      rough[k + 2] = 0; // metalness
    }
  }
  return { color: { data: color, width: size, height: size }, normal: normalFromHeight(height, size, size, 2.2), orm: { data: rough, width: size, height: size } };
}

/** Stainless gauze for the MQ sensor caps: plain weave, about 0.5 mm pitch. */
function meshTile() {
  const size = 256;
  const cells = 8; // openings across the tile
  const pitch = size / cells;
  const color = Buffer.alloc(size * size * 3);
  const height = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / pitch, v = (j + 0.5) / pitch;
      const fu = u - Math.floor(u), fv = v - Math.floor(v);
      const wireW = 0.34;
      const onU = Math.abs(fu - 0.5) < wireW / 2; // vertical wire
      const onV = Math.abs(fv - 0.5) < wireW / 2; // horizontal wire
      const over = (Math.floor(u) + Math.floor(v)) % 2 === 0;
      let h = 0;
      if (onU) h = Math.max(h, Math.cos(((fu - 0.5) / (wireW / 2)) * (Math.PI / 2)) * (0.55 + 0.45 * Math.sin(v * Math.PI) * (over ? 1 : -1)));
      if (onV) h = Math.max(h, Math.cos(((fv - 0.5) / (wireW / 2)) * (Math.PI / 2)) * (0.55 + 0.45 * Math.sin(u * Math.PI) * (over ? -1 : 1)));
      const lit = onU || onV ? 150 + 95 * h : 22;
      const k = (j * size + i) * 3;
      color[k] = lit;
      color[k + 1] = lit;
      color[k + 2] = lit + (onU || onV ? 4 : 2);
      height[j * size + i] = h;
    }
  }
  return { color: { data: color, width: size, height: size }, normal: normalFromHeight(height, size, size, 3.0) };
}

function normalFromHeight(h, w, hh, strength) {
  const out = Buffer.alloc(w * hh * 3);
  const at = (x, y) => h[((y + hh) % hh) * w + ((x + w) % w)];
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      // glTF normal maps are +Y up (OpenGL convention); image rows go down.
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const k = (y * w + x) * 3;
      out[k] = Math.round((nx * 0.5 + 0.5) * 255);
      out[k + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[k + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    }
  }
  return { data: out, width: w, height: hh };
}

/** Crinkle normal map from the LiPo crop: high-passed luminance as a height field. */
function crinkleNormal(raw) {
  const { width: w, height: h, data } = raw;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (0.3 * data[i * 3] + 0.59 * data[i * 3 + 1] + 0.11 * data[i * 3 + 2]) / 255;
  // box blur for the low band
  const blur = (src, r) => {
    const tmp = new Float32Array(w * h);
    const dst = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = acc / (2 * r + 1);
        acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = acc / (2 * r + 1);
        acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return dst;
  };
  const low = blur(lum, 18);
  const mid = blur(lum, 2);
  const hp = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) hp[i] = Math.max(-0.25, Math.min(0.25, mid[i] - low[i]));
  return normalFromHeight(hp, w, h, 3.5);
}

// ------------------------------------------------------------------- packing

function pack(items) {
  // shelf packer, tallest first
  const sorted = [...items].sort((a, b) => b.height - a.height);
  let x = PAD, y = PAD, shelf = 0;
  for (const it of sorted) {
    if (x + it.width + PAD > ATLAS) {
      x = PAD;
      y += shelf + PAD * 2;
      shelf = 0;
    }
    it.x = x;
    it.y = y;
    x += it.width + PAD * 2;
    shelf = Math.max(shelf, it.height);
    if (y + it.height + PAD > ATLAS) throw new Error(`atlas overflow at ${it.id}`);
  }
  return sorted;
}

function blit(dst, src, ox, oy, pad) {
  // copy with edge extension into the padding to stop mip bleeding
  for (let j = -pad; j < src.height + pad; j++) {
    const sj = Math.min(src.height - 1, Math.max(0, j));
    for (let i = -pad; i < src.width + pad; i++) {
      const si = Math.min(src.width - 1, Math.max(0, i));
      const dx = ox + i, dy = oy + j;
      if (dx < 0 || dy < 0 || dx >= dst.width || dy >= dst.height) continue;
      const s = (sj * src.width + si) * 3;
      const d = (dy * dst.width + dx) * 3;
      dst.data[d] = src.data[s];
      dst.data[d + 1] = src.data[s + 1];
      dst.data[d + 2] = src.data[s + 2];
    }
  }
}

/**
 * FR4 albedo of the perf boards. Clean, evenly lit patches of both photos
 * (chest 62..100 x 30..40 mm, arm 72..96 x 52..70 mm) give rgb(121,129,56)
 * and rgb(121,131,59) once holes and glare are excluded.
 */
async function sampleFr4() {
  const samples = [];
  for (const [plane, win] of [["chest", [62, 30, 100, 40]], ["arm", [72, 52, 96, 70]]]) {
    const raw = await rectify(plane, win, 10);
    const px = [];
    for (let i = 0; i < raw.width * raw.height; i++) px.push([raw.data[i * 3], raw.data[i * 3 + 1], raw.data[i * 3 + 2]]);
    px.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
    const mid = px.slice(Math.floor(px.length * 0.45), Math.floor(px.length * 0.9));
    samples.push([0, 1, 2].map((c) => mid.reduce((s, p) => s + p[c], 0) / mid.length));
  }
  return [0, 1, 2].map((c) => (samples[0][c] + samples[1][c]) / 2 + 4);
}

async function main() {
  await ensureDir(OUT);
  const t0 = Date.now();

  const items = [];
  for (const c of CROPS) items.push(await cropModule(c));
  const byId = (id) => items.find((i) => i.id === id);
  // Cables that lie across a module in the photo but are modelled separately.
  inpaintGreen(byId("esp32"), byId("esp32"), [37.6, 0.0, 42.6, 29.5], -2.4);
  inpaintDark(byId("ra02"), byId("ra02"), [105.0, 59.0, 127.0, 68.0]);
  inpaintDark(byId("gps"), byId("gps"), [131.0, 68.6, 142.3, 76.0]);
  inpaintDark(byId("mq_a"), byId("mq_a"), [50.0, 47.8, 60.5, 52.0]);
  patchLipo(byId("lipo"));
  items.push(await cropPatch());
  const cell = cellSvg();
  items.push({ ...(await svgRaw(cell.svg, Math.round(cell.w * PPM), Math.round(cell.h * PPM))), id: "cell", mm: [0, -cell.h / 2, cell.w, cell.h / 2], pcb: [0, -cell.h / 2, cell.w, cell.h / 2] });

  const gy = gy521Svg();
  items.push({ ...(await svgRaw(gy.svg, Math.round(gy.w * PPM), Math.round(gy.h * PPM))), id: "gy521", mm: [0, 0, gy.w, gy.h], pcb: [0, 0, gy.w, gy.h] });
  const mx = max30102Svg();
  items.push({ ...(await svgRaw(mx.svg, Math.round(mx.w * PPM), Math.round(mx.h * PPM))), id: "max30102", mm: [0, 0, mx.w, mx.h], pcb: [0, 0, mx.w, mx.h] });
  // The breadboard strips are tall, so they get their own 512 x 2048 map.
  const bbTex = rgbBuffer(512, 2048, hex(SWATCHES.white_plastic));
  const bbMeta = { size: [512, 2048], rects: {} };
  for (const [k, [id, letters]] of [["bb_left", "abcde"], ["bb_right", "fghij"]].entries()) {
    const bb = breadboardSvg(letters);
    const raw = await svgRaw(bb.svg, Math.round(bb.w * 12), Math.round(bb.h * 12));
    const ox = 16 + k * 256, oy = 34;
    blit(bbTex, raw, ox, oy, 8);
    bbMeta.rects[id] = { px: [ox, oy, raw.width, raw.height], uv: [ox / 512, oy / 2048, (ox + raw.width) / 512, (oy + raw.height) / 2048], mm: [0, 0, bb.w, bb.h], pcb: [0, 0, bb.w, bb.h] };
  }
  await toSharp(bbTex).png().toFile(path.join(OUT, "breadboard.png"));
  await fs.writeFile(path.join(OUT, "breadboard.json"), JSON.stringify(bbMeta, null, 1));

  // flat swatches
  for (const [id, color] of Object.entries(SWATCHES)) {
    items.push({ ...rgbBuffer(12, 12, hex(color)), id: `sw_${id}`, mm: [0, 0, 1, 1], pcb: [0, 0, 1, 1], swatch: true });
  }

  const placed = pack(items);
  const atlas = rgbBuffer(ATLAS, ATLAS, [128, 128, 128]);
  const meta = { size: ATLAS, ppm: PPM, rects: {} };
  for (const it of placed) {
    blit(atlas, it, it.x, it.y, PAD);
    // UV rect in glTF convention: u right, v down from the top-left of the image.
    meta.rects[it.id] = {
      px: [it.x, it.y, it.width, it.height],
      uv: [it.x / ATLAS, it.y / ATLAS, (it.x + it.width) / ATLAS, (it.y + it.height) / ATLAS],
      mm: it.mm,
      pcb: it.pcb,
      swatch: Boolean(it.swatch),
    };
  }
  await toSharp(atlas).png({ compressionLevel: 6 }).toFile(path.join(OUT, "atlas.png"));
  await fs.writeFile(path.join(OUT, "atlas.json"), JSON.stringify(meta, null, 1));

  // LiPo crinkles, perf board and sensor gauze
  const lipo = items.find((i) => i.id === "lipo");
  await toSharp(crinkleNormal(lipo)).png().toFile(path.join(OUT, "lipo_normal.png"));
  await toSharp(lipo).png().toFile(path.join(OUT, "lipo_color.png"));

  const fr4 = await sampleFr4();
  const perf = await perfTile(fr4);
  await toSharp(perf.color).png().toFile(path.join(OUT, "perf_color.png"));
  await toSharp(perf.normal).png().toFile(path.join(OUT, "perf_normal.png"));
  await toSharp(perf.orm).png().toFile(path.join(OUT, "perf_orm.png"));
  const mesh = meshTile();
  await toSharp(mesh.color).png().toFile(path.join(OUT, "mesh_color.png"));
  await toSharp(mesh.normal).png().toFile(path.join(OUT, "mesh_normal.png"));

  await fs.writeFile(
    path.join(OUT, "materials.json"),
    JSON.stringify({ fr4: fr4.map((v) => Math.round(v)), swatches: SWATCHES, cell: { r: CELL_R, length: CELL.length } }, null, 1),
  );
  console.log(`textures: ${placed.length} atlas items, fr4 rgb(${fr4.map((v) => v.toFixed(0)).join(",")}), ${Date.now() - t0} ms`);
}

await main();
