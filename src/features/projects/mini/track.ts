/**
 * A made-up circuit for the F1 Race Predictor visuals: a long start-finish
 * straight, a hairpin, a run of esses and a chicane. It is not the layout of
 * any real track (the site uses generic motorsport visuals only).
 */

export interface Pt {
  x: number;
  y: number;
}

/**
 * Control points, in driving order, starting on the start-finish straight.
 * In a 200 × 124 box. Straights carry extra points so the spline keeps them
 * straight; corners use closely spaced points so they stay tight.
 */
export const TRACK_POINTS: readonly Pt[] = [
  // Start-finish straight, heading right.
  { x: 46, y: 104 },
  { x: 78, y: 104 },
  { x: 110, y: 104 },
  { x: 142, y: 104 },
  // Turn 1, left, up the right side.
  { x: 162, y: 102 },
  { x: 171, y: 92 },
  { x: 172, y: 74 },
  // Hairpin at the top right.
  { x: 171, y: 50 },
  { x: 165, y: 38 },
  { x: 156, y: 36 },
  { x: 151, y: 44 },
  { x: 150, y: 58 },
  // Turn 3, right, onto the back straight.
  { x: 146, y: 69 },
  { x: 134, y: 74 },
  { x: 110, y: 74 },
  // Turn 4, right, into the esses.
  { x: 88, y: 74 },
  { x: 77, y: 70 },
  { x: 73, y: 60 },
  { x: 76, y: 48 },
  { x: 69, y: 39 },
  { x: 71, y: 29 },
  { x: 63, y: 21 },
  // Over the top and down the left side.
  { x: 50, y: 17 },
  { x: 38, y: 19 },
  { x: 30, y: 27 },
  { x: 28, y: 42 },
  { x: 28, y: 64 },
  { x: 28, y: 84 },
  // Last corner onto the straight.
  { x: 31, y: 97 },
  { x: 38, y: 103 },
];

/** Smooth closed path through the points (uniform Catmull-Rom as cubic Béziers). */
export function closedPath(points: readonly Pt[]): string {
  const n = points.length;
  const p = (i: number) => points[((i % n) + n) % n];
  const f = (v: number) => v.toFixed(2);
  let d = `M${f(p(0).x)} ${f(p(0).y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = p(i - 1);
    const p1 = p(i);
    const p2 = p(i + 1);
    const p3 = p(i + 2);
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return `${d} Z`;
}

export const TRACK_PATH = closedPath(TRACK_POINTS);
