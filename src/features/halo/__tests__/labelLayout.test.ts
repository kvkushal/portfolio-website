import { describe, expect, it } from "vitest";
import { layoutCallouts, type CalloutInput } from "../labelLayout";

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
});
