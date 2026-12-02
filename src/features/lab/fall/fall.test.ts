import { describe, expect, it } from "vitest";
import { FALL, FallDetector, GRAVITY, MotionTracker, type FallEvent } from "./detector";
import { buildScenario, type ImuSample } from "./scenarios";
import { StrapSim } from "./strap";

interface Logged {
  t: number;
  event: FallEvent;
}

/** Feed samples through the tracker and detector the way the arm strap does. */
function feed(samples: ImuSample[], detector = new FallDetector(), tracker = new MotionTracker()) {
  const events: Logged[] = [];
  for (const s of samples) {
    tracker.update(s.ax, s.ay, s.az, s.gx, s.gy, s.gz, s.t);
    for (const e of detector.update(s.ax, s.ay, s.az, tracker.gyroMag, tracker.activityMg, s.t)) events.push({ t: s.t, event: e });
  }
  return { events, detector, tracker };
}

function constant(g: [number, number, number], fromMs: number, toMs: number, rateHz = 100): ImuSample[] {
  const out: ImuSample[] = [];
  for (let t = fromMs; t < toMs; t += 1000 / rateHz) {
    out.push({ t, ax: g[0] * GRAVITY, ay: g[1] * GRAVITY, az: g[2] * GRAVITY, gx: 0, gy: 0, gz: 0 });
  }
  return out;
}

describe("HALO synthetic fall tests (T-4b)", () => {
  it("impact with a change of orientation: fall", () => {
    const { events, detector } = feed(buildScenario("turn").samples);
    expect(events.map((e) => e.event)).toEqual(["trigger", "confirm"]);
    const trigger = events[0].t;
    const confirm = events[1].t;
    expect(trigger).toBe(2000);
    // confirmed 1.5 s after the stillness starts, right after the 50 ms impact
    expect(confirm - trigger).toBeGreaterThanOrEqual(FALL.STILL_MS);
    expect(confirm - trigger).toBeLessThan(FALL.STILL_MS + 120);
    const snap = detector.snapshot();
    expect(snap.latched).toBe(true);
    expect(snap.evidence).toEqual(["orientation"]);
    expect(snap.angleDeg).toBeGreaterThan(85);
  });

  it("3 g knock, then standing still: no fall", () => {
    const { events, detector } = feed(buildScenario("knock3").samples);
    expect(events.map((e) => e.event)).toEqual(["trigger", "reject"]);
    expect(events[1].t - events[0].t).toBeGreaterThan(FALL.CONFIRM_TIMEOUT_MS);
    expect(detector.snapshot().latched).toBe(false);
  });

  it("4 g knock, then standing still: fall by the strong-impact rule", () => {
    const { events, detector } = feed(buildScenario("knock4").samples);
    expect(events.map((e) => e.event)).toEqual(["trigger", "confirm"]);
    expect(detector.snapshot().evidence).toEqual(["impact"]);
  });

  it("gives the same answers at a phone's 60 Hz event rate", () => {
    expect(feed(buildScenario("turn", 60).samples).events.map((e) => e.event)).toEqual(["trigger", "confirm"]);
    expect(feed(buildScenario("knock3", 60).samples).events.map((e) => e.event)).toEqual(["trigger", "reject"]);
    expect(feed(buildScenario("knock4", 60).samples).events.map((e) => e.event)).toEqual(["trigger", "confirm"]);
  });
});

