import { describe, expect, it } from "vitest";
import { BOOT_DURATION } from "@/features/scene/boot";
import { CHIP_BOUNCES_S, CHIP_LAND_S, STRIKE_ONSETS_MS, chipContacts } from "../timings";

describe("timings borrowed from the visuals", () => {
  it("Chip's board meets the desk, then bounces twice", () => {
    const c = chipContacts();
    expect(c.length).toBeGreaterThanOrEqual(2);
    expect(CHIP_LAND_S).toBeGreaterThan(0.2);
    expect(CHIP_LAND_S).toBeLessThan(0.8);
    expect(CHIP_BOUNCES_S.length).toBeGreaterThan(0);
    for (const b of CHIP_BOUNCES_S) {
      expect(b).toBeGreaterThan(0);
      expect(b).toBeLessThan(0.3);
    }
  });

  it("light strikes are sorted, inside the boot and not on top of each other", () => {
    expect(STRIKE_ONSETS_MS.length).toBeGreaterThan(7);
    for (let i = 1; i < STRIKE_ONSETS_MS.length; i++) expect(STRIKE_ONSETS_MS[i] - STRIKE_ONSETS_MS[i - 1]).toBeGreaterThanOrEqual(10);
    expect(STRIKE_ONSETS_MS[STRIKE_ONSETS_MS.length - 1]).toBeLessThan(BOOT_DURATION * 1000);
  });
});
