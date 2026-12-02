import { describe, expect, it } from "vitest";
import { inFrame, nextVisibility, type VisibilityState } from "./visibility";

function feed(start: VisibilityState, answers: boolean[]): boolean[] {
  const out: boolean[] = [];
  let s = start;
  for (const a of answers) {
    s = nextVisibility(s, a);
    out.push(s.shown);
  }
  return out;
}

describe("nextVisibility", () => {
  it("shows on the first visible check", () => {
    expect(feed({ shown: false, against: 0 }, [true])).toEqual([true]);
  });

  it("does not hide on a single blocked check (the flicker case)", () => {
    const hidden = { shown: true, against: 0 };
    expect(feed(hidden, [false, true, false, true, false, false, true])).toEqual([true, true, true, true, true, true, true]);
  });

  it("hides after four hidden checks in a row", () => {
    expect(feed({ shown: true, against: 0 }, [false, false, false, false])).toEqual([true, true, true, false]);
  });

  it("returns the same object when nothing changes", () => {
    const s = { shown: true, against: 0 };
    expect(nextVisibility(s, true)).toBe(s);
  });
});

describe("inFrame", () => {
  it("keeps a shown screen through a wider margin than it needs to appear", () => {
    expect(inFrame(1.3, 0, 0.5, false)).toBe(false);
    expect(inFrame(1.3, 0, 0.5, true)).toBe(true);
    expect(inFrame(0, 0, 1.2, true)).toBe(false);
  });
});
