import { describe, expect, it } from "vitest";
import { noiseFor, signalGlyphs } from "./signal-glyphs";

describe("signalGlyphs", () => {
  it("weights the text's own characters", () => {
    const g = signalGlyphs("HALO");
    expect(g.slice(0, 16)).toBe("HALOHALOHALOHALO");
    const share = [...g].filter((ch) => "HALO".includes(ch)).length / g.length;
    expect(share).toBeGreaterThan(0.4);
  });

  it("stays in the text's alphabets", () => {
    const upper = signalGlyphs("HALO");
    expect(upper).toMatch(/^[A-Z]+$/);
    expect(new Set(upper).size).toBe(26);
    expect(signalGlyphs("P1")).toMatch(/^[A-Z0-9]+$/);
    expect(signalGlyphs("box")).toMatch(/^[a-z]+$/);
  });

  it("drops whitespace and keeps punctuation the text already has", () => {
    const g = signalGlyphs("Box, box.");
    expect(g).not.toMatch(/\s/);
    expect(g).toContain(",");
    expect(g).toContain(".");
  });
});

describe("noiseFor", () => {
  it("keeps length and spaces", () => {
    const n = noiseFor("Kushal KV", "XYZ", () => 0.5);
    expect(n).toHaveLength("Kushal KV".length);
    expect(n[6]).toBe(" ");
    expect(n.replace(" ", "")).toMatch(/^[XYZ]+$/);
  });

  it("returns the text when there are no glyphs", () => {
    expect(noiseFor("HALO", "")).toBe("HALO");
  });
});