describe("FallDetector", () => {
  it("triggers on 80 ms of free fall and confirms a long free fall without a turn", () => {
    const samples = [
      ...constant([0, 1, 0], 0, 2000),
      ...constant([0, 0.05, 0], 2000, 2300), // 300 ms free fall
      ...constant([0, 3, 0], 2300, 2330), // landing below the 3.5 g rule
      ...constant([0, 1, 0], 2330, 6000),
    ];
    const { events, detector } = feed(samples);
    expect(events[0]).toEqual({ t: 2080, event: "trigger" });
    expect(events[1].event).toBe("confirm");
    expect(detector.snapshot().evidence).toEqual(["freefall"]);
  });

  it("cancels when the wearer keeps moving for the whole window", () => {
    const moving: ImuSample[] = [];
    for (let t = 2050; t < 8000; t += 10) {
      const g = 1 + 0.6 * Math.sin((2 * Math.PI * t) / 400);
      moving.push({ t, ax: 0, ay: g * GRAVITY, az: 0, gx: 0, gy: 0, gz: 1.2 });
    }
    const { events } = feed([...constant([0, 1, 0], 0, 2000), ...constant([0, 3, 0], 2000, 2050), ...moving]);
    expect(events.map((e) => e.event)).toEqual(["trigger", "cancel"]);
  });

  it("ignores ordinary arm movement below the trigger thresholds", () => {
    const walk: ImuSample[] = [];
    for (let t = 0; t < 20_000; t += 10) {
      const g = 1 + 0.35 * Math.sin((2 * Math.PI * t) / 550);
      walk.push({ t, ax: 0.2 * GRAVITY, ay: g * GRAVITY, az: 0, gx: 0, gy: 0, gz: 0.8 * Math.sin(t / 300) });
    }
    expect(feed(walk).events).toEqual([]);
  });

  it("keeps a fall latched while the wearer lies still and clears after 15 s and 3 s of movement", () => {
    const fall = buildScenario("turn").samples;
    const end = fall[fall.length - 1].t;
    const lying = constant([1, 0, 0], end + 10, end + 20_000);
    const detector = new FallDetector();
    const tracker = new MotionTracker();
    const first = feed([...fall, ...lying], detector, tracker);
    expect(first.events.map((e) => e.event)).toEqual(["trigger", "confirm"]);
    expect(detector.snapshot().latched).toBe(true);

    // Getting up: 4 s of movement well above 50 mg.
    const moving: ImuSample[] = [];
    const start = end + 20_000;
    for (let t = start; t < start + 4000; t += 10) {
      const g = 1.3 + 0.25 * Math.sin((2 * Math.PI * t) / 300);
      moving.push({ t, ax: g * GRAVITY, ay: 0, az: 0, gx: 0, gy: 0, gz: 0.2 });
    }
    const second = feed(moving, detector, tracker);
    const clear = second.events.find((e) => e.event === "clear");
    expect(clear).toBeDefined();
    expect((clear?.t ?? 0) - start).toBeGreaterThanOrEqual(FALL.CLEAR_MS);
    expect(detector.snapshot().latched).toBe(false);
  });
});

describe("MotionTracker", () => {
  it("reads about 0 mg at rest and well above the 150 mg gate when shaken", () => {
    const tracker = new MotionTracker();
    for (const s of constant([0, 1, 0], 0, 3000)) tracker.update(s.ax, s.ay, s.az, 0, 0, 0, s.t);
    expect(tracker.activityMg).toBeLessThan(5);
    for (let t = 3000; t < 5000; t += 10) {
      const g = 1 + 0.8 * Math.abs(Math.sin((2 * Math.PI * t) / 250));
      tracker.update(0, g * GRAVITY, 0, 0, 0, 2, t);
    }
    expect(tracker.activityMg).toBeGreaterThan(150);
    expect(tracker.moving).toBe(true);
  });
});

describe("StrapSim", () => {
  function settle(sim: StrapSim, seconds: number, onSample: (s: ImuSample) => void = () => {}) {
    for (let i = 0; i < seconds * 60; i++) sim.step(1 / 60, onSample);
  }

  it("reads 1 g at rest on the bench", () => {
    const sim = new StrapSim(0.9, 0.5);
    let last: ImuSample | null = null;
    settle(sim, 1, (s) => (last = s));
    const s = last as ImuSample | null;
    expect(s).not.toBeNull();
    if (!s) return;
    expect(Math.hypot(s.ax, s.ay, s.az) / GRAVITY).toBeCloseTo(1, 1);
    expect(s.ay / GRAVITY).toBeCloseTo(1, 1);
  });

  it("reads about 0 g in free fall and a confirmed fall after a drop from 40 cm", () => {
    const sim = new StrapSim(0.9, 0.5);
    const detector = new FallDetector();
    const tracker = new MotionTracker();
    const events: FallEvent[] = [];
    const mags: number[] = [];
    const onSample = (s: ImuSample) => {
      mags.push(Math.hypot(s.ax, s.ay, s.az) / GRAVITY);
      tracker.update(s.ax, s.ay, s.az, s.gx, s.gy, s.gz, s.t);
      events.push(...detector.update(s.ax, s.ay, s.az, tracker.gyroMag, tracker.activityMg, s.t));
    };
    settle(sim, 0.5, onSample);
    // Lift it, tilted, hold it still, then let go.
    sim.startGrab(sim.x, sim.y, 0.6);
    sim.moveGrab(0.45, 0.4);
    settle(sim, 2, onSample);
    const before = mags.length;
    sim.release();
    settle(sim, 4, onSample);
    const fallPart = mags.slice(before, before + 20);
    expect(Math.min(...fallPart)).toBeLessThan(0.1);
    expect(Math.max(...mags.slice(before))).toBeGreaterThan(FALL.STRONG_G);
    expect(events).toContain("trigger");
    expect(events).toContain("confirm");
  });
});
