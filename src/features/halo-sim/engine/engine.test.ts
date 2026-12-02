import { describe, expect, it } from "vitest";
import { HaloSimEngine, type EngineOptions } from "./engine";
import { SCENARIOS, type ResponderId, type SimScenario } from "./scenarios";
import type { AlertEvent } from "./types";

/** Run a scenario on a warm, pre-rolled simulation and return its events with times relative to the start. */
function runScenario(name: SimScenario, seconds: number, opts: EngineOptions = {}, responder?: ResponderId) {
  const engine = new HaloSimEngine({ seed: 7, prerollS: 240, ...opts });
  const t0 = engine.t;
  const target = engine.inject(name, responder ? { responder } : {});
  const events: (AlertEvent & { at: number })[] = [];
  engine.onEvents((evs) => events.push(...evs.map((e) => ({ ...e, at: e.t - t0 }))));
  for (let i = 0; i < seconds; i++) engine.advance(1);
  return { engine, target, events };
}

const find = (events: (AlertEvent & { at: number })[], type: string, event: string, priority?: number) =>
  events.find((e) => e.type === type && e.event === event && (priority === undefined || e.priority === priority));

describe("calm", () => {
  it("runs three nominal responders for 20 minutes without an alert", () => {
    const engine = new HaloSimEngine({ seed: 7 });
    const events = engine.advance(1200);
    expect(events).toEqual([]);
    const snap = engine.snapshot();
    expect(snap.responders.map((r) => r.id)).toEqual(["HALO-01", "HALO-02", "HALO-03"]);
    for (const r of snap.responders) {
      expect(r.live?.priority).toBe(2);
      expect(r.lost).toBe(false);
      expect(r.txIntervalS).toBe(5);
    }
  });

  it("ends running scenarios and lets their alerts clear through the normal holds", () => {
    const { engine, events } = runScenario("heat-stress", 200);
    expect(engine.snapshot().responders[2].live?.priority).toBe(0);
    engine.inject("calm");
    expect(engine.activeScenarios()).toEqual([]);
    engine.advance(40);
    const r = engine.snapshot().responders[2];
    expect(r.live?.priority).toBe(2);
    expect(find(events, "HR", "cleared")).toBeDefined();
  });
});

describe("fall", () => {
  const { engine, target, events } = runScenario("fall", 130);

  it("runs on HALO-02 by default", () => {
    expect(target).toBe("HALO-02");
  });

  it("raises FALL (P0) 2 s after the trigger, when the arm confirms it", () => {
    expect(find(events, "FALL", "raised", 0)?.at).toBe(2);
  });

  it("raises NO MOTION P1 at 30 s still and escalates it to P0 at 60 s", () => {
    expect(find(events, "NO_MOTION", "raised", 1)?.at).toBe(30);
    expect(find(events, "NO_MOTION", "changed", 0)?.at).toBe(60);
  });

  it("clears both after the responder gets up (fall latch: 15 s still plus 3 s of movement)", () => {
    const fallClear = find(events, "FALL", "cleared");
    const stillClear = find(events, "NO_MOTION", "cleared");
    expect(fallClear?.at).toBeGreaterThanOrEqual(78);
    expect(fallClear?.at).toBeLessThanOrEqual(83); // next packet at the P2 rate
    expect(stillClear?.at).toBeGreaterThan(84); // 10 s hold
    expect(engine.snapshot().responders[1].live?.priority).toBe(2);
  });

  it("sends at the P0 rate while the fall is active", () => {
    const hist = engine.snapshot().responders[1].history;
    const t0 = engine.t - 130;
    const during = hist.filter((p) => p.t > t0 + 2 && p.t <= t0 + 60).map((p) => p.t);
    expect(during.length).toBe(58);
  });

  it("drops FALL and NO_MOTION hazard pins at the responder", () => {
    const types = engine.snapshot().hazards.filter((h) => h.responderId === "HALO-02").map((h) => h.type);
    expect(types).toEqual(expect.arrayContaining(["FALL", "NO_MOTION"]));
  });
});

