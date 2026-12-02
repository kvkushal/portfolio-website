import { describe, expect, it } from "vitest";
import { BOOT_DURATION, TUBE_COUNT, WAKE_END, lampLevel, lightLevel, tubeLevel, wakeLevel } from "./boot";

const tubes = Array.from({ length: TUBE_COUNT }, (_, i) => i);

describe("boot light sequence", () => {
  it("is dark before boot and fully lit by the end of it", () => {
    for (const i of tubes) {
      expect(tubeLevel(i, 0)).toBe(0);
      expect(tubeLevel(i, BOOT_DURATION)).toBe(1);
    }
    expect(lightLevel(0)).toBe(0);
    expect(lightLevel(BOOT_DURATION)).toBe(1);
    expect(lampLevel(BOOT_DURATION)).toBe(1);
  });

  it("flickers: some tube goes dark again after its first strike", () => {
    const flickers = tubes.some((i) => {
      let seenOn = false;
      for (let t = 0; t < BOOT_DURATION; t += 0.005) {
        const v = tubeLevel(i, t);
        if (v > 0) seenOn = true;
        else if (seenOn) return true;
      }
      return false;
    });
    expect(flickers).toBe(true);
  });

  it("only fades under reduced motion", () => {
    for (const i of tubes) {
      let prev = 0;
      for (let t = 0; t <= 1; t += 0.01) {
        const v = tubeLevel(i, t, true);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });

  it("wakes the monitors after the lights", () => {
    expect(wakeLevel(0.5)).toBe(0);
    expect(wakeLevel(WAKE_END)).toBe(1);
    expect(wakeLevel(WAKE_END - 0.3)).toBeGreaterThan(0);
  });
});
