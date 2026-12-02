import { describe, expect, it } from "vitest";
import { formatNumber, isCountable, leadingNumber, meterFrame, parseMeter } from "./meter-format";

const frame = (display: string, t: number, from?: number) => meterFrame(display, parseMeter(display), t, from);

describe("parseMeter", () => {
  it("reads decimals and grouping", () => {
    expect(parseMeter("369.7")).toEqual([{ kind: "number", value: 369.7, decimals: 1, grouped: false }]);
    expect(parseMeter("54,753")).toEqual([{ kind: "number", value: 54753, decimals: 0, grouped: true }]);
    expect(parseMeter("0.03")).toEqual([{ kind: "number", value: 0.03, decimals: 2, grouped: false }]);
  });

  it("keeps text between and around numbers", () => {
    expect(parseMeter("2–4").map((t) => t.kind)).toEqual(["number", "text", "number"]);
    expect(parseMeter("1.4M")).toEqual([
      { kind: "number", value: 1.4, decimals: 1, grouped: false },
      { kind: "text", text: "M" },
    ]);
    expect(parseMeter("645+").at(-1)).toEqual({ kind: "text", text: "+" });
    expect(parseMeter("30/30/40").filter((t) => t.kind === "number")).toHaveLength(3);
  });
});

describe("meterFrame", () => {
  const values = ["369.7", "37.0", "54,753", "2–4", "0–100", "1.4M", "645+", "30/30/40", "17/17", "0.08", "100+", "24"];

  it("lands exactly on the content string", () => {
    for (const v of values) expect(frame(v, 1)).toBe(v);
    for (const v of values) expect(frame(v, 1.5)).toBe(v);
  });

  it("starts from zero with the final string's shape", () => {
    expect(frame("369.7", 0)).toBe("0.0");
    expect(frame("54,753", 0)).toBe("0");
    expect(frame("2–4", 0)).toBe("0–0");
    expect(frame("1.4M", 0)).toBe("0.0M");
  });

  it("counts from a given start for the first number", () => {
    expect(frame("369.7", 0, 963.6)).toBe("963.6");
    expect(frame("37.0", 0.5, 96.4)).toBe("66.7");
  });

  it("counts the passed side of a ratio against a fixed total", () => {
    expect(frame("17/17", 0)).toBe("0/17");
    expect(frame("17/17", 0.5)).toBe("9/17");
    expect(frame("30/30/40", 0)).toBe("0/0/0");
  });

  it("interpolates and groups", () => {
    expect(frame("54,753", 0.5)).toBe("27,377");
    expect(frame("0–100", 0.25)).toBe("0–25");
  });
});

describe("helpers", () => {
  it("formats without locale", () => {
    expect(formatNumber(1234567.891, 2, true)).toBe("1,234,567.89");
    expect(formatNumber(-0.001, 1, false)).toBe("0.0");
    expect(formatNumber(-12.5, 1, false)).toBe("-12.5");
  });

  it("skips values that would read false mid-count", () => {
    expect(isCountable("<3")).toBe(false);
    expect(isCountable("<5")).toBe(false);
    expect(isCountable("95")).toBe(true);
    expect(isCountable("0–1")).toBe(true);
    expect(isCountable("SAFE")).toBe(false);
  });

  it("finds the leading number in a context line", () => {
    expect(leadingNumber("963.6 ms with the old text packet")).toBe(963.6);
    expect(leadingNumber("96.4% with the text packet")).toBe(96.4);
    expect(leadingNumber("5 subjects at rest")).toBe(5);
    expect(leadingNumber("covering every threshold")).toBeUndefined();
    expect(leadingNumber(undefined)).toBeUndefined();
  });
});