describe("co-leak", () => {
  const { engine, target, events } = runScenario("co-leak", SCENARIOS["co-leak"].durationS + 30);

  it("runs on HALO-01 and walks the route", () => {
    expect(target).toBe("HALO-01");
    const trail = engine.snapshot().responders[0].history.filter((p) => p.gpsOk && p.lat !== null);
    const lats = trail.map((p) => p.lat ?? 0);
    expect(Math.max(...lats) - Math.min(...lats)).toBeGreaterThan(70 / 110_574);
  });

  it("raises CO P1 at once, escalates to P0 above 200 ppm and flags the saturated MQ7", () => {
    expect(find(events, "CO", "raised", 1)?.at).toBeLessThanOrEqual(2);
    const p0 = find(events, "CO", "changed", 0);
    expect(p0?.at).toBeGreaterThan(150);
    expect(p0?.at).toBeLessThan(190);
    expect(find(events, "CO_SENSOR", "raised", 1)).toBeDefined();
    expect(find(events, "AIR", "raised", 1)).toBeDefined();
  });

  it("raises the 15-min TWA alert once 5 minutes of valid CO cover it", () => {
    const twa = find(events, "CO_TWA", "raised", 1);
    expect(twa).toBeDefined();
    expect(twa?.reason).toMatch(/^CO 15-MIN TWA HIGH: \d+ ppm$/);
  });

  it("does not raise heat or fire alerts at nominal ambient temperature", () => {
    expect(find(events, "FIRE_SUSPECTED", "raised")).toBeUndefined();
    expect(find(events, "HEAT", "raised")).toBeUndefined();
  });

  it("leaves a chain of CO hazards along the route (one per 30 m)", () => {
    const co = engine.snapshot().hazards.filter((h) => h.type === "CO");
    expect(co.length).toBeGreaterThan(5);
    expect(co.some((h) => h.sat === true)).toBe(true);
  });

  it("skips a running warm-up so the CO alerts are not held", () => {
    const fresh = new HaloSimEngine({ seed: 7 });
    fresh.inject("co-leak");
    expect(fresh.advance(3).some((e) => e.type === "CO")).toBe(true);
  });
});

describe("MQ warm-up", () => {
  it("holds CO alerts for the first 3 minutes after power-on when the scenario does not skip it", () => {
    const engine = new HaloSimEngine({ seed: 7 });
    engine.inject("co-leak", { responder: "HALO-01", skipWarmup: false });
    const early = engine.advance(170);
    expect(early.filter((e) => e.type === "CO" || e.type === "AIR" || e.type === "CO_SENSOR")).toEqual([]);
    expect(engine.snapshot().responders[0].live?.mqWarmupS).toBeGreaterThan(0);
    const later = engine.advance(30);
    expect(later.some((e) => e.type === "CO" && e.event === "raised")).toBe(true);
  });
});

describe("heat-stress", () => {
  const { engine, target, events } = runScenario("heat-stress", SCENARIOS["heat-stress"].durationS + 20);

  it("runs on HALO-03 and drives HR up through P1 into P0", () => {
    expect(target).toBe("HALO-03");
    const p1 = find(events, "HR", "raised", 1);
    const p0 = find(events, "HR", "changed", 0);
    expect(p1?.at).toBeGreaterThan(25);
    expect(p1?.at).toBeLessThan(60);
    expect(p0?.at).toBeGreaterThan(130);
    expect(p0?.at).toBeLessThan(170);
  });

  it("raises HEAT DANGER as the heat index passes 39.4 °C", () => {
    const heat = find(events, "HEAT", "raised", 1);
    expect(heat?.at).toBeGreaterThan(300);
    expect(heat?.at).toBeLessThan(450);
  });

  it("loses the fresh GPS fix while working indoors", () => {
    const hist = engine.snapshot().responders[2].history;
    const t0 = engine.t - (SCENARIOS["heat-stress"].durationS + 20);
    const indoor = hist.filter((p) => p.t > t0 + 250 && p.t < t0 + 410);
    expect(indoor.length).toBeGreaterThan(0);
    expect(indoor.every((p) => !p.gpsOk)).toBe(true);
  });

  it("raises the estimated core temperature and PSI, and recovers at the end", () => {
    const summary = engine.analytics("HALO-03")?.summary;
    expect(summary?.core.max).toBeGreaterThan(37.3);
    expect(summary?.psi.max).toBeGreaterThan(4.5);
    expect(engine.snapshot().responders[2].live?.priority).toBe(2);
    expect(find(events, "HEAT", "cleared")).toBeDefined();
  });
});

