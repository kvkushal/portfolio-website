// Photo rectification helpers for the HALO texture build.
// The three reference photos are top-down shots on white. Each board is mapped
// from its four photographed corners onto a millimetre rectangle with a
// homography, so crops and measurements below are in board millimetres.
import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(here, "../..");
export const PHOTOS = path.join(REPO, "assets-src/halo/photos");

/** Board planes: photographed corners (TL, TR, BR, BL in photo px) and real size in mm. */
export const PLANES = {
  chest: { file: "chest_strap.jpg", corners: [[1220, 832], [3128, 821], [3178, 2082], [1232, 2101]], w: 150, h: 100 },
  arm: { file: "arm_strap.jpg", corners: [[1138, 731], [2439, 741], [2455, 1713], [1132, 1723]], w: 98.3, h: 73.5 },
  // The full setup photo, mapped through the chest board. Only used for layout.
  full: { file: "full_setup.jpg", corners: [[1419, 1203], [2561, 1196], [2571, 1934], [1419, 1951]], w: 150, h: 100 },
};

function solve(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** Homography that maps board mm (x right, y down from the TL corner) to photo px. */
export function homography(plane) {
  const dst = [[0, 0], [plane.w, 0], [plane.w, plane.h], [0, plane.h]];
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i];
    const [u, v] = plane.corners[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(A, b);
  return (x, y) => {
    const w = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };
}

const cache = new Map();
async function loadPhoto(file) {
  if (!cache.has(file)) {
    const { data, info } = await sharp(path.join(PHOTOS, file)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    cache.set(file, { data, width: info.width, height: info.height });
  }
  return cache.get(file);
}

/**
 * Sample a millimetre window [x0, y0, x1, y1] of a board plane at ppm pixels per mm.
 * `map` may remap output mm coordinates before projection (used to unwrap the 18650 cell).
 * Returns raw RGB.
 */
export async function rectify(planeName, win, ppm, map) {
  const plane = PLANES[planeName];
  const H = homography(plane);
  const img = await loadPhoto(plane.file);
  const [x0, y0, x1, y1] = win;
  const W = Math.round((x1 - x0) * ppm);
  const Hh = Math.round((y1 - y0) * ppm);
  const out = Buffer.alloc(W * Hh * 3);
  for (let j = 0; j < Hh; j++) {
    for (let i = 0; i < W; i++) {
      let x = x0 + (i + 0.5) / ppm;
      let y = y0 + (j + 0.5) / ppm;
      if (map) [x, y] = map(x, y);
      const [u0, v0] = H(x, y);
      const u = u0 - 0.5;
      const v = v0 - 0.5;
      const xi = Math.floor(u);
      const yi = Math.floor(v);
      const fx = u - xi;
      const fy = v - yi;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let k = 0; k < 4; k++) {
          const dx = k & 1;
          const dy = k >> 1;
          const wt = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
          const xx = Math.min(img.width - 1, Math.max(0, xi + dx));
          const yy = Math.min(img.height - 1, Math.max(0, yi + dy));
          s += img.data[(yy * img.width + xx) * 3 + c] * wt;
        }
        out[(j * W + i) * 3 + c] = Math.round(s);
      }
    }
  }
  return { data: out, width: W, height: Hh };
}

export function toSharp(raw) {
  return sharp(raw.data, { raw: { width: raw.width, height: raw.height, channels: 3 } });
}
