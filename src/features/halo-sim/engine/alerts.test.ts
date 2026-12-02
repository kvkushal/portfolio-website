import { describe, expect, it } from "vitest";
import {
  evaluateAlerts,
  fmtAge,
  responderPriority,
  stepAlert,
  watchLink,
  type AlertState,
  type PendingEvent,
  type RuleContext,
  type RuleInput,
} from "./alerts";
import { Backend } from "./backend";
import { ALERT_RULES } from "./thresholds";
import type { AlertType, Reading, Severity } from "./types";

const calm: RuleInput = {
  stillS: 0,
  skin: true,
  co: 5,
  coSat: false,
  aq: 52,
  heatIndex: 25,
  spo2: 98,
  hr: 80,
  coreTempEst: 37.1,
  armOk: true,
  sensors: { imu: true },
};
const ctx: RuleContext = { fallActive: false, twa: 6, twaCov: 900 };

function severityOf(type: AlertType, r: Partial<RuleInput>, c: Partial<RuleContext> = {}): Severity | null {
  const conds = evaluateAlerts({ ...calm, ...r }, { ...ctx, ...c });
  return conds[type]?.[0] ?? null;
}

describe("README alert table, row by row", () => {
  it("covers every row of the table", () => {
    const tested = new Set<AlertType>([
      "FALL",
      "NO_MOTION",
      "CO",
      "CO_TWA",
      "AIR",
      "FIRE_SUSPECTED",
      "SPO2",
      "HR",
      "CORE_TEMP",
      "HEAT",
      "ARM_LINK",
      "LINK",
    ]);
    for (const row of ALERT_RULES) for (const t of row.types) expect(tested.has(t)).toBe(true);
    expect(ALERT_RULES).toHaveLength(12);
  });

  it("raises no alert for a calm responder", () => {
    expect(evaluateAlerts(calm, ctx)).toEqual({});
  });

  it("Fall: P0 on a confirmed fall", () => {
    expect(evaluateAlerts(calm, { ...ctx, fallActive: true }).FALL).toEqual([0, "FALL DETECTED"]);
  });

  it("No motion (worn): P1 at 30 s, P0 at 60 s, only with skin contact or an active fall", () => {
    expect(severityOf("NO_MOTION", { stillS: 29 })).toBeNull();
    expect(severityOf("NO_MOTION", { stillS: 30 })).toBe(1);
    expect(severityOf("NO_MOTION", { stillS: 59 })).toBe(1);
    expect(severityOf("NO_MOTION", { stillS: 60 })).toBe(0);
    expect(severityOf("NO_MOTION", { stillS: 75, skin: false })).toBeNull();
    expect(severityOf("NO_MOTION", { stillS: 75, skin: false }, { fallActive: true })).toBe(0);
    expect(severityOf("NO_MOTION", { stillS: 75 }, { bench: true })).toBeNull();
    expect(evaluateAlerts({ ...calm, stillS: 61 }, ctx).NO_MOTION?.[1]).toBe("NO MOTION 61 s");
  });

  it("CO: P1 above 35 ppm, P0 above 200 ppm", () => {
    expect(severityOf("CO", { co: 35 })).toBeNull();
    expect(severityOf("CO", { co: 35.1 })).toBe(1);
    expect(severityOf("CO", { co: 200 })).toBe(1);
    expect(severityOf("CO", { co: 200.1 })).toBe(0);
    expect(evaluateAlerts({ ...calm, co: 41.8 }, ctx).CO?.[1]).toBe("CO ELEVATED: 41.8 ppm");
    expect(evaluateAlerts({ ...calm, co: 230 }, ctx).CO?.[1]).toBe("CO CRITICAL: 230 ppm");
  });

  it("CO at the MQ7 ceiling: saturated reading is a lower bound, with a CO sensor alert", () => {
    const c = evaluateAlerts({ ...calm, co: 230, coSat: true }, ctx);
    expect(c.CO).toEqual([0, "CO ≥ 230 ppm (sensor saturated)"]);
    expect(c.CO_SENSOR).toEqual([1, "CO SENSOR SATURATED"]);
    expect(evaluateAlerts({ ...calm, co: 150, coSat: true }, ctx).CO?.[0]).toBe(1);
  });

  it("CO 15-min average: P1 above 35 ppm once 5 minutes of samples cover it", () => {
    expect(severityOf("CO_TWA", {}, { twa: 35 })).toBeNull();
    expect(severityOf("CO_TWA", {}, { twa: 35.2 })).toBe(1);
    expect(severityOf("CO_TWA", {}, { twa: 80, twaCov: 299 })).toBeNull();
    expect(evaluateAlerts(calm, { ...ctx, twa: 105.5, twaCov: 300 }).CO_TWA?.[1]).toBe("CO 15-MIN TWA HIGH: 106 ppm");
  });

  it("Air quality (MQ135 index): P1 above 300", () => {
    expect(severityOf("AIR", { aq: 300 })).toBeNull();
    expect(severityOf("AIR", { aq: 300.4 })).toBe(1);
    expect(evaluateAlerts({ ...calm, aq: 320.5 }, ctx).AIR?.[1]).toBe("AIR QUALITY HAZARDOUS: index 320");
  });

  it("Possible fire/smoke: heat index >= 39.4 °C and (index > 200 or CO > 35 ppm)", () => {
    expect(severityOf("FIRE_SUSPECTED", { heatIndex: 39.4, aq: 201 })).toBe(1);
    expect(severityOf("FIRE_SUSPECTED", { heatIndex: 39.4, co: 35.1 })).toBe(1);
    expect(severityOf("FIRE_SUSPECTED", { heatIndex: 39.3, aq: 250, co: 80 })).toBeNull();
    expect(severityOf("FIRE_SUSPECTED", { heatIndex: 45, aq: 200, co: 35 })).toBeNull();
    expect(evaluateAlerts({ ...calm, heatIndex: 42.2, co: 39.9, aq: 155 }, ctx).FIRE_SUSPECTED?.[1]).toBe(
      "POSSIBLE FIRE/SMOKE: heat index 42.2°C, CO 39.9 ppm, AQI 155",
    );
  });

  it("SpO2: P1 below 94 %, P0 below 90 %", () => {
    expect(severityOf("SPO2", { spo2: 94 })).toBeNull();
    expect(severityOf("SPO2", { spo2: 93.9 })).toBe(1);
    expect(severityOf("SPO2", { spo2: 90 })).toBe(1);
    expect(severityOf("SPO2", { spo2: 89.9 })).toBe(0);
    expect(severityOf("SPO2", { spo2: 0 })).toBeNull(); // no signal
    expect(severityOf("SPO2", { spo2: -1 })).toBeNull(); // calibrating
  });

  it("Heart rate: P1 above 150 or below 40 bpm, P0 above 170 bpm", () => {
    expect(severityOf("HR", { hr: 150 })).toBeNull();
    expect(severityOf("HR", { hr: 150.1 })).toBe(1);
    expect(severityOf("HR", { hr: 170 })).toBe(1);
    expect(severityOf("HR", { hr: 170.1 })).toBe(0);
    expect(severityOf("HR", { hr: 40 })).toBeNull();
    expect(severityOf("HR", { hr: 39.9 })).toBe(1);
    expect(severityOf("HR", { hr: 0 })).toBeNull();
    expect(evaluateAlerts({ ...calm, hr: 175 }, ctx).HR?.[1]).toBe("HR CRITICAL: 175 bpm");
  });

  it("Core temperature (estimated from HR): P1 above 38.5 °C, P0 above 39.5 °C", () => {
    expect(severityOf("CORE_TEMP", { coreTempEst: 38.5 })).toBeNull();
    expect(severityOf("CORE_TEMP", { coreTempEst: 38.51 })).toBe(1);
    expect(severityOf("CORE_TEMP", { coreTempEst: 39.5 })).toBe(1);
    expect(severityOf("CORE_TEMP", { coreTempEst: 39.51 })).toBe(0);
    expect(evaluateAlerts({ ...calm, coreTempEst: 38.62 }, ctx).CORE_TEMP?.[1]).toBe("CORE TEMP (EST) HIGH: 38.6°C");
  });

  it("Heat index: P1 at 39.4 °C, P0 at 51.7 °C", () => {
    expect(severityOf("HEAT", { heatIndex: 39.3 })).toBeNull();
    expect(severityOf("HEAT", { heatIndex: 39.4 })).toBe(1);
    expect(severityOf("HEAT", { heatIndex: 51.6 })).toBe(1);
    expect(severityOf("HEAT", { heatIndex: 51.7 })).toBe(0);
    expect(evaluateAlerts({ ...calm, heatIndex: 42.4 }, ctx).HEAT?.[1]).toBe("HEAT DANGER: heat index 42.4°C");
  });

  it("Arm strap offline: P1 while the chest reports the arm silent", () => {
    expect(evaluateAlerts({ ...calm, armOk: false }, ctx).ARM_LINK).toEqual([1, "ARM STRAP OFFLINE"]);
    expect(evaluateAlerts({ ...calm, sensors: { imu: false } }, ctx).ARM_IMU).toEqual([1, "ARM IMU OFFLINE"]);
  });

  it("Gas rules are held while the MQ heaters warm up", () => {
    const c = evaluateAlerts({ ...calm, mqWarmupS: 120, co: 250, coSat: true, aq: 400, heatIndex: 45 }, { ...ctx, twa: 90 });
    expect(c.CO).toBeUndefined();
    expect(c.CO_SENSOR).toBeUndefined();
    expect(c.CO_TWA).toBeUndefined();
    expect(c.AIR).toBeUndefined();
    expect(c.FIRE_SUSPECTED).toBeUndefined();
    expect(c.HEAT?.[0]).toBe(1); // heat comes from the arm strap, not the MQ sensors
  });

  it("Link lost: P1 after 20 s without data, P0 if the last state was P0 or a fall is active", () => {
    const run = (priority: Severity, fallActive: boolean, silentS: number) => {
      const st = { alerts: new Map<AlertType, AlertState>(), lastPacket: 100, priority, fallActive, linkLost: false };
      const events: PendingEvent[] = [];
      watchLink(st, 100 + silentS, events);
      return events;
    };
    expect(run(2, false, 19)).toEqual([]);
    expect(run(2, false, 20)[0]).toMatchObject({ type: "LINK", priority: 1, event: "raised", reason: "LINK LOST: no data for 20 s" });
    expect(run(0, false, 25)[0]).toMatchObject({ priority: 0 });
    expect(run(1, true, 25)[0]).toMatchObject({ priority: 0 });
    expect(fmtAge(150)).toBe("2 min");
    expect(fmtAge(7500)).toBe("2h05m");
  });
});

