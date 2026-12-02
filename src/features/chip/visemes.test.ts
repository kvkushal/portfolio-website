import { describe, expect, it } from "vitest";
import { textToVisemes, visemeDuration } from "./visemes";

describe("textToVisemes", () => {
  it("returns nothing for empty or silent text", () => {
    expect(textToVisemes("")).toEqual([]);
    expect(textToVisemes("   ")).toEqual([]);
    expect(textToVisemes("\"'")).toEqual([]);
  });

  it("maps letters to mouth shapes and ends with a closed mouth", () => {
    const cues = textToVisemes("Box, box.");
    expect(cues[0].viseme).toBe("mbp");
    expect(cues.map((c) => c.viseme)).toContain("o");
    expect(cues.at(-1)?.viseme).toBe("rest");
  });

  it("pauses at punctuation", () => {
    const cues = textToVisemes("Copy, Kushal.");
    const rests = cues.filter((c) => c.viseme === "rest").map((c) => c.ms);
    expect(Math.max(...rests)).toBeGreaterThanOrEqual(300);
    expect(rests.some((ms) => ms >= 180 && ms < 300)).toBe(true);
  });

  it("never repeats the same shape twice in a row", () => {
    const cues = textToVisemes("Moooo. Bubble wrap? Seeee!");
    for (let i = 1; i < cues.length; i++) expect(cues[i].viseme).not.toBe(cues[i - 1].viseme);
  });

  it("speaks digits and decimal points", () => {
    const cues = textToVisemes("369.7");
    const shapes = cues.map((c) => c.viseme);
    // three (l e), six (e), nine (l a), point (mbp o l), seven (e fv)
    expect(shapes.slice(0, 4)).toEqual(["l", "e", "l", "a"]);
    expect(shapes).toContain("mbp");
    expect(shapes).toContain("fv");
  });

  it("runs at roughly speaking speed", () => {
    const text = "The 62-byte binary packet cut LoRa airtime from 963.6 ms to 369.7 ms.";
    const ms = visemeDuration(textToVisemes(text));
    expect(ms).toBeGreaterThan(text.length * 35);
    expect(ms).toBeLessThan(text.length * 110);
  });

  it("honours the rate option", () => {
    const text = "Chip answers in the third person.";
    const normal = visemeDuration(textToVisemes(text));
    const fast = visemeDuration(textToVisemes(text, { rate: 2 }));
    expect(fast).toBeLessThan(normal * 0.65);
  });

  it("caps long text with maxMs and still ends closed", () => {
    const long = "HALO sends a 62-byte packet every second. ".repeat(20);
    const cues = textToVisemes(long, { maxMs: 4000 });
    expect(visemeDuration(cues)).toBeLessThanOrEqual(4000 + 200);
    expect(cues.at(-1)?.viseme).toBe("rest");
  });

  it("handles accents and other scripts without throwing", () => {
    expect(textToVisemes("café").map((c) => c.viseme)).toContain("e");
    expect(textToVisemes("कुशल").length).toBeGreaterThan(1);
  });
});
