import { describe, expect, it } from "vitest";
import { layoutCallouts, segmentHitsRect, type CalloutBox, type CalloutInput } from "../labelLayout";

function overlaps(a: { x: number; y: number }, aw: number, ah: number, b: { x: number; y: number }, bw: number, bh: number) {
  return a.x < b.x + bw && b.x < a.x + aw && a.y < b.y + bh && b.y < a.y + ah;
}

describe("layoutCallouts", () => {
  it("puts labels on the outside of their node", () => {
    const items: CalloutInput[] = [
      { ax: 300, ay: 400, cx: 500, w: 120, h: 30, visible: true },
      { ax: 700, ay: 400, cx: 500, w: 120, h: 30, visible: true },
    ];
    const out = layoutCallouts(items, { width: 1440, height: 900 });
    expect(out[0].side).toBe(-1);
    expect(out[0].x + items[0].w).toBeLessThanOrEqual(items[0].ax);
    expect(out[1].side).toBe(1);
    expect(out[1].x).toBeGreaterThanOrEqual(items[1].ax);
  });

  it("separates crowded labels and keeps them on screen", () => {
    const items: CalloutInput[] = Array.from({ length: 8 }, (_, i) => ({
      ax: 620 + (i % 2) * 6,
      ay: 300 + i * 4,
      cx: 500,
      w: 150,
      h: 34,
      visible: true,
    }));
    const out = layoutCallouts(items, { width: 1440, height: 900 });
    for (let i = 0; i < items.length; i++) {
      expect(out[i].x).toBeGreaterThanOrEqual(12);
      expect(out[i].y).toBeGreaterThanOrEqual(12);
      expect(out[i].y + items[i].h).toBeLessThanOrEqual(900 - 12);
      for (let j = i + 1; j < items.length; j++) {
        expect(overlaps(out[i], items[i].w, items[i].h, out[j], items[j].w, items[j].h)).toBe(false);
      }
    }
  });

  it("ignores hidden labels when resolving overlaps", () => {
    const items: CalloutInput[] = [
      { ax: 700, ay: 400, cx: 500, w: 150, h: 34, visible: true },
      { ax: 700, ay: 400, cx: 500, w: 150, h: 34, visible: false },
    ];
    const out = layoutCallouts(items, { width: 1440, height: 900 });
    expect(out[0].y).toBeCloseTo(400 - 26 - 17);
  });

  it("never lets shown labels overlap, and the low-rank ones give way first", () => {
    // 12 labels around one node in a tight band: not all of them can fit
    const items: CalloutInput[] = Array.from({ length: 12 }, (_, i) => ({
      ax: 700 + (i % 3) * 10,
      ay: 200 + i * 3,
      cx: 700,
      w: 170,
      h: 36,
      visible: true,
      rank: i < 4 ? 1 : 0,
    }));
    const out = layoutCallouts(items, { width: 1440, height: 900, range: 60 });
    const shown = out.map((b, i) => [b, i] as const).filter(([b]) => !b.hidden);
    for (const [a, i] of shown) {
      for (const [b, j] of shown) {
        if (i < j) expect(overlaps(a, items[i].w, items[i].h, b, items[j].w, items[j].h)).toBe(false);
      }
    }
    const hiddenRanks = out.map((b, i) => (b.hidden ? items[i].rank : null)).filter((r) => r !== null);
    expect(hiddenRanks.length).toBeGreaterThan(0);
    // every rank-0 label is placed before any rank-1 label gets a spot
    if (hiddenRanks.includes(0)) expect(out.every((b, i) => items[i].rank === 0 || b.hidden)).toBe(true);
  });

  it("keeps labels and their leaders off the overlay panels", () => {
    // a tall panel just right of the anchors: no room on that side within reach
    const panel = { x: 600, y: 60, w: 400, h: 600 };
    const items: CalloutInput[] = [
      { ax: 560, ay: 330, cx: 500, w: 150, h: 34, visible: true },
      { ax: 560, ay: 360, cx: 500, w: 150, h: 34, visible: true },
    ];
    const out = layoutCallouts(items, { width: 1440, height: 900, obstacles: [panel] });
    for (let i = 0; i < items.length; i++) {
      const b = out[i];
      expect(b.hidden).toBe(false);
      expect(overlaps(b, items[i].w, items[i].h, panel, panel.w, panel.h)).toBe(false);
      const lx = b.side < 0 ? b.x + items[i].w + 4 : b.x - 4;
      expect(segmentHitsRect(items[i].ax, items[i].ay, lx, b.y + items[i].h / 2, panel)).toBe(false);
    }
    // the panel blocks their preferred (right) side, so they flip to the left of their anchors
    expect(out.every((b) => b.side === -1)).toBe(true);
  });

  it("keeps a label where it was when nothing changes", () => {
    const items: CalloutInput[] = Array.from({ length: 6 }, (_, i) => ({ ax: 640 + i * 4, ay: 300 + i * 6, cx: 500, w: 150, h: 34, visible: true }));
    const first = layoutCallouts(items, { width: 1440, height: 900 }).map((b) => ({ ...b }));
    const boxes: CalloutBox[] = first.map((b) => ({ ...b }));
    const again = layoutCallouts(items, { width: 1440, height: 900 }, boxes);
    for (let i = 0; i < items.length; i++) {
      expect(again[i].x).toBe(first[i].x);
      expect(again[i].y).toBe(first[i].y);
      expect(again[i].side).toBe(first[i].side);
    }
  });
});