describe("alert state machine", () => {
  const step = (alerts: Map<AlertType, AlertState>, target: readonly [Severity, string] | null, t: number) => {
    const ev: PendingEvent[] = [];
    stepAlert(alerts, "HR", target, t, ev);
    return ev.map((e) => `${e.event}:P${e.priority}`);
  };

  it("raises, escalates at once, re-logs as ongoing every 2 minutes and clears after a 10 s hold", () => {
    const a = new Map<AlertType, AlertState>();
    expect(step(a, [1, "HR HIGH: 155 bpm"], 0)).toEqual(["raised:P1"]);
    expect(step(a, [0, "HR CRITICAL: 171 bpm"], 5)).toEqual(["changed:P0"]);
    expect(step(a, [0, "HR CRITICAL: 174 bpm"], 124)).toEqual([]);
    expect(step(a, [0, "HR CRITICAL: 175 bpm"], 125)).toEqual(["ongoing:P0"]);
    expect(a.get("HR")?.sinceT).toBe(0); // the raise time stays
    expect(step(a, null, 130)).toEqual([]);
    expect(step(a, null, 139)).toEqual([]);
    expect(step(a, null, 140)).toEqual(["cleared:P0"]);
    expect(a.has("HR")).toBe(false);
  });

  it("downgrades only after the weaker condition holds for 10 s, keeping the stronger reason until then", () => {
    const a = new Map<AlertType, AlertState>();
    step(a, [0, "HR CRITICAL: 175 bpm"], 0);
    expect(step(a, [1, "HR HIGH: 160 bpm"], 1)).toEqual([]);
    expect(a.get("HR")?.reason).toBe("HR CRITICAL: 175 bpm");
    expect(step(a, [1, "HR HIGH: 158 bpm"], 11)).toEqual(["changed:P1"]);
    expect(a.get("HR")?.reason).toBe("HR HIGH: 158 bpm");
  });

  it("restarts the clear hold when the condition returns", () => {
    const a = new Map<AlertType, AlertState>();
    step(a, [1, "x"], 0);
    step(a, null, 1);
    step(a, [1, "x"], 5);
    expect(step(a, null, 12)).toEqual([]);
    expect(step(a, null, 22)).toEqual(["cleared:P1"]);
  });

  it("clears FALL at once, with no hold", () => {
    const a = new Map<AlertType, AlertState>();
    const ev: PendingEvent[] = [];
    stepAlert(a, "FALL", [0, "FALL DETECTED"], 0, ev);
    stepAlert(a, "FALL", null, 1, ev);
    expect(ev.map((e) => e.event)).toEqual(["raised", "cleared"]);
  });

  it("ranks the responder by health, environment and arm-link alerts only", () => {
    const a = new Map<AlertType, AlertState>();
    const mk = (severity: Severity): AlertState => ({
      severity,
      reason: "",
      sinceT: 0,
      lastLoggedT: 0,
      clearPendingSince: null,
      downPendingSince: null,
    });
    a.set("CO_SENSOR", mk(1));
    a.set("LINK", mk(0));
    expect(responderPriority(a)).toBe(2);
    a.set("ARM_LINK", mk(1));
    expect(responderPriority(a)).toBe(1);
    a.set("SPO2", mk(0));
    expect(responderPriority(a)).toBe(0);
  });
});

