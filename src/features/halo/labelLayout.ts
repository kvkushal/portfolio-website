/**
 * Screen-space callout layout: each label starts beside its anchor (left or
 * right of its node's centre), then overlapping labels are pushed apart
 * vertically and kept inside the viewport. Pure and allocation-light so it
 * can run every frame for ~20 labels.
 */

export interface CalloutInput {
  /** Anchor in CSS pixels (top-left origin). */
  ax: number;
  ay: number;
  /** Screen x of the node's centre; labels go to the outside of it. */
  cx: number;
  w: number;
  h: number;
  visible: boolean;
}

export interface CalloutBox {
  x: number;
  y: number;
  side: -1 | 1;
}

export interface LayoutOptions {
  width: number;
  height: number;
  /** Horizontal distance from the anchor to the label's near edge. */
  reach?: number;
  /** How far above the anchor the label sits before relaxation. */
  lift?: number;
  gap?: number;
  margin?: number;
  iterations?: number;
}

export function layoutCallouts(items: CalloutInput[], opts: LayoutOptions, out: CalloutBox[] = []): CalloutBox[] {
  const reach = opts.reach ?? 34;
  const lift = opts.lift ?? 26;
  const gap = opts.gap ?? 6;
  const margin = opts.margin ?? 12;
  const iterations = opts.iterations ?? 24;

  out.length = items.length;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const side: -1 | 1 = it.ax < it.cx ? -1 : 1;
    const x = side < 0 ? it.ax - reach - it.w : it.ax + reach;
    const y = it.ay - lift - it.h / 2;
    const box = out[i] ?? { x: 0, y: 0, side: 1 };
    box.x = x;
    box.y = y;
    box.side = side;
    out[i] = box;
  }

  for (let k = 0; k < iterations; k++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      if (!items[i].visible) continue;
      for (let j = i + 1; j < items.length; j++) {
        if (!items[j].visible) continue;
        const a = out[i];
        const b = out[j];
        const ox = Math.min(a.x + items[i].w, b.x + items[j].w) - Math.max(a.x, b.x);
        if (ox <= -gap) continue;
        const oy = Math.min(a.y + items[i].h, b.y + items[j].h) + gap - Math.max(a.y, b.y);
        if (oy <= 0) continue;
        // push the pair apart vertically, keeping their order
        const push = oy / 2 + 0.01;
        if (a.y <= b.y) {
          a.y -= push;
          b.y += push;
        } else {
          a.y += push;
          b.y -= push;
        }
        moved = true;
      }
    }
    for (let i = 0; i < items.length; i++) {
      const b = out[i];
      const it = items[i];
      b.x = Math.min(Math.max(b.x, margin), opts.width - margin - it.w);
      b.y = Math.min(Math.max(b.y, margin), opts.height - margin - it.h);
    }
    if (!moved) break;
  }
  return out;
}
