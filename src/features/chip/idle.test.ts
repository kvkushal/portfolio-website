import { describe, expect, it } from "vitest";
import {
  BLINK_MS,
  BODY_IDLES,
  IDLE_DURATION_MS,
  IDLE_KINDS,
  blinkCurve,
  bobCurve,
  createShuffleBag,
  leanCurve,
  nextBlinkDelay,
  nextIdleDelay,
  shimmerPhase,
} from "./idle";

/** Small deterministic PRNG (mulberry32) so the tests are repeatable. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("idle variations", () => {
  it("has at least six", () => {
    expect(IDLE_KINDS.length).toBeGreaterThanOrEqual(6);
    for (const kind of IDLE_KINDS) expect(IDLE_DURATION_MS[kind]).toBeGreaterThan(0);
  });

  it("never plays the same idle twice in a row", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const bag = createShuffleBag(IDLE_KINDS, rng(seed));
      let last: string | undefined;
      for (let i = 0; i < 400; i++) {
        const next = bag.next();
        expect(next).toBeDefined();
        expect(next).not.toBe(last);
        last = next;
      }
    }
  });

  it("plays every idle once per round", () => {
    const bag = createShuffleBag(IDLE_KINDS, rng(7));
    for (let round = 0; round < 10; round++) {
      const seen = new Set(Array.from({ length: IDLE_KINDS.length }, () => bag.next()));
      expect(seen.size).toBe(IDLE_KINDS.length);
    }
  });

  it("skips filtered idles, for example body moves while the radio is open", () => {
    const bag = createShuffleBag(IDLE_KINDS, rng(3));
    for (let i = 0; i < 100; i++) {
      const next = bag.next((k) => !BODY_IDLES.has(k));
      expect(next && BODY_IDLES.has(next)).toBe(false);
    }
  });

  it("returns undefined when nothing is allowed", () => {
    const bag = createShuffleBag(IDLE_KINDS, rng(3));
    expect(bag.next(() => false)).toBeUndefined();
  });

  it("spaces idles and blinks at natural intervals", () => {
    const r = rng(11);
    for (let i = 0; i < 200; i++) {
      const idle = nextIdleDelay(r);
      const blink = nextBlinkDelay(r);
      expect(idle).toBeGreaterThanOrEqual(4000);
      expect(idle).toBeLessThanOrEqual(9500);
      expect(blink).toBeGreaterThanOrEqual(2500);
      expect(blink).toBeLessThanOrEqual(6500);
    }
  });
});

describe("motion curves", () => {
  it("blinks shut and open again", () => {
    expect(blinkCurve(0)).toBe(1);
    expect(blinkCurve(65)).toBe(0);
    expect(blinkCurve(BLINK_MS)).toBe(1);
    expect(blinkCurve(120)).toBeGreaterThan(0);
    expect(blinkCurve(120)).toBeLessThan(1);
  });

  it("keeps the bob small and returns to rest", () => {
    let min = 0;
    for (let ms = 0; ms <= IDLE_DURATION_MS.bob; ms += 10) min = Math.min(min, bobCurve(ms));
    expect(min).toBeLessThan(-0.8);
    expect(min).toBeGreaterThan(-1.5);
    expect(bobCurve(IDLE_DURATION_MS.bob)).toBe(0);
  });

  it("eases the lean in and out", () => {
    expect(leanCurve(0)).toBe(0);
    expect(leanCurve(IDLE_DURATION_MS.lean / 2)).toBe(1);
    expect(leanCurve(IDLE_DURATION_MS.lean)).toBe(0);
  });

  it("sweeps the shimmer across the face once", () => {
    expect(shimmerPhase(0)).toBeCloseTo(-0.3);
    expect(shimmerPhase(IDLE_DURATION_MS.shimmer - 1)).toBeGreaterThan(1.2);
    expect(shimmerPhase(IDLE_DURATION_MS.shimmer)).toBeNull();
  });
});
