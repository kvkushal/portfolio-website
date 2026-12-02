import { describe, expect, it } from "vitest";
import { experience } from "@/content/experience";
import { profile } from "@/content/profile";
import { datePosition, monthEnd, monthNumber, monthStart, parsePeriodLabel, yearCells } from "./stints";

describe("stint chart scale", () => {
  it("spans five years, 2023 to 2027", () => {
    const cells = yearCells();
    expect(cells.map((c) => c.year)).toEqual([2023, 2024, 2025, 2026, 2027]);
    expect(cells[0].start).toBe(0);
    expect(cells[4].end).toBe(1);
    for (const c of cells) expect(c.end - c.start).toBeCloseTo(0.2);
  });

  it("places months on a 60-month axis", () => {
    expect(monthStart("2023-01")).toBe(0);
    expect(monthEnd("2027-12")).toBe(1);
    expect(monthStart("2026-01")).toBeCloseTo(36 / 60);
    expect(monthEnd("2026-06")).toBeCloseTo(42 / 60);
  });

  it("puts the two internships back to back", () => {
    const samsung = experience.find((e) => e.id === "samsung");
    const amazon = experience.find((e) => e.id === "amazon");
    expect(samsung && amazon).toBeTruthy();
    if (!samsung || !amazon) return;
    expect(monthEnd(samsung.end)).toBeCloseTo(monthStart(amazon.start));
    expect(monthNumber(amazon.start) - monthNumber(samsung.start)).toBe(6);
  });

  it("clamps dates outside the chart", () => {
    expect(datePosition(new Date(2020, 0, 1))).toBe(0);
    expect(datePosition(new Date(2031, 0, 1))).toBe(1);
    expect(datePosition(new Date(2026, 11, 1))).toBeCloseTo(47 / 60);
  });

  it("rejects malformed months", () => {
    expect(() => monthNumber("2026-13")).toThrow();
    expect(() => monthNumber("Jul 2026")).toThrow();
  });
});

describe("parsePeriodLabel", () => {
  it("reads the content labels it is used on", () => {
    expect(parsePeriodLabel(profile.education.periodLabel)).toEqual({ start: "2023-10", end: null });
    const dsync = profile.leadership.find((l) => l.org.startsWith("DSync"));
    expect(dsync && parsePeriodLabel(dsync.periodLabel)).toEqual({ start: "2025-09", end: "2026-10" });
  });

  it("returns null for other shapes", () => {
    expect(parsePeriodLabel("Dec 2023 and Sep 2025")).toBeNull();
    expect(parsePeriodLabel("May 2025")).toBeNull();
  });
});
