import { describe, expect, it } from "vitest";
import { buildDistrictGrid, DISTRICT_CLASSES } from "./aadhaar-grid";
import { buildHaloTrace, HALO_SIGNAL, motionAt } from "./halo-signal";
import { CYCLE_POLLS, pollAt, simClock } from "./hls-model";
import {
  combine,
  confidenceFor,
  DEFAULT_WEIGHTS,
  SAMPLE_POSTINGS,
  scorePosting,
  VERDICT_BANDS,
  verdictFor,
  weightsFor,
} from "./scam-model";
import { closedPath, TRACK_POINTS } from "./track";

describe("ScamShield rules (README)", () => {
  it("weights 30/30/40 by default, 50/25/25 with two critical flags, 25/50/25 above a domain score of 70", () => {
    expect(weightsFor(0, 40)).toEqual([0.3, 0.3, 0.4]);
    expect(weightsFor(1, 70)).toEqual([0.3, 0.3, 0.4]);
    expect(weightsFor(2, 90)).toEqual([0.5, 0.25, 0.25]);
    expect(weightsFor(1, 71)).toEqual([0.25, 0.5, 0.25]);
    for (const w of [DEFAULT_WEIGHTS, weightsFor(2, 0), weightsFor(0, 80)]) {
      expect(w[0] + w[1] + w[2]).toBeCloseTo(1);
    }
  });

  it("uses the verdict bands 0-25, 26-60 and 61-100", () => {
    expect(VERDICT_BANDS.map((b) => [b.from, b.to])).toEqual([
      [0, 25],
      [26, 60],
      [61, 100],
    ]);
    expect(verdictFor(25)).toBe("SAFE");
    expect(verdictFor(26)).toBe("SUSPICIOUS");
    expect(verdictFor(60)).toBe("SUSPICIOUS");
    expect(verdictFor(61)).toBe("SCAM");
  });

  it("derives confidence from the spread: under 20 high, under 40 medium", () => {
    expect(confidenceFor([50, 60, 69])).toBe("High");
    expect(confidenceFor([50, 60, 89])).toBe("Medium");
    expect(confidenceFor([10, 60, 90])).toBe("Low");
    expect(combine([80, 70, 85], DEFAULT_WEIGHTS)).toBeCloseTo(79);
  });

  it("has samples whose flagged phrases appear in the text, one per weighting rule", () => {
    const rules = new Set<string>();
    for (const posting of SAMPLE_POSTINGS) {
      for (const flag of posting.flags) expect(posting.text, posting.id).toContain(flag.phrase);
      const scored = scorePosting(posting);
      rules.add(scored.weights.join("/"));
      for (const s of posting.scores) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(100);
      }
    }
    expect(rules).toEqual(new Set(["0.3/0.3/0.4", "0.5/0.25/0.25", "0.25/0.5/0.25"]));
    // The mini visual shows the first and last samples with the default weights.
    expect(scorePosting(SAMPLE_POSTINGS[0]).weights).toEqual(DEFAULT_WEIGHTS);
    expect(scorePosting(SAMPLE_POSTINGS[0]).verdict).toBe("SCAM");
    expect(scorePosting(SAMPLE_POSTINGS[3]).verdict).toBe("SAFE");
  });

  it("contains no phone numbers, emails or real URLs in the samples", () => {
    for (const posting of SAMPLE_POSTINGS) {
      expect(posting.text).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
      expect(posting.text).not.toMatch(/\d{5,}/);
      expect(posting.text).not.toMatch(/https?:\/\//);
      for (const host of posting.text.match(/\b[\w-]+\.[a-z]{2,}\b/gi) ?? []) expect(host).toMatch(/\.example$/);
    }
  });
});

describe("HALO pulse trace", () => {
  const trace = buildHaloTrace();

  it("covers one loop at 50 samples a second", () => {
    expect(trace.fs).toBe(50);
    expect(trace.samples.length).toBe(HALO_SIGNAL.fs * HALO_SIGNAL.loopSeconds);
  });

  it("accepts beats only once the arm is still", () => {
    for (const b of trace.beats) expect(motionAt(b / trace.fs)).toBeLessThanOrEqual(0.02);
    expect(trace.beats.length).toBeGreaterThanOrEqual(8);
  });

  it("publishes a rate near the simulated heart only after 4 beats", () => {
    const firstPublished = trace.bpm.findIndex((v) => !Number.isNaN(v));
    expect(firstPublished).toBeGreaterThan(trace.beats[HALO_SIGNAL.minBeats - 2]);
    const last = trace.bpm[trace.bpm.length - 1];
    expect(Math.abs(last - HALO_SIGNAL.rateBpm)).toBeLessThan(3);
  });

  it("removes the baseline: the clean part averages near zero", () => {
    let sum = 0;
    let n = 0;
    trace.samples.forEach((v, i) => {
      if (trace.motion[i] === 0) {
        sum += v;
        n++;
      }
    });
    expect(Math.abs(sum / n)).toBeLessThan(0.12);
  });
});

describe("HLS stream model", () => {
  const healthy = { start: 100, offset: 0, healthy: true };
  const stale = { start: 7730, offset: 0, healthy: false };

  it("keeps a healthy stream advancing and near 100", () => {
    let last = -1;
    for (let k = 0; k < CYCLE_POLLS * 2; k++) {
      const p = pollAt(k, healthy);
      expect(p.stale).toBe(false);
      expect(p.sequence).toBeGreaterThan(last);
      expect(p.health).toBeGreaterThanOrEqual(97);
      last = p.sequence;
    }
  });

  it("drops the score at once on a stale playlist and recovers after", () => {
    const polls = Array.from({ length: CYCLE_POLLS }, (_, k) => pollAt(k, stale));
    const staleIdx = polls.findIndex((p) => p.stale);
    expect(staleIdx).toBeGreaterThan(0);
    expect(polls[staleIdx].health).toBeLessThan(70);
    expect(polls[staleIdx].sequence).toBe(polls[staleIdx - 1].sequence);
    expect(polls[CYCLE_POLLS - 1].health).toBeGreaterThanOrEqual(95);
    for (let k = 1; k < CYCLE_POLLS; k++) expect(polls[k].sequence).toBeGreaterThanOrEqual(polls[k - 1].sequence);
  });

  it("counts simulated time in 7 s polls", () => {
    expect(simClock(0)).toBe("00:00");
    expect(simClock(9)).toBe("01:03");
  });
});

describe("Aadhaar district grid", () => {
  const grid = buildDistrictGrid(43, 15, 23);

  it("has every cell of the 43 x 15 illustration and scores on the 0-1 scale", () => {
    expect(grid).toHaveLength(43 * 15);
    for (const d of grid) {
      expect(d.dei).toBeGreaterThanOrEqual(0);
      expect(d.dei).toBeLessThanOrEqual(1);
    }
  });

  it("uses all four classes and flags only a few districts as volatile", () => {
    const classes = new Set(grid.map((d) => d.cls));
    expect(classes).toEqual(new Set(DISTRICT_CLASSES.map((c) => c.id)));
    const volatile = grid.filter((d) => d.volatile).length / grid.length;
    expect(volatile).toBeGreaterThan(0);
    expect(volatile).toBeLessThan(0.08);
  });
});

describe("generic circuit", () => {
  it("is a closed smooth path through every control point", () => {
    const d = closedPath(TRACK_POINTS);
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    expect(d.match(/C/g)).toHaveLength(TRACK_POINTS.length);
  });
});
