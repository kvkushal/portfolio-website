import { describe, expect, it } from "vitest";
import {
  ALERT_FRAME,
  FACES,
  FACE_LABELS,
  FACE_NAMES,
  GRID,
  LED_COUNT,
  OPEN_CALM,
  VISEMES,
  composeFace,
  parseFrame,
  rotateFrame,
  type Frame,
} from "./faces";

const lit = (f: Frame) => Array.from(f).filter((v) => v > 0.15).length;
const at = (f: Frame, r: number, c: number) => f[r * GRID + c];

/** Print a frame as art, for readable failures. */
const art = (f: Frame) =>
  Array.from({ length: GRID }, (_, r) =>
    Array.from({ length: GRID }, (_, c) => {
      const v = at(f, r, c);
      return v > 0.75 ? "#" : v > 0.4 ? "o" : v > 0.1 ? "-" : ".";
    }).join(""),
  ).join("\n");

describe("faces", () => {
  it("defines every face as a valid 8×8 frame with a label", () => {
    for (const name of FACE_NAMES) {
      const f = FACES[name];
      expect(f).toHaveLength(LED_COUNT);
      for (const v of f) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(lit(f), name).toBeGreaterThan(0);
      expect(FACE_LABELS[name]).toBeTruthy();
    }
  });

  it("draws the neutral face with 2×2 eyes and a dim mouth", () => {
    expect(art(FACES.neutral)).toBe(
      ["........", "........", ".##..##.", ".##..##.", "........", "........", "...oo...", "........"].join("\n"),
    );
  });

  it("keeps every face distinct", () => {
    const seen = new Map<string, string>();
    for (const name of FACE_NAMES) {
      const key = Array.from(FACES[name], (v) => v.toFixed(2)).join(",");
      expect(seen.get(key), `${name} duplicates ${seen.get(key)}`).toBeUndefined();
      seen.set(key, name);
    }
  });

  it("has at least five talking mouth shapes", () => {
    expect(VISEMES.length).toBeGreaterThanOrEqual(5);
    expect(FACE_NAMES.filter((n) => n.startsWith("talk-")).length).toBeGreaterThanOrEqual(5);
  });

  it("moves the eyes one LED per gaze step", () => {
    expect(at(FACES["look-left"], 2, 0)).toBe(1);
    expect(at(FACES["look-left"], 2, 2)).toBe(0);
    expect(at(FACES["look-right"], 2, 3)).toBe(1);
    expect(at(FACES["look-up"], 1, 1)).toBe(1);
    expect(at(FACES["look-down"], 4, 6)).toBe(1);
  });

  it("blends neighbouring LEDs for a half-step gaze", () => {
    const f = composeFace({ eyes: { shape: "pill", x: 0.5, y: 0, open: OPEN_CALM } });
    expect(at(f, 2, 1)).toBeCloseTo(0.5);
    expect(at(f, 2, 2)).toBeCloseTo(1);
    expect(at(f, 2, 3)).toBeCloseTo(0.5);
    // Total light is conserved while moving.
    const total = (fr: Frame) => Array.from(fr).reduce((a, b) => a + b, 0);
    expect(total(f)).toBeCloseTo(total(FACES.neutral) - 2 * 0.55, 5);
  });

  it("closes the eyes to a dim lid line when blinking", () => {
    const closed = FACES["blink-closed"];
    expect(at(closed, 2, 1)).toBe(0);
    expect(at(closed, 3, 1)).toBeGreaterThan(0.2);
    expect(at(closed, 3, 1)).toBeLessThan(0.5);
  });

  it("draws the alert mark", () => {
    expect(at(ALERT_FRAME, 0, 3)).toBe(1);
    expect(at(ALERT_FRAME, 5, 3)).toBe(0);
    expect(at(ALERT_FRAME, 6, 4)).toBe(1);
  });

  it("rotates frames by quarter turns", () => {
    const f = parseFrame(`
      #.......
      ........
      ........
      ........
      ........
      ........
      ........
      .......o
    `);
    const cw = rotateFrame(f, 1);
    expect(at(cw, 0, 7)).toBe(1);
    expect(at(cw, 7, 0)).toBeCloseTo(0.55);
    const back = rotateFrame(cw, -1);
    expect(Array.from(back)).toEqual(Array.from(f));
  });

  it("rejects malformed art", () => {
    expect(() => parseFrame("#######")).toThrow();
    expect(() => parseFrame(Array(8).fill("#######x").join("\n"))).toThrow();
  });
});
