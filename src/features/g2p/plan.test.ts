import { describe, expect, it } from "vitest";
import { EXAMPLES } from "./data/examples";
import { INVENTORY_SYMBOLS } from "./data/inventory";
import { foldInventory, RULES } from "./data/rules";
import { FOLD_ROWS, frameAt, LAYOUTS, mergesPerFamily, TIMINGS } from "./fold-plan";
import { levelAt, peaks, synthesize } from "./synth";

describe("fold plan", () => {
  it("lays out every inventory symbol once, grouped into the 39 folded classes", () => {
    const rowClasses = FOLD_ROWS.flatMap((r) => r.classes.map((c) => [...c].sort().join(" ")));
    const folded = foldInventory(INVENTORY_SYMBOLS).map((c) => [...c.members].sort().join(" "));
    expect(rowClasses.sort()).toEqual(folded.sort());
    for (const layout of Object.values(LAYOUTS)) {
      expect(layout.tokens.map((t) => t.symbol).sort()).toEqual([...INVENTORY_SYMBOLS].sort());
    }
  });

  it("puts each class target first so folded members slide left", () => {
    for (const row of FOLD_ROWS) {
      for (const members of row.classes) {
        for (const m of members.slice(1)) expect(RULES.find((r) => r.from === m)?.to).toBe(members[0] === "ee" ? "e" : members[0]);
      }
    }
  });

  it("times the four families in order without overlap", () => {
    expect(TIMINGS).toHaveLength(19);
    for (let i = 1; i < TIMINGS.length; i++) {
      const a = TIMINGS[i - 1];
      const b = TIMINGS[i];
      expect(b.start).toBeGreaterThanOrEqual(a.start);
      if (a.rule.family !== b.rule.family) expect(b.start).toBeGreaterThan(a.end);
    }
    expect(mergesPerFamily()).toEqual({ vowels: 4, nukta: 7, regional: 4, nasals: 3 });
  });

  it.each(["wide", "narrow"] as const)("counts 57 down to 39 (%s)", (kind) => {
    const layout = LAYOUTS[kind];
    let last = 57;
    for (let p = 0; p <= 1.0001; p += 0.01) {
      const { count } = frameAt(layout, p);
      expect(count).toBeLessThanOrEqual(last);
      last = count;
    }
    expect(frameAt(layout, 0).count).toBe(57);
    expect(frameAt(layout, 1).count).toBe(39);
  });

  it.each(["wide", "narrow"] as const)("stacks every folded member on its target at the end (%s)", (kind) => {
    const layout = LAYOUTS[kind];
    const end = frameAt(layout, 1);
    const stack = layout.spec.stack;
    for (const tok of layout.tokens) {
      if (tok.depth === 0) continue;
      const target = layout.tokens.find((t) => t.depth === 0 && t.classLabel === tok.classLabel)!;
      const a = end.tokens.get(tok.symbol)!;
      const b = end.tokens.get(target.symbol)!;
      expect(a.x).toBeCloseTo(b.x + stack * tok.depth, 5);
      expect(a.y).toBeCloseTo(b.y + stack * tok.depth, 5);
      expect(a.text).toBe(0);
    }
    expect(end.rules.every((r) => r === "done")).toBe(true);
  });

  it("leaves the start frame untouched", () => {
    const layout = LAYOUTS.wide;
    const start = frameAt(layout, 0);
    for (const tok of layout.tokens) {
      const f = start.tokens.get(tok.symbol)!;
      expect(f.x).toBe(tok.x);
      expect(f.y).toBe(tok.y);
      expect(f.accent).toBe(0);
    }
  });
});

describe("synthetic waveform", () => {
  it("is deterministic, bounded and has one span per syllable", () => {
    for (const e of EXAMPLES) {
      const a = synthesize(e.segments, e.id);
      const b = synthesize(e.segments, e.id);
      expect(a.samples).toEqual(b.samples);
      expect(a.spans).toHaveLength(e.segments.length);
      for (let i = 1; i < a.spans.length; i++) expect(a.spans[i].start).toBeCloseTo(a.spans[i - 1].end, 9);
      expect(a.duration).toBeGreaterThan(0.2);
      expect(a.duration).toBeLessThan(1.6);
      let peak = 0;
      for (const v of a.samples) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeLessThanOrEqual(1);
      expect(peak).toBeGreaterThan(0.5);
      expect(levelAt(a, -1)).toBe(0);
      const { min, max } = peaks(a, 200);
      expect(min.length).toBe(200);
      expect(Math.max(...max)).toBeGreaterThan(0.5);
    }
  });
});
