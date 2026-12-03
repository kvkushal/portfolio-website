/**
 * Screen-space callout layout. Labels are placed one at a time, most
 * important first and then top to bottom: each starts beside its anchor (on
 * the outside of its node), and if that spot touches a label already placed,
 * an overlay panel, another part's anchor or the frame edge, it is nudged up
 * or down in small steps, then tried on the other side of its leader line.
 * Leader lines may not run through another label. A label with no free spot
 * is hidden instead of overlapping (the low-rank ones give way first, since
 * they are placed last). Pure and allocation-light: it runs every frame for
 * about 20 labels.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CalloutInput {
  /** Anchor in CSS pixels (top-left origin). */
  ax: number;
  ay: number;
  /** Screen x of the node's centre; labels go to the outside of it. */
  cx: number;
  w: number;
  h: number;
  visible: boolean;
  /** Higher ranks give way first when the labels cannot all fit (default 0). */
  rank?: number;
  /** Keep every label off this anchor, even while its own label is not shown (default: when visible). */
  avoid?: boolean;
}

export interface CalloutBox {
  x: number;
  y: number;
  side: -1 | 1;
  /** No spot free of other labels and panels: the label is not shown. */
  hidden: boolean;
  /** Offset from the preferred height chosen last time (keeps labels steady between frames). */
  dy: number;
  /** Placed on the previous run. */
  shown: boolean;
}

export interface LayoutOptions {
  width: number;
  height: number;
  /** Horizontal distance from the anchor to the label's near edge. */
  reach?: number;
  /** How far above the anchor the label's centre sits by preference. */
  lift?: number;
  gap?: number;
  margin?: number;
  /** Screen areas labels and leaders must stay off (overlay panels, the tower), CSS pixels. */
  obstacles?: readonly Rect[];
  /** Furthest a label may move up or down from its preferred spot, px. */
  range?: number;
  /** Search step, px. */
  step?: number;
  /** Where the leader meets the label, px below its top edge. */
  leaderY?: number;
}

const FLIP_COST = 48;
const SWITCH_COST = 36;
const DRIFT_COST = 0.6;
const ANCHOR_PAD = 5;

function hitsRect(x: number, y: number, w: number, h: number, r: Rect, pad: number): boolean {
  return x < r.x + r.w + pad && r.x < x + w + pad && y < r.y + r.h + pad && r.y < y + h + pad;
}

/** Whether the segment (x0, y0)-(x1, y1) passes through the rectangle (Liang-Barsky). */
export function segmentHitsRect(x0: number, y0: number, x1: number, y1: number, r: Rect): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, x0 - r.x],
    [dx, r.x + r.w - x0],
    [-dy, y0 - r.y],
    [dy, r.y + r.h - y0],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return t0 < t1;
}

const order: number[] = [];
const placed: number[] = [];
const scratch: Rect = { x: 0, y: 0, w: 0, h: 0 };

export function layoutCallouts(items: CalloutInput[], opts: LayoutOptions, out: CalloutBox[] = []): CalloutBox[] {
  const reach = opts.reach ?? 34;
  const lift = opts.lift ?? 26;
  const gap = opts.gap ?? 6;
  const margin = opts.margin ?? 12;
  const range = opts.range ?? 150;
  const step = opts.step ?? 6;
  const obstacles = opts.obstacles ?? [];
  const W = opts.width;
  const H = opts.height;

  out.length = items.length;
  order.length = 0;
  for (let i = 0; i < items.length; i++) {
    out[i] ??= { x: 0, y: 0, side: 1, hidden: true, dy: 0, shown: false };
    if (items[i].visible) order.push(i);
    else {
      out[i].hidden = true;
      out[i].shown = false;
    }
  }
  order.sort((a, b) => (items[a].rank ?? 0) - (items[b].rank ?? 0) || items[a].ay - items[b].ay || a - b);

  placed.length = 0;
  const leaderY = (it: CalloutInput) => Math.min(opts.leaderY ?? it.h / 2, it.h / 2);
  const leaderX = (box: { x: number; side: -1 | 1 }, it: CalloutInput) => (box.side < 0 ? box.x + it.w + 4 : box.x - 4);

  const free = (i: number, x: number, y: number, side: -1 | 1): boolean => {
    const it = items[i];
    if (x < margin || x + it.w > W - margin || y < margin || y + it.h > H - margin) return false;
    for (const r of obstacles) if (hitsRect(x, y, it.w, it.h, r, gap)) return false;
    // never cover a part's anchor (its own, or another node's that is not exploded)
    for (let j = 0; j < items.length; j++) {
      const o = items[j];
      if (!(o.avoid ?? o.visible)) continue;
      scratch.x = o.ax - ANCHOR_PAD;
      scratch.y = o.ay - ANCHOR_PAD;
      scratch.w = scratch.h = ANCHOR_PAD * 2;
      if (hitsRect(x, y, it.w, it.h, scratch, 0)) return false;
    }
    const lx = side < 0 ? x + it.w + 4 : x - 4;
    const ly = y + leaderY(it);
    for (const r of obstacles) if (segmentHitsRect(it.ax, it.ay, lx, ly, r)) return false;
    for (const j of placed) {
      const o = items[j];
      const b = out[j];
      scratch.x = b.x;
      scratch.y = b.y;
      scratch.w = o.w;
      scratch.h = o.h;
      if (hitsRect(x, y, it.w, it.h, scratch, gap)) return false;
      // my leader through a placed label, or its leader through me
      if (segmentHitsRect(it.ax, it.ay, lx, ly, scratch)) return false;
      scratch.x = x;
      scratch.y = y;
      scratch.w = it.w;
      scratch.h = it.h;
      if (segmentHitsRect(o.ax, o.ay, leaderX(b, o), b.y + leaderY(o), scratch)) return false;
    }
    return true;
  };

  for (const i of order) {
    const it = items[i];
    const box = out[i];
    const pref: -1 | 1 = it.ax < it.cx ? -1 : 1;
    const base = it.ay - lift - it.h / 2;
    let best = Infinity;
    let bx = 0;
    let by = 0;
    let bdy = 0;
    let bside: -1 | 1 = pref;
    for (let s = 0; s < 2; s++) {
      const side: -1 | 1 = s === 0 ? pref : pref < 0 ? 1 : -1;
      const x = side < 0 ? it.ax - reach - it.w : it.ax + reach;
      const sideCost = (s === 1 ? FLIP_COST : 0) + (box.shown && side !== box.side ? SWITCH_COST : 0);
      if (sideCost >= best) continue;
      const n = Math.floor(range / step);
      for (let k = 0; k <= 2 * n; k++) {
        const dy = (k % 2 === 1 ? -1 : 1) * Math.ceil(k / 2) * step;
        const cost = sideCost + Math.abs(dy) + (box.shown ? Math.abs(dy - box.dy) * DRIFT_COST : 0);
        if (cost >= best) continue;
        if (!free(i, x, base + dy, side)) continue;
        best = cost;
        bx = x;
        by = base + dy;
        bdy = dy;
        bside = side;
      }
    }
    if (best === Infinity) {
      box.hidden = true;
      box.shown = false;
      continue;
    }
    box.x = bx;
    box.y = by;
    box.dy = bdy;
    box.side = bside;
    box.hidden = false;
    box.shown = true;
    placed.push(i);
  }
  return out;
}