describe("link-loss", () => {
  it("raises LINK (P1) 20 to 25 s into the radio shadow and clears it when data returns", () => {
    const { engine, target, events } = runScenario("link-loss", 60);
    expect(target).toBe("HALO-01");
    const raised = find(events, "LINK", "raised", 1);
    expect(raised?.at).toBeGreaterThanOrEqual(20);
    expect(raised?.at).toBeLessThanOrEqual(25);
    const cleared = find(events, "LINK", "cleared");
    expect(cleared?.at).toBeGreaterThan(SCENARIOS["link-loss"].durationS);
    expect(engine.snapshot().responders[0].lost).toBe(false);
  });

  it("marks the responder lost after 20 s, keeping the last values", () => {
    const engine = new HaloSimEngine({ seed: 7, prerollS: 240 });
    engine.inject("link-loss");
    engine.advance(22);
    const r = engine.snapshot().responders[0];
    expect(r.lost).toBe(true);
    expect(r.live?.hr).toBeDefined();
    expect(r.activeAlerts.some((a) => a.type === "LINK")).toBe(true);
  });

  it("raises LINK at P0 when the last state was P0", () => {
    const engine = new HaloSimEngine({ seed: 7, prerollS: 240 });
    engine.inject("fall");
    engine.advance(5);
    engine.inject("link-loss", { responder: "HALO-02" });
    const events = engine.advance(30);
    expect(events.find((e) => e.type === "LINK")?.priority).toBe(0);
  });
});

describe("arm-dropout", () => {
  it("raises ARM STRAP OFFLINE 4 s after the arm strap goes silent", () => {
    const { events } = runScenario("arm-dropout", 40);
    expect(find(events, "ARM_LINK", "raised", 1)?.at).toBe(4);
    expect(find(events, "ARM_LINK", "cleared")).toBeDefined();
  });
});

describe("engine", () => {
  it("is deterministic for a seed and the same inputs", () => {
    const a = runScenario("co-leak", 200).engine.snapshot();
    const b = runScenario("co-leak", 200).engine.snapshot();
    expect(a).toEqual(b);
  });

  it("gives the same result at any time-acceleration factor", () => {
    const step1 = new HaloSimEngine({ seed: 9, prerollS: 60 });
    const step16 = new HaloSimEngine({ seed: 9, prerollS: 60 });
    step1.inject("fall");
    step16.inject("fall");
    for (let i = 0; i < 160; i++) step1.advance(1);
    for (let i = 0; i < 10; i++) step16.advance(16);
    expect(step16.snapshot().alertLog).toEqual(step1.snapshot().alertLog);
    expect(step16.t).toBe(step1.t);
  });

  it("carries fractional time between advances", () => {
    const engine = new HaloSimEngine({ seed: 1 });
    engine.advance(0.4);
    engine.advance(0.4);
    expect(engine.t).toBe(0);
    engine.advance(0.4);
    expect(engine.t).toBe(1);
  });

  it("can send one packet per reading, like simulator.py posting to /ingest", () => {
    const engine = new HaloSimEngine({ seed: 1, uplink: "every-reading" });
    engine.advance(30);
    expect(engine.snapshot().responders[0].history).toHaveLength(30);
  });

  it("builds session analytics", () => {
    const { engine } = runScenario("heat-stress", 600);
    const a = engine.analytics("HALO-03");
    expect(a?.minutes.length).toBeGreaterThan(10);
    expect(a?.summary.trimp).toBeGreaterThan(0);
    expect(a?.summary.zonesS[5]).toBeGreaterThan(0);
    expect(a?.summary.heat.bandsS.danger).toBeGreaterThan(0);
  });
});
