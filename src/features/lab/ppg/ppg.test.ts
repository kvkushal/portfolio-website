import { describe, expect, it } from "vitest";
import { PPG, PpgPipeline, bandPassGain, median, type BeatEvent, type SecondReport } from "./pipeline";
import { PpgSynth, pulseShape, type PpgSynthParams } from "./synth";

function run(params: PpgSynthParams, seconds: number, seed = 7, motionGating = true) {
  const synth = new PpgSynth(params, seed);
  const beats: BeatEvent[] = [];
  const reports: SecondReport[] = [];
  const pipe = new PpgPipeline({
    motionGating,
    listener: { onBeat: (b) => beats.push(b), onSecond: (r) => reports.push(r) },
  });
  for (let i = 0; i < seconds * PPG.FS; i++) {
    const s = synth.next();
    pipe.push(s.ir, s.activityMg);
  }
  return { synth, pipe, beats, reports, last: reports[reports.length - 1] };
}

describe("band-pass filter", () => {
  it("passes the heart-rate band and has its -3 dB points at 0.5 and 4 Hz", () => {
    expect(bandPassGain(0.5)).toBeCloseTo(Math.SQRT1_2, 2);
    expect(bandPassGain(4)).toBeCloseTo(Math.SQRT1_2, 2);
    // Two 2nd-order sections: about -0.6 dB at 0.8 and 2.5 Hz, flatter in between.
    for (const f of [0.8, 1, 1.5, 2, 2.5]) expect(bandPassGain(f)).toBeGreaterThan(0.9);
    for (const f of [1.2, 1.5, 2]) expect(bandPassGain(f)).toBeGreaterThan(0.95);
  });

  it("rejects baseline wander and high-frequency noise", () => {
    expect(bandPassGain(0.05)).toBeLessThan(0.02);
    expect(bandPassGain(0.1)).toBeLessThan(0.05);
    expect(bandPassGain(12)).toBeLessThan(0.12);
    expect(bandPassGain(20)).toBeLessThan(0.03);
  });
});

describe("synthetic PPG", () => {
  it("has a systolic peak and a smaller second wave", () => {
    expect(pulseShape(0)).toBeCloseTo(0, 6);
    expect(pulseShape(1)).toBeCloseTo(0, 6);
    expect(pulseShape(0.2)).toBeCloseTo(1, 2);
    // dicrotic notch then a second, smaller peak
    expect(pulseShape(0.4)).toBeLessThan(pulseShape(0.47));
    expect(pulseShape(0.47)).toBeLessThan(0.6);
  });

  it("beats at the requested rate", () => {
    const synth = new PpgSynth({ heartRateBpm: 75, noise: 0, motion: 0 });
    for (let i = 0; i < 30 * 50; i++) synth.next();
    expect(Math.abs(synth.trueRateBpm(20) - 75)).toBeLessThan(1.5);
  });
});

describe("PPG pipeline", () => {
  const rates = [45, 60, 75, 90, 120, 150, 180];

  it("starts with -1 (calibrating) and publishes within 12 s", () => {
    const { reports } = run({ heartRateBpm: 72, noise: 0, motion: 0 }, 20);
    expect(reports[0].heartRate).toBe(-1);
    const first = reports.findIndex((r) => r.heartRate > 0);
    expect(first).toBeGreaterThan(0);
    expect(reports[first].timeS).toBeLessThanOrEqual(12);
  });

  for (const hr of rates) {
    it(`clean signal at ${hr} bpm: within 2 bpm of the true rate`, () => {
      const { synth, last } = run({ heartRateBpm: hr, noise: 0, motion: 0 }, 40);
      expect(last.heartRate).toBeGreaterThan(0);
      expect(Math.abs(last.heartRate - synth.trueRateBpm(PPG.WINDOW_S))).toBeLessThanOrEqual(2);
      expect(last.quality).toBeGreaterThanOrEqual(PPG.Q_MIN);
    });

    it(`moderate noise at ${hr} bpm: within 2 bpm of the true rate`, () => {
      for (const seed of [3, 11, 29]) {
        const { synth, last } = run({ heartRateBpm: hr, noise: 0.3, motion: 0 }, 40, seed);
        expect(last.heartRate).toBeGreaterThan(0);
        expect(Math.abs(last.heartRate - synth.trueRateBpm(PPG.WINDOW_S))).toBeLessThanOrEqual(2);
      }
    });
  }

  it("does not count the dicrotic wave as a beat", () => {
    const { beats, synth } = run({ heartRateBpm: 60, noise: 0, motion: 0 }, 40);
    const accepted = beats.filter((b) => b.verdict === "accepted");
    const ibis = accepted.map((b) => b.ibiS ?? 0);
    expect(median(ibis)).toBeCloseTo(60 / synth.trueRateBpm(30), 1);
    expect(beats.filter((b) => b.verdict === "early").length).toBe(0);
  });

  it("holds the value through a motion burst and recovers after it", () => {
    const synth = new PpgSynth({ heartRateBpm: 80, noise: 0.1, motion: 0 }, 5);
    const reports: SecondReport[] = [];
    const beats: BeatEvent[] = [];
    const pipe = new PpgPipeline({ listener: { onSecond: (r) => reports.push(r), onBeat: (b) => beats.push(b) } });
    for (let i = 0; i < 40 * PPG.FS; i++) {
      if (i === 20 * PPG.FS) synth.injectBurst(1);
      const s = synth.next();
      pipe.push(s.ir, s.activityMg);
    }
    const during = reports.filter((r) => r.timeS > 20.5 && r.timeS < 22);
    expect(during.length).toBeGreaterThan(0);
    for (const r of during) {
      expect(r.published).toBe(false);
      expect(r.motionFlag).toBe(true);
    }
    expect(beats.some((b) => b.verdict === "motion")).toBe(true);
    const last = reports[reports.length - 1];
    expect(Math.abs(last.heartRate - synth.trueRateBpm(PPG.WINDOW_S))).toBeLessThanOrEqual(2);
  });

  it("follows a change in rate", () => {
    const synth = new PpgSynth({ heartRateBpm: 70, noise: 0.1, motion: 0 }, 9);
    let last: SecondReport | null = null;
    const pipe = new PpgPipeline({ listener: { onSecond: (r) => (last = r) } });
    for (let i = 0; i < 70 * PPG.FS; i++) {
      if (i === 20 * PPG.FS) synth.params.heartRateBpm = 110;
      const s = synth.next();
      pipe.push(s.ir, s.activityMg);
    }
    const final = last as SecondReport | null;
    expect(final).not.toBeNull();
    expect(Math.abs((final?.heartRate ?? 0) - synth.trueRateBpm(PPG.WINDOW_S))).toBeLessThanOrEqual(2);
  });
});
