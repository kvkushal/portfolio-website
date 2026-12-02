import { describe, expect, it } from "vitest";
import { CHAPTER_IDS } from "@/content/types";
import { ROOM_MAX, ROOM_MIN } from "../config";
import { TRANSITION } from "./path";
import { BEATS, RAIL, SHOTS, STOPS, VIAS, type Shot, type Vec3 } from "./shots";

function inRoom(p: Vec3, margin = 0.15): boolean {
  return p.every((v, i) => v > ROOM_MIN[i] + margin && v < ROOM_MAX[i] - margin);
}

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const ALL: [string, Shot][] = [
  ...CHAPTER_IDS.map((id) => [id, SHOTS[id]] as [string, Shot]),
  ...CHAPTER_IDS.flatMap((id) => (BEATS[id] ?? []).map((b, i) => [`${id} beat ${i + 1}`, b] as [string, Shot])),
];

describe("SHOTS", () => {
  it("has one shot per chapter, in chapter order", () => {
    expect(Object.keys(SHOTS).sort()).toEqual([...CHAPTER_IDS].sort());
    expect(RAIL).toEqual(CHAPTER_IDS);
  });

  it.each(ALL)("%s sits inside the garage with a sane lens", (_, s) => {
    expect(inRoom(s.position)).toBe(true);
    expect(inRoom(s.target, 0)).toBe(true);
    expect(s.fov).toBeGreaterThanOrEqual(25);
    expect(s.fov).toBeLessThanOrEqual(60);
  });

  it.each(ALL)("%s focuses near its subject", (_, s) => {
    const d = dist(s.position, s.target);
    // Focus is on the subject; the look-at point may sit a little beyond it.
    expect(s.focus).toBeGreaterThan(0.4);
    expect(s.focus).toBeLessThanOrEqual(d * 1.05);
  });
});

describe("BEATS", () => {
  it("run inside the chapter's hold, in order, without overlapping", () => {
    const half = TRANSITION / 2;
    for (const id of CHAPTER_IDS) {
      let prev = half;
      for (const b of BEATS[id] ?? []) {
        expect(b.window[0]).toBeGreaterThanOrEqual(prev);
        expect(b.window[1]).toBeGreaterThan(b.window[0]);
        expect(b.window[1]).toBeLessThanOrEqual(1 - half);
        prev = b.window[1];
      }
    }
  });

  it("keep their waypoints inside the room", () => {
    for (const id of CHAPTER_IDS) {
      for (const b of BEATS[id] ?? []) {
        for (const v of b.vias ?? []) {
          expect(inRoom(v.position)).toBe(true);
          if (v.target) expect(inRoom(v.target, 0)).toBe(true);
        }
      }
    }
  });

  it("are listed after their chapter's main shot in STOPS", () => {
    const chapters = STOPS.filter((s) => s.beat === 0).map((s) => s.chapter);
    expect(chapters).toEqual([...CHAPTER_IDS]);
    STOPS.forEach((s, i) => {
      if (s.beat > 0) expect(STOPS[i - 1].chapter).toBe(s.chapter);
    });
  });
});

describe("VIAS", () => {
  it("only joins consecutive chapters and stays in the room", () => {
    for (const [key, vias] of Object.entries(VIAS)) {
      const [from, to] = key.split(">");
      const i = RAIL.indexOf(from as (typeof RAIL)[number]);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(RAIL[i + 1]).toBe(to);
      for (const v of vias ?? []) {
        expect(inRoom(v.position)).toBe(true);
        if (v.target) expect(inRoom(v.target, 0)).toBe(true);
      }
    }
  });
});
