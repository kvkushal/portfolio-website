import { describe, expect, it } from "vitest";
import {
  brownNoise,
  ceilingCurve,
  dbToGain,
  gainToDb,
  hannCurve,
  harmonics,
  makeLoopable,
  mulberry32,
  normalizeRms,
  pinkNoise,
  pitch,
  rmsOf,
  roomImpulse,
  whiteNoise,
} from "../dsp";
import { CEILING, CEILING_KNEE } from "../mixer";

describe("dsp", () => {
  it("dB conversions round-trip", () => {
    expect(gainToDb(dbToGain(-33))).toBeCloseTo(-33, 9);
    expect(dbToGain(-6.0206)).toBeCloseTo(0.5, 4);
  });

  it("noise is seeded: same seed, same samples", () => {
    expect(whiteNoise(64, 7)).toEqual(whiteNoise(64, 7));
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });

  it("noise colours normalise to the asked RMS", () => {
    for (const n of [whiteNoise(48000, 1), pinkNoise(48000, 2), brownNoise(48000, 3)]) {
      expect(rmsOf(normalizeRms(n, 0.5))).toBeCloseTo(0.5, 6);
    }
  });

  it("brown noise has no DC", () => {
    const b = brownNoise(48000 * 4, 9);
    let sum = 0;
    for (const x of b) sum += x;
    expect(Math.abs(sum / b.length) / rmsOf(b)).toBeLessThan(0.05);
  });

  it("a loopable buffer runs from its last sample into its first without a step", () => {
    const raw = brownNoise(48000 + 4800, 5);
    const loop = makeLoopable(normalizeRms(raw, 0.5), 4800);
    expect(loop.length).toBe(48000);
    const seam = Math.abs(loop[loop.length - 1] - loop[0]);
    let typical = 0;
    for (let i = 1; i < loop.length; i++) typical = Math.max(typical, Math.abs(loop[i] - loop[i - 1]));
    expect(seam).toBeLessThanOrEqual(typical);
  });

  it("the Hann envelope starts and ends at exactly 0", () => {
    const h = hannCurve(128);
    expect(h[0]).toBe(0);
    expect(h[127]).toBeCloseTo(0, 12);
    expect(Math.max(...h)).toBeCloseTo(1, 3);
  });

  it("the ceiling is exactly linear below its knee and never reaches -6.02 dBFS", () => {
    const c = ceilingCurve(4097, CEILING_KNEE, CEILING);
    let max = 0;
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      if (Math.abs(x) <= CEILING_KNEE) expect(c[i]).toBeCloseTo(x, 6);
      max = Math.max(max, Math.abs(c[i]));
      if (i > 0) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]);
    }
    expect(max).toBeLessThan(CEILING);
    expect(gainToDb(max)).toBeLessThan(-6.02);
  });

  it("the room impulse has unit energy per channel and fades to 0", () => {
    const [l, r] = roomImpulse(48000, { seconds: 0.62, rt60: 0.5, predelay: 0.004, early: [[0.006, 0.5]], damping: 0.75, seed: 1 });
    for (const ch of [l, r]) {
      let e = 0;
      for (const x of ch) e += x * x;
      expect(e).toBeCloseTo(1, 1);
      expect(Math.abs(ch[ch.length - 1])).toBe(0);
      expect(Math.abs(ch[0])).toBe(0);
    }
  });

  it("the tuning is A = 433 Hz", () => {
    expect(pitch(0)).toBe(433);
    expect(pitch(12)).toBeCloseTo(866, 9);
    expect(pitch(24)).toBeCloseTo(1732, 9);
  });

  it("mains hum is strongest at 100 Hz (twice the 50 Hz line)", () => {
    const h = harmonics("mains");
    expect(h[2]).toBe(Math.max(...h));
    expect(h[1]).toBeGreaterThan(0);
  });
});
