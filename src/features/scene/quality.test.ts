import { describe, expect, it } from "vitest";
import { PacingGovernor, baseFrameMs, dueForRender, estimatePeriod, pinnedQuality, type PacingState } from "./quality";

const HZ60 = 1000 / 60;
const HZ120 = 1000 / 120;

/** Feed `seconds` of ticks; every `lateEvery`-th tick is `lateBy` periods long. */
function run(g: PacingGovernor, period: number, seconds: number, lateEvery = 0, lateBy = 2): PacingState[] {
  const out: PacingState[] = [];
  let t = 0;
  let i = 0;
  while (t < seconds * 1000) {
    const dt = lateEvery > 0 && i % lateEvery === 0 ? period * lateBy : period;
    const d = g.observe(dt);
    if (d) out.push(d);
    t += dt;
    i++;
  }
  return out;
}

describe("estimatePeriod", () => {
  it("reads the refresh period through late frames", () => {
    const ticks = Array.from({ length: 100 }, (_, i) => (i % 3 === 0 ? HZ60 * 2 : HZ60));
    expect(estimatePeriod(ticks)).toBeCloseTo(HZ60, 3);
  });

  it("needs enough ticks", () => {
    expect(estimatePeriod([16.7, 16.7])).toBeNull();
  });
});

describe("PacingGovernor", () => {
  it("leaves a scene that keeps up alone", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    expect(run(g, HZ60, 60)).toEqual([]);
    expect(run(new PacingGovernor({ tier: "high", halfRate: false }), HZ120, 60)).toEqual([]);
  });

  it("does not count warm-up (loading, shader compiles)", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false }, { warmupMs: 3000 });
    // Two seconds of terrible frames inside the warm-up...
    expect(run(g, HZ60, 2, 1, 3)).toEqual([]);
    // ...then a healthy scene.
    expect(run(g, HZ60, 20)).toEqual([]);
    expect(g.current).toEqual({ tier: "high", halfRate: false });
  });

  it("halves the render rate first on a high-refresh display", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    const changes = run(g, HZ120, 10, 2);
    expect(changes[0]).toEqual({ tier: "high", halfRate: true });
  });

  it("never halves the rate of a 60 Hz display; steps the tier down after two bad windows", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    const changes = run(g, HZ60, 9, 3);
    expect(changes.every((c) => !c.halfRate)).toBe(true);
    expect(changes[0]).toEqual({ tier: "medium", halfRate: false });
  });

  it("steps down at most one tier per sustained problem and stops at low", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    const changes = run(g, HZ60, 120, 2);
    expect(changes.map((c) => c.tier)).toEqual(["medium", "low"]);
    expect(g.current.tier).toBe("low");
  });

  it("ignores a few long frames (a mount or one compile)", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    // One 100 ms frame every two seconds is a hitch, not a slow scene.
    let changes: PacingState[] = [];
    for (let s = 0; s < 30; s++) {
      changes = changes.concat(run(g, HZ60, 2));
      const d = g.observe(100);
      if (d) changes.push(d);
    }
    expect(changes).toEqual([]);
  });

  it("treats long gaps as pauses, not slow frames", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    run(g, HZ60, 4);
    for (let i = 0; i < 50; i++) expect(g.observe(5000)).toBeNull();
    expect(g.current).toEqual({ tier: "high", halfRate: false });
  });

  it("never steps back up", () => {
    const g = new PacingGovernor({ tier: "medium", halfRate: false });
    expect(run(g, HZ60, 120)).toEqual([]);
    expect(g.current.tier).toBe("medium");
  });

  it("learns the refresh even when loading frames come first", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false }, { warmupMs: 0 });
    run(g, HZ60, 2, 1, 2); // every tick late while loading
    run(g, HZ120, 3);
    expect(g.refreshPeriod).toBeCloseTo(HZ120, 3);
  });
});

/** Feed `seconds` of on-time ticks; each rendered frame costs `gpuMs` (or what it returns for the current state). */
function runGpu(g: PacingGovernor, period: number, seconds: number, gpuMs: number | ((s: PacingState) => number)): PacingState[] {
  const out: PacingState[] = [];
  for (let t = 0; t < seconds * 1000; t += period) {
    g.observeGpu(typeof gpuMs === "number" ? gpuMs : gpuMs(g.current));
    const d = g.observe(period);
    if (d) out.push(d);
  }
  return out;
}

