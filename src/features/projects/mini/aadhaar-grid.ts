import { prng } from "./math";

/**
 * An illustrative district grid for the Aadhaar N.E.X.U.S visuals. The four
 * classes and the 0.45 volatility threshold are the project's
 * (docs/CONTENT-SOURCES.md, P5); the scores are generated, smooth across
 * neighbouring cells so the grid reads like regions, and labelled
 * "Illustrative" wherever they are shown. Class colours follow the live
 * dashboard: green, amber, red and violet.
 */

export const DISTRICT_CLASSES = [
  { id: "healthy", label: "Healthy", color: "#2fd07a" },
  { id: "access", label: "Access Stress", color: "#ffb020" },
  { id: "update", label: "Update Burden", color: "#ff3b3b" },
  { id: "stability", label: "Stability Risk", color: "#9b8afb" },
] as const;

export type DistrictClass = (typeof DISTRICT_CLASSES)[number]["id"];

export const VOLATILE_VARIANCE = 0.45;

export interface District {
  col: number;
  row: number;
  /** Digital Equity Index, 0..1, higher is better. */
  dei: number;
  cls: DistrictClass;
  /** Monthly variance above VOLATILE_VARIANCE. */
  volatile: boolean;
}

/** Smooth value noise in 0..1 from a coarse random lattice. */
function field(cols: number, rows: number, cell: number, rand: () => number): (c: number, r: number) => number {
  const w = Math.ceil(cols / cell) + 2;
  const h = Math.ceil(rows / cell) + 2;
  const lattice = Array.from({ length: w * h }, rand);
  const at = (x: number, y: number) => lattice[Math.min(h - 1, y) * w + Math.min(w - 1, x)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (c, r) => {
    const x = c / cell;
    const y = r / cell;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  };
}

export function buildDistrictGrid(cols: number, rows: number, seed = 5): District[] {
  const rand = prng(seed);
  const deiCoarse = field(cols, rows, 7, rand);
  const deiFine = field(cols, rows, 3, rand);
  const access = field(cols, rows, 8, rand);
  const update = field(cols, rows, 7, rand);
  const stability = field(cols, rows, 9, rand);

  const out: District[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const raw = 0.7 * deiCoarse(col, row) + 0.3 * deiFine(col, row);
      const dei = Math.min(0.97, Math.max(0.12, 0.08 + raw * 0.95));
      let cls: DistrictClass = "healthy";
      if (dei < 0.66) {
        const stress = [
          ["access", access(col, row)],
          ["update", update(col, row) * 0.8],
          ["stability", stability(col, row) * 0.9],
        ] as const;
        cls = [...stress].sort((a, b) => b[1] - a[1])[0][0];
      }
      const volatile = rand() < (cls === "stability" ? 0.09 : 0.012);
      out.push({ col, row, dei, cls, volatile });
    }
  }
  return out;
}

export function classColor(cls: DistrictClass): string {
  return DISTRICT_CLASSES.find((c) => c.id === cls)!.color;
}

/** How far a cell moves from its DEI grey toward its class colour: muted, so the grid reads as data, not as decoration. */
export const CLASS_MIX = 0.58;

/** Grey ramp for the DEI pass: darker is lower. */
export function deiShade(dei: number): string {
  const lo = [38, 42, 49];
  const hi = [201, 204, 208];
  const mix = (i: number) => Math.round(lo[i] + (hi[i] - lo[i]) * dei);
  return `rgb(${mix(0)} ${mix(1)} ${mix(2)})`;
}

/** Linear blend between two #rrggbb or rgb() colours. */
export function blend(a: string, b: string, t: number): string {
  const parse = (c: string): number[] =>
    c.startsWith("#")
      ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
      : (c.match(/\d+(\.\d+)?/g) ?? ["0", "0", "0"]).slice(0, 3).map(Number);
  const pa = parse(a);
  const pb = parse(b);
  const mix = (i: number) => Math.round(pa[i] + (pb[i] - pa[i]) * t);
  return `rgb(${mix(0)} ${mix(1)} ${mix(2)})`;
}
