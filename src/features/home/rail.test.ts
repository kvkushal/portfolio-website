import { describe, expect, it } from "vitest";
import { pinnedRange, readRail, type RailSpan } from "./rail";

// Viewport 1000 px tall; heights as on the full tier (150vh hero, 260vh HALO, 220vh G2P).
const spans: RailSpan[] = [
  { id: "boot", top: 0, height: 0 },
  { id: "hero", top: 0, height: 1500 },
  { id: "halo", top: 1500, height: 2600 },
  { id: "g2p", top: 4100, height: 2200 },
];
const VH = 1000;
const END = 5300; // 6300 tall, minus one viewport

describe("readRail", () => {
  it("never selects the zero-height boot section", () => {
    const r = readRail(spans, 0, VH, END);
    expect(r?.chapter).toBe("hero");
    expect(r?.chapterProgress).toBeCloseTo(500 / 1500);
    expect(r?.railProgress).toBe(0);
  });

  it("switches chapter when a section top crosses the middle of the viewport", () => {
    expect(readRail(spans, 999, VH, END)?.chapter).toBe("hero");
    const r = readRail(spans, 1000, VH, END);
    expect(r?.chapter).toBe("halo");
    expect(r?.chapterProgress).toBe(0);
  });

  it("is continuous across a boundary", () => {
    const before = readRail(spans, 3599.9, VH, END);
    const after = readRail(spans, 3600, VH, END);
    expect(before?.chapter).toBe("halo");
    expect(before?.chapterProgress).toBeCloseTo(1, 3);
    expect(after?.chapter).toBe("g2p");
    expect(after?.chapterProgress).toBe(0);
  });

  it("clamps past the last section and reports rail progress", () => {
    const r = readRail(spans, END, VH, END);
    expect(r?.chapter).toBe("g2p");
    expect(r?.railProgress).toBe(1);
    expect(readRail(spans, 99_999, VH, END)?.chapterProgress).toBe(1);
  });

  it("falls back to the first section above the rail and handles empty input", () => {
    const offset = spans.map((s) => ({ ...s, top: s.top + 4000 }));
    expect(readRail(offset, 0, VH, END)).toEqual({ chapter: "hero", chapterProgress: 0, railProgress: 0 });
    expect(readRail([], 0, VH, END)).toBeNull();
    expect(readRail(spans, 100, VH, 0)?.railProgress).toBe(0);
  });
});

describe("pinnedRange", () => {
  it("matches the sticky overlay of a 220vh section", () => {
    const [a, b] = pinnedRange(220);
    expect(a).toBeCloseTo(50 / 220);
    expect(b).toBeCloseTo(170 / 220);
  });

  it("collapses to a point when the section is one viewport or less", () => {
    expect(pinnedRange(100)).toEqual([0.5, 0.5]);
  });
});