describe("PacingGovernor with GPU timing", () => {
  it("steps down when the GPU cannot finish a frame in one refresh, even if ticks look on time", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    const changes = runGpu(g, HZ60, 8, 20);
    expect(changes[0]).toEqual({ tier: "medium", halfRate: false });
  });

  it("settles at half rate on a 120 Hz display when a frame fits in two refreshes", () => {
    const g = new PacingGovernor({ tier: "medium", halfRate: false });
    expect(runGpu(g, HZ120, 20, 10)).toEqual([{ tier: "medium", halfRate: true }]);
  });

  it("goes to half rate and then down a tier when even two refreshes are not enough", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    const changes = runGpu(g, HZ120, 10, 21);
    expect(changes.slice(0, 2)).toEqual([
      { tier: "high", halfRate: true },
      { tier: "medium", halfRate: true },
    ]);
  });

  it("leaves a GPU with headroom alone", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    expect(runGpu(g, HZ120, 30, 5)).toEqual([]);
  });

  it("steps back up once another app lets go of the GPU, but does not overshoot", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    // Contended: 30 ms frames at 60 Hz walk the tier down.
    const down = runGpu(g, HZ60, 12, 30);
    expect(down.map((c) => c.tier)).toEqual(["medium", "low"]);
    // Then the GPU is free again: low 8 ms, medium 10.4 ms, high 15 ms. Medium fits; high (predicted 15) does not.
    const cost = { low: 8, medium: 10.4, high: 15 } as const;
    const up = runGpu(g, HZ60, 40, (st) => cost[st.tier]);
    expect(up.map((c) => c.tier)).toEqual(["medium"]);
  });

  it("does not try a tier it has had to leave twice", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    const tiers: string[] = [];
    for (let round = 0; round < 4; round++) {
      // High is too slow (20 ms), medium has plenty of room (6 ms, so high is predicted at 8.7 ms).
      tiers.push(...runGpu(g, HZ60, 8, g.current.tier === "high" ? 20 : 6).map((c) => c.tier));
      tiers.push(...runGpu(g, HZ60, 20, g.current.tier === "high" ? 20 : 6).map((c) => c.tier));
    }
    expect(tiers.filter((t) => t === "high").length).toBe(1);
    expect(g.current.tier).toBe("medium");
  });

  it("goes back to every refresh when a frame fits in one again", () => {
    const g = new PacingGovernor({ tier: "medium", halfRate: true });
    expect(runGpu(g, HZ120, 20, 4)[0]).toEqual({ tier: "medium", halfRate: false });
  });

  it("ignores windows where another app has the GPU (frames many times over budget)", () => {
    const g = new PacingGovernor({ tier: "medium", halfRate: false });
    expect(runGpu(g, HZ60, 10, 200)).toEqual([]);
  });

  it("ignores GPU samples taken during warm-up", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false }, { warmupMs: 3000 });
    runGpu(g, HZ60, 2.5, 40);
    expect(runGpu(g, HZ60, 10, 6)).toEqual([]);
  });
});

describe("baseFrameMs", () => {
  it("is the refresh period up to 144 Hz", () => {
    expect(baseFrameMs(HZ60)).toBeCloseTo(HZ60, 5);
    expect(baseFrameMs(HZ120)).toBeCloseTo(HZ120, 5);
    expect(baseFrameMs(1000 / 144)).toBeCloseTo(1000 / 144, 5);
  });

  it("uses every other refresh on faster displays", () => {
    expect(baseFrameMs(1000 / 240)).toBeCloseTo(2000 / 240, 5);
  });

  it("treats ticks not tied to a display (vsync off) as 60 Hz", () => {
    expect(baseFrameMs(1.2)).toBeCloseTo(HZ60, 5);
  });
});

describe("PacingGovernor with frames not tied to a display", () => {
  it("does not halve the rate or drop the tier when vsync is off and the GPU keeps up with 60 Hz", () => {
    const g = new PacingGovernor({ tier: "high", halfRate: false });
    // Unthrottled ticks every 1.5 ms, 11 ms of GPU per rendered frame.
    expect(runGpu(g, 1.5, 20, 11)).toEqual([]);
  });
});

describe("dueForRender", () => {
  it("renders every refresh at full rate", () => {
    expect(dueForRender(HZ120, HZ120, false)).toBe(true);
  });

  it("renders every other refresh at half rate and catches up after a late tick", () => {
    expect(dueForRender(HZ120, HZ120, true)).toBe(false);
    expect(dueForRender(2 * HZ120, HZ120, true)).toBe(true);
    expect(dueForRender(3 * HZ120, HZ120, true)).toBe(true);
  });

  it("renders every other refresh of a 240 Hz display at full rate", () => {
    const p = 1000 / 240;
    expect(dueForRender(p, p, false)).toBe(false);
    expect(dueForRender(2 * p, p, false)).toBe(true);
  });
});

describe("pinnedQuality", () => {
  it("reads ?quality=", () => {
    expect(pinnedQuality("?quality=low")).toBe("low");
    expect(pinnedQuality("?tier=full&quality=high")).toBe("high");
    expect(pinnedQuality("?quality=ultra")).toBeNull();
    expect(pinnedQuality("")).toBeNull();
  });
});
