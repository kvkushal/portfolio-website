import { describe, expect, it } from "vitest";
import { CHAPTER_IDS } from "@/content/types";
import { FULL_SECTION_VH } from "@/features/home/layout";
import { railParam } from "@/features/scene/rail/path";
import { airAmount, arcAt, CameraFollower, chapterIndex, railS, STOP_ARC } from "../camera";

describe("camera model", () => {
  it("railS() agrees with the scene's railParam() everywhere", () => {
    for (let k = 0; k < CHAPTER_IDS.length; k++) {
      for (let p = 0; p <= 1.0001; p += 0.01) {
        expect(railS(k, p)).toBeCloseTo(railParam(k, p), 9);
      }
    }
  });

  it("arc length grows along the rail and is continuous", () => {
    for (let i = 1; i < STOP_ARC.length; i++) expect(STOP_ARC[i]).toBeGreaterThanOrEqual(STOP_ARC[i - 1]);
    for (let s = 0; s < STOP_ARC.length - 1; s += 0.05) {
      expect(Math.abs(arcAt(s + 1e-6) - arcAt(s))).toBeLessThan(1e-3);
    }
  });

  it("the camera holds still mid-chapter, so the air is silent there", () => {
    const f = new CameraFollower();
    const i = chapterIndex("g2p");
    let speed = 0;
    // scroll through the middle of the chapter, where the rig holds its shot
    for (let p = 0.3; p <= 0.7; p += 0.01) speed = f.step(arcAt(railS(i, p)), 1 / 30);
    expect(airAmount(speed)).toBe(0);
  });

  /** Scroll the home rail at `vhPerS`, returning the air amount per frame and the chapter it was in. */
  function scroll(vhPerS: number, from: number, to: number): { chapter: string; air: number }[] {
    const spans = CHAPTER_IDS.filter((c) => c !== "boot").map((c) => ({ c, h: FULL_SECTION_VH[c] ?? 100 }));
    const f = new CameraFollower();
    const out: { chapter: string; air: number }[] = [];
    const at = (y: number) => {
      const line = y + 50; // the reference line, mid-viewport
      let top = 0;
      for (const s of spans) {
        if (line < top + s.h) return { c: s.c, p: (line - top) / s.h };
        top += s.h;
      }
      return { c: spans[spans.length - 1].c, p: 1 };
    };
    const dt = 1 / 30;
    for (let y = from; ; y = Math.min(to, y + vhPerS * dt)) {
      const { c, p } = at(y);
      out.push({ chapter: c, air: airAmount(f.step(arcAt(railS(chapterIndex(c), p)), dt)) });
      if (y >= to) break;
    }
    // then rest for two seconds where it stopped
    const end = at(to);
    for (let n = 0; n < 60; n++) out.push({ chapter: end.c, air: airAmount(f.step(arcAt(railS(chapterIndex(end.c), end.p)), dt)) });
    return out;
  }

  it("a steady scroll between chapters moves real air, and it stops fully at rest", () => {
    // hero (150vh) and about (100vh) lead into experience; scroll from mid-hero to mid-experience at 80 vh/s
    const frames = scroll(80, 25, 250);
    const peak = Math.max(...frames.map((x) => x.air));
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(1);
    expect(frames[frames.length - 1].air).toBe(0);
  });

  it("a slow scroll is quieter than a fling", () => {
    const slow = Math.max(...scroll(40, 25, 250).map((x) => x.air));
    const fast = Math.max(...scroll(320, 25, 250).map((x) => x.air));
    expect(fast).toBeGreaterThan(slow);
    // A fling comes close to full air; the exact peak moves with the shot geometry.
    expect(fast).toBeGreaterThan(0.9);
  });
});
