/**
 * A made-up neighbourhood for the operational map, in metres east (x) and
 * north (y) of HALO-01's start point. No map tiles or OpenStreetMap data:
 * streets are laid out so the simulator's 384 m walking loop (simulator.py
 * PATH_M) runs along them, HALO-03 stands inside a warehouse (it works
 * indoors in the heat-stress scenario) and HALO-02 on a cross street.
 */

export interface Street {
  id: string;
  name: string;
  points: readonly (readonly [number, number])[];
  width: number;
  major?: boolean;
}

export interface Shape {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Place {
  label: string;
  x: number;
  y: number;
}

/** Half-size of the drawn town, m. */
export const EXTENT = 600;
const XS = [-EXTENT, -480, -380, -270, -170, -65, 50, 160, 270, 380, 490, EXTENT];
const YS = [-EXTENT, -500, -400, -290, -190, -90, 0, 102, 200, 300, 400, 500, EXTENT];

// The diagonal leg of the walking loop, (50, -50) to (0, -90), extended south-west to the
// edge and north-east to 5th Main: y = 0.8 x - 90.
const DIAG_A: readonly [number, number] = [-300, -330];
const DIAG_B: readonly [number, number] = [160, 38];

export const STREETS: readonly Street[] = [
  { id: "mill", name: "Mill Road", points: [[-EXTENT, 0], [EXTENT, 0]], width: 13, major: true },
  { id: "c1", name: "1st Cross", points: [[-EXTENT, 102], [EXTENT, 102]], width: 9 },
  { id: "c2", name: "2nd Cross", points: [[-EXTENT, 200], [EXTENT, 200]], width: 9 },
  { id: "c4", name: "4th Cross", points: [[-EXTENT, -90], [EXTENT, -90]], width: 9 },
  { id: "c6", name: "6th Cross", points: [[-EXTENT, -190], [EXTENT, -190]], width: 9 },
  { id: "m1", name: "1st Main", points: [[-170, -EXTENT], [-170, EXTENT]], width: 9 },
  { id: "m2", name: "2nd Main", points: [[-65, -EXTENT], [-65, EXTENT]], width: 10 },
  { id: "m3", name: "3rd Main", points: [[50, -50], [50, EXTENT]], width: 9 },
  { id: "m5", name: "5th Main", points: [[160, -EXTENT], [160, EXTENT]], width: 9 },
  { id: "m7", name: "7th Main", points: [[270, -EXTENT], [270, EXTENT]], width: 9 },
  { id: "m8", name: "8th Main", points: [[380, -EXTENT], [380, EXTENT]], width: 9 },
  { id: "m9", name: "9th Main", points: [[490, -EXTENT], [490, EXTENT]], width: 9 },
  { id: "w1", name: "Lake Road", points: [[-270, -EXTENT], [-270, EXTENT]], width: 11, major: true },
  { id: "w2", name: "Hill Road", points: [[-380, -EXTENT], [-380, EXTENT]], width: 9 },
  { id: "w3", name: "Station Road", points: [[-480, -EXTENT], [-480, EXTENT]], width: 9 },
  { id: "c3", name: "3rd Cross", points: [[-EXTENT, 300], [EXTENT, 300]], width: 9 },
  { id: "c5", name: "5th Cross", points: [[-EXTENT, 400], [EXTENT, 400]], width: 9 },
  { id: "c7", name: "7th Cross", points: [[-EXTENT, -290], [EXTENT, -290]], width: 9 },
  { id: "c8", name: "8th Cross", points: [[-EXTENT, -400], [EXTENT, -400]], width: 9 },
  { id: "ring-n", name: "Ring Road", points: [[-EXTENT, 500], [EXTENT, 500]], width: 14, major: true },
  { id: "ring-s", name: "Ring Road", points: [[-EXTENT, -500], [EXTENT, -500]], width: 14, major: true },
  { id: "canal", name: "Canal Road", points: [DIAG_A, DIAG_B], width: 11, major: true },
];

export const PARKS: readonly (Shape & { label?: string })[] = [
  { x0: -58, y0: 110, x1: 42, y1: 192, label: "Park" },
  { x0: -162, y0: 66, x1: -74, y1: 95, label: "Sports ground" },
  { x0: 168, y0: -182, x1: 262, y1: -98 },
];

/** Paved open ground (yards). */
export const YARDS: readonly Shape[] = [
  { x0: -55, y0: 38, x1: 40, y1: 64 },
  { x0: 172, y0: 76, x1: 262, y1: 95 },
];

const SPECIAL: readonly (Shape & { label?: string })[] = [
  { x0: 62, y0: 48, x1: 148, y1: 94, label: "Warehouse" },
  { x0: 58, y0: 9, x1: 96, y1: 36 },
  { x0: -58, y0: 8, x1: -30, y1: 30 },
  { x0: -22, y0: 8, x1: 40, y1: 30 },
  { x0: -58, y0: 72, x1: -12, y1: 95 },
  { x0: 2, y0: 72, x1: 42, y1: 95 },
  { x0: -160, y0: 10, x1: -112, y1: 56, label: "School" },
  { x0: -104, y0: 10, x1: -74, y1: 40 },
  { x0: 172, y0: 10, x1: 238, y1: 66, label: "Fire depot" },
  { x0: 246, y0: 10, x1: 262, y1: 66 },
  { x0: -56, y0: -82, x1: -18, y1: -54 },
  { x0: -56, y0: -46, x1: -18, y1: -10 },
  { x0: -8, y0: -42, x1: 30, y1: -10 },
  { x0: 70, y0: -84, x1: 150, y1: -60, label: "Market" },
];

/** Labelled points that are not buildings. */
export const PLACES: readonly Place[] = [{ label: "Staging yard", x: -8, y: 58 }];

function distToDiagonal(x: number, y: number): number {
  const vx = DIAG_B[0] - DIAG_A[0];
  const vy = DIAG_B[1] - DIAG_A[1];
  const f = Math.min(1, Math.max(0, ((x - DIAG_A[0]) * vx + (y - DIAG_A[1]) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (DIAG_A[0] + vx * f), y - (DIAG_A[1] + vy * f));
}

function overlaps(a: Shape, b: Shape, pad = 0): boolean {
  return a.x0 < b.x1 + pad && a.x1 > b.x0 - pad && a.y0 < b.y1 + pad && a.y1 > b.y0 - pad;
}

/** Hash for the procedural blocks, so every visit draws the same town. */
function hash(i: number, j: number, k: number): number {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fillBlocks(): Shape[] {
  const taken: Shape[] = [...SPECIAL, ...PARKS, ...YARDS];
  const out: Shape[] = [];
  for (let i = 0; i < XS.length - 1; i++) {
    for (let j = 0; j < YS.length - 1; j++) {
      const bx0 = XS[i] + 9;
      const bx1 = XS[i + 1] - 9;
      const by0 = YS[j] + 9;
      const by1 = YS[j + 1] - 9;
      const block: Shape = { x0: bx0, y0: by0, x1: bx1, y1: by1 };
      if (taken.some((s) => overlaps(s, block, -20))) continue; // hand-placed block
      let y = by0;
      let row = 0;
      while (y < by1 - 12) {
        const depth = 16 + Math.floor(hash(i, j, row) * 12);
        let x = bx0;
        let col = 0;
        while (x < bx1 - 12) {
          const w = 18 + Math.floor(hash(i, j, row * 31 + col) * 22);
          const b: Shape = { x0: x, y0: y, x1: Math.min(x + w, bx1), y1: Math.min(y + depth, by1) };
          const cx = (b.x0 + b.x1) / 2;
          const cy = (b.y0 + b.y1) / 2;
          const clear = distToDiagonal(cx, cy) > 18 + Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2;
          if (clear && b.x1 - b.x0 > 10 && b.y1 - b.y0 > 10 && hash(i, j, row * 97 + col * 7) > 0.12) out.push(b);
          x += w + 5 + Math.floor(hash(j, i, col) * 5);
          col += 1;
        }
        y += depth + 6;
        row += 1;
      }
    }
  }
  return out;
}

export const BUILDINGS: readonly (Shape & { label?: string })[] = [...SPECIAL, ...fillBlocks()];

function segDist(x: number, y: number, a: readonly [number, number], b: readonly [number, number]): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const f = Math.min(1, Math.max(0, ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(x - (a[0] + vx * f), y - (a[1] + vy * f));
}

export interface StreetLabel {
  id: string;
  name: string;
  major: boolean;
  x: number;
  y: number;
  /** Text rotation in degrees, kept readable (never upside down). */
  angle: number;
}

/**
 * Where to print each street name: points along the street at least 22 m from
 * every other street (so never on a junction), about 230 m apart.
 */
function placeLabels(): StreetLabel[] {
  const out: StreetLabel[] = [];
  for (const st of STREETS) {
    const [a, b] = [st.points[0], st.points[st.points.length - 1]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let angle = (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    let lastAt = -Infinity;
    for (let d = 40; d < length - 40; d += 10) {
      if (d - lastAt < 230) continue;
      const x = a[0] + ((b[0] - a[0]) * d) / length;
      const y = a[1] + ((b[1] - a[1]) * d) / length;
      const clear = STREETS.every((o) => o.id === st.id || segDist(x, y, o.points[0], o.points[o.points.length - 1]) > 22);
      if (!clear) continue;
      out.push({ id: `${st.id}-${d}`, name: st.name, major: st.major === true, x, y, angle });
      lastAt = d;
    }
  }
  return out;
}

export const STREET_LABELS: readonly StreetLabel[] = placeLabels();
