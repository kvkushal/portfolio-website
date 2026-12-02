/**
 * Geometry for orthogonal edge routes with rounded corners: the SVG path, its
 * exact length and a point at any distance along it. The length matches what
 * the browser measures for the same path, so stroke-dash animations and the
 * packets that ride the edges line up.
 */

export interface Pt {
  x: number;
  y: number;
}

type Piece =
  | { type: "line"; from: Pt; to: Pt; length: number }
  | { type: "arc"; center: Pt; radius: number; start: number; sweep: 1 | -1; length: number };

export interface Route {
  d: string;
  length: number;
  /** Point at distance s from the start (clamped to the route). */
  pointAt(s: number): Pt;
}

const round = (v: number) => Math.round(v * 100) / 100;

function unit(a: Pt, b: Pt): Pt {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
}

/** Drop repeated points and points that sit on a straight run. */
export function simplify(points: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    out.push({ x: p.x, y: p.y });
  }
  for (let i = out.length - 2; i >= 1; i--) {
    const a = out[i - 1];
    const b = out[i];
    const c = out[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 0.01) out.splice(i, 1);
  }
  return out;
}

export function buildRoute(input: readonly Pt[], radius = 8): Route {
  const points = simplify(input);
  if (points.length < 2) {
    const p = points[0] ?? { x: 0, y: 0 };
    return { d: `M${round(p.x)} ${round(p.y)}`, length: 0, pointAt: () => ({ ...p }) };
  }

  // Corner radius at each interior point, limited by the shorter neighbour.
  const radii = points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return 0;
    const before = Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    const after = Math.hypot(points[i + 1].x - p.x, points[i + 1].y - p.y);
    return Math.max(0, Math.min(radius, before / 2, after / 2));
  });

  const pieces: Piece[] = [];
  let cursor = points[0];
  let d = `M${round(cursor.x)} ${round(cursor.y)}`;

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const r = radii[i];
    const dirIn = unit(points[i - 1], p);
    const lineEnd = r > 0 ? { x: p.x - dirIn.x * r, y: p.y - dirIn.y * r } : p;
    const lineLength = Math.hypot(lineEnd.x - cursor.x, lineEnd.y - cursor.y);
    if (lineLength > 0.001) {
      pieces.push({ type: "line", from: cursor, to: lineEnd, length: lineLength });
      d += ` L${round(lineEnd.x)} ${round(lineEnd.y)}`;
    }
    cursor = lineEnd;

    if (r > 0 && i < points.length - 1) {
      const dirOut = unit(p, points[i + 1]);
      const arcEnd = { x: p.x + dirOut.x * r, y: p.y + dirOut.y * r };
      const cross = dirIn.x * dirOut.y - dirIn.y * dirOut.x;
      const sweep: 1 | -1 = cross > 0 ? 1 : -1;
      const center = { x: cursor.x + dirOut.x * r, y: cursor.y + dirOut.y * r };
      const start = Math.atan2(cursor.y - center.y, cursor.x - center.x);
      pieces.push({ type: "arc", center, radius: r, start, sweep, length: (Math.PI / 2) * r });
      d += ` A${round(r)} ${round(r)} 0 0 ${sweep === 1 ? 1 : 0} ${round(arcEnd.x)} ${round(arcEnd.y)}`;
      cursor = arcEnd;
    }
  }

  const length = pieces.reduce((sum, piece) => sum + piece.length, 0);

  function pointAt(s: number): Pt {
    let left = Math.min(Math.max(s, 0), length);
    for (const piece of pieces) {
      if (left <= piece.length || piece === pieces[pieces.length - 1]) {
        const f = piece.length > 0 ? Math.min(1, left / piece.length) : 1;
        if (piece.type === "line") {
          return { x: piece.from.x + (piece.to.x - piece.from.x) * f, y: piece.from.y + (piece.to.y - piece.from.y) * f };
        }
        const angle = piece.start + piece.sweep * (Math.PI / 2) * f;
        return { x: piece.center.x + piece.radius * Math.cos(angle), y: piece.center.y + piece.radius * Math.sin(angle) };
      }
      left -= piece.length;
    }
    const last = points[points.length - 1];
    return { ...last };
  }

  return { d, length, pointAt };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** True when the axis-aligned segment a-b passes through the inside of box (shrunk by inset). */
export function segmentHitsBox(a: Pt, b: Pt, box: Box, inset = 1): boolean {
  const x0 = box.x + inset;
  const x1 = box.x + box.w - inset;
  const y0 = box.y + inset;
  const y1 = box.y + box.h - inset;
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return maxX > x0 && minX < x1 && maxY > y0 && minY < y1;
}

export function boxesOverlap(a: Box, b: Box, gap = 0): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}