describe("backend ingest", () => {
  const reading = (over: Partial<Reading>): Reading => ({
    id: "HALO-01",
    seq: 1,
    hr: 80,
    spo2: 98,
    skin: true,
    stillS: 0,
    temp: 25,
    hum: 55,
    co: 5,
    coSat: false,
    aq: 52,
    armOk: true,
    armSensors: 15,
    lat: 12.9414,
    lon: 77.566,
    gpsFresh: true,
    gpsHdop: 1.1,
    fall: false,
    ...over,
  });

  it("holds an HR alert while the arm strap is offline instead of clearing it", () => {
    const b = new Backend();
    expect(b.ingest(reading({ hr: 175 }), 1).map((e) => e.type)).toEqual(["HR"]);
    const offline = b.ingest(reading({ armOk: false }), 2);
    expect(offline.map((e) => `${e.type}:${e.event}`)).toEqual(["ARM_LINK:raised"]);
    for (let t = 3; t < 30; t++) b.ingest(reading({ armOk: false }), t);
    expect(b.responders.get("HALO-01")?.alerts.has("HR")).toBe(true);
    expect(b.responders.get("HALO-01")?.live?.hr).toBeUndefined();
  });

  it("keeps a fall latched while the arm strap is silent", () => {
    const b = new Backend();
    b.ingest(reading({ fall: true }), 1);
    b.ingest(reading({ armOk: false, fall: false }), 2);
    expect(b.responders.get("HALO-01")?.fallActive).toBe(true);
    b.ingest(reading({ fall: false }), 3);
    expect(b.responders.get("HALO-01")?.fallActive).toBe(false);
  });

  it("clears gas alerts with the warm-up reason when the MQ sensors restart", () => {
    const b = new Backend();
    b.ingest(reading({ co: 80 }), 1);
    const ev = b.ingest(reading({ co: 80, mqWarmupS: 150 }), 2);
    expect(ev).toEqual([expect.objectContaining({ type: "CO", event: "cleared", reason: "sensor warming up" })]);
  });

  it("clears LINK on the next packet and opens map hazards at the responder", () => {
    const b = new Backend();
    b.ingest(reading({ co: 60 }), 1);
    expect(b.watchdog(25).map((e) => e.type)).toEqual(["LINK"]);
    expect(b.responders.get("HALO-01")?.live?.linkLost).toBe(true);
    const ev = b.ingest(reading({ co: 60 }), 26);
    expect(ev.map((e) => `${e.type}:${e.event}`)).toContain("LINK:cleared");
    expect(b.hazards.filter((h) => h.active).map((h) => h.type)).toEqual(["CO"]);
  });

  it("splits a hazard when the responder moves more than 30 m", () => {
    const b = new Backend();
    b.ingest(reading({ co: 60 }), 1);
    b.ingest(reading({ co: 70, lat: 12.9414 + 40 / 110_574 }), 2);
    const co = b.hazards.filter((h) => h.type === "CO");
    expect(co).toHaveLength(2);
    expect(co[0]).toMatchObject({ active: false, peak: 70 });
    expect(co[1]).toMatchObject({ active: true, value: 70 });
  });
});
