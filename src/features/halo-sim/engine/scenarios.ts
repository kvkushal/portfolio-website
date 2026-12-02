import { clamp, pyInt, pyRound } from "./pyround";
import {
  ARM_DROPOUT,
  CO_CEILING_PPM,
  FALL_CLEARED_S,
  FALL_IMPACT_S,
  INDOOR_GPS,
  M_PER_DEG_LAT,
  RADIO_SHADOW,
  SHIFT_PHASES,
  SPEED_M_S,
  aqPinMv,
  coPinMv,
  inWindow,
  nearestPathDistance,
  newArmState,
  pathPoint,
  shiftArm,
  shiftGas,
  shiftPhaseAt,
  type ArmState,
  type Noise,
} from "./simulator";
import type { Reading } from "./types";

/**
 * Site scenarios. Each one replays a segment of simulator.py's 30-minute
 * shift on one responder, starting where the README's --start entry points
 * start it (2:00 hard work, 12:00 smoke and CO, 18:00 fall, 28:00 radio
 * shadow). The segment drives only the channels it is about; everything else
 * stays on the responder's nominal stream, so one button shows one alert path.
 */

/** Scenario names from the page-action bus (src/lib/actions.ts), plus the arm-strap dropout. */
export const SIM_SCENARIOS = ["calm", "fall", "co-leak", "heat-stress", "link-loss", "arm-dropout"] as const;
export type SimScenario = (typeof SIM_SCENARIOS)[number];

export const RESPONDER_IDS = ["HALO-01", "HALO-02", "HALO-03"] as const;
export type ResponderId = (typeof RESPONDER_IDS)[number];

/**
 * Where each responder stands: the README's three-responder recipe
 * (HALO-01 at the simulator's base, HALO-02 at 12.94232, 77.56593, HALO-03 at
 * 12.94211, 77.56683).
 */
export const RESPONDER_HOMES: Record<ResponderId, readonly [number, number]> = {
  "HALO-01": [12.9414, 77.566],
  "HALO-02": [12.94232, 77.56593],
  "HALO-03": [12.94211, 77.56683],
};

export type ScenarioChannel = "body" | "radio" | "arm";

export interface ScenarioDef {
  name: SimScenario;
  /** Responder it runs on unless the caller picks one. */
  target: ResponderId | null;
  /** Which part of the data path it drives; one "body" scenario per responder at a time. */
  channel: ScenarioChannel | null;
  durationS: number;
  /** Clear a running MQ warm-up so CO and air alerts are not held. */
  skipsWarmup: boolean;
  /** The simulator.py shift segment it replays. */
  source: string;
}

const SMOKE = SHIFT_PHASES[2];
const WORK = SHIFT_PHASES[1];

export const SCENARIOS: Record<SimScenario, ScenarioDef> = {
  calm: {
    name: "calm",
    target: null,
    channel: null,
    durationS: 0,
    skipsWarmup: false,
    source: "nominal mode: routine telemetry, no alert fires",
  },
  fall: {
    name: "fall",
    target: "HALO-02",
    channel: "body",
    durationS: 120,
    skipsWarmup: false,
    source: "--start 18:00: impact, 75 s motionless with the fall latched, then getting up",
  },
  "co-leak": {
    name: "co-leak",
    target: "HALO-01",
    channel: "body",
    durationS: SMOKE.end - SMOKE.start + (1155 - 1080),
    skipsWarmup: true,
    source: "--start 12:00: CO 40 to 260 ppm (the MQ7 saturates at 230), air index 150 to 322, walking 1 m/s",
  },
  "heat-stress": {
    name: "heat-stress",
    target: "HALO-03",
    channel: "body",
    durationS: WORK.end - WORK.start + 240,
    skipsWarmup: false,
    source: "--start 2:00: HR 150 to 178, bursts with PPG motion hold, heat index rising to about 42 °C, GPS stale indoors",
  },
  "link-loss": {
    name: "link-loss",
    target: "HALO-01",
    channel: "radio",
    durationS: RADIO_SHADOW[1] - RADIO_SHADOW[0],
    skipsWarmup: false,
    source: "--start 28:00: 35 s radio shadow, nothing reaches the gateway",
  },
  "arm-dropout": {
    name: "arm-dropout",
    target: "HALO-02",
    channel: "arm",
    durationS: ARM_DROPOUT[1] - ARM_DROPOUT[0],
    skipsWarmup: false,
    source: "26:00: the arm strap goes silent for 20 s",
  },
};

export interface Geo {
  /** Route origin for the walking segment (the responder's home). */
  home: readonly [number, number];
  mPerDegLon: number;
}

export interface SegmentContext {
  /** Seconds since the scenario began: 1 on its first tick. */
  u: number;
  dt: number;
  step: number;
  noise: Noise;
  geo: Geo;
}

/** A running scenario segment on one responder. apply() rewrites the nominal reading in place. */
export interface Segment {
  readonly def: ScenarioDef;
  readonly startT: number;
  apply(p: Reading, ctx: SegmentContext): void;
  /** Where the responder should stand once the segment ends (it may have walked). */
  readonly endPosition: readonly [number, number] | null;
}

function toLocal(geo: Geo, lat: number, lon: number): [number, number] {
  return [(lon - geo.home[1]) * geo.mPerDegLon, (lat - geo.home[0]) * M_PER_DEG_LAT];
}

function gpsFix(p: Reading, ctx: SegmentContext, east: number, north: number): [number, number] {
  const n = ctx.noise;
  const lat = pyRound(ctx.geo.home[0] + (north + n(0.8)) / M_PER_DEG_LAT, 7);
  const lon = pyRound(ctx.geo.home[1] + (east + n(0.8)) / ctx.geo.mPerDegLon, 7);
  p.lat = lat;
  p.lon = lon;
  p.gpsFresh = true;
  p.gpsUart = true;
  p.gpsAgeS = pyInt(ctx.step % 2);
  p.gpsSats = 7 + (ctx.step % 3);
  p.gpsHdop = pyRound(clamp(1.1 + n(0.12), 0.8, 1.6), 1);
  p.alt = pyRound(905.0 + n(1.5), 1);
  return [lat, lon];
}

function setGas(p: Reading, coTrue: number, aqi: number): void {
  const co = Math.min(coTrue, CO_CEILING_PPM);
  p.co = pyRound(co, 1);
  p.coRawMv = coPinMv(co);
  p.coSat = coTrue >= CO_CEILING_PPM;
  const aq = clamp(aqi, 0, 500);
  p.aq = pyRound(aq, 1);
  p.aqRawMv = aqPinMv(aq);
}

/** Fall: the shift "fall" and "recovery" arm model (impact, stillness, latch, getting up). */
class FallSegment implements Segment {
  private readonly arm: ArmState = newArmState();
  readonly endPosition = null;
  constructor(
    readonly def: ScenarioDef,
    readonly startT: number,
  ) {}

  apply(p: Reading, ctx: SegmentContext): void {
    const t = FALL_IMPACT_S + ctx.u; // as --start 18:00: the impact comes on the first tick
    const arm = shiftArm(this.arm, t, shiftPhaseAt(t), ctx.dt, ctx.step, ctx.noise);
    p.activityMg = arm.activityMg;
    p.stillS = arm.stillS;
    p.accel = arm.accel;
    p.fall = arm.fall;
    p.skin = true;
    p.ppgMotion = false;
  }
}

/** Fall latch end, relative to the scenario start (for tests and captions). */
export const FALL_LATCH_END_U = FALL_CLEARED_S - FALL_IMPACT_S;

/** CO leak: the shift smoke-phase gas model while walking the route, then the decay that follows it. */
class CoLeakSegment implements Segment {
  private dist: number | null = null;
  private last: [number, number] | null = null;
  constructor(
    readonly def: ScenarioDef,
    readonly startT: number,
  ) {}

  get endPosition(): readonly [number, number] | null {
    return this.last;
  }

  apply(p: Reading, ctx: SegmentContext): void {
    const t = SMOKE.start + ctx.u;
    const ph = shiftPhaseAt(t);
    if (this.dist === null) {
      const [e, nn] = p.lat !== undefined && p.lon !== undefined ? toLocal(ctx.geo, p.lat, p.lon) : [0, 0];
      this.dist = nearestPathDistance(e, nn);
    }
    this.dist += SPEED_M_S[ph] * ctx.dt;
    const [east, north] = pathPoint(this.dist);
    this.last = gpsFix(p, ctx, east, north);
    const [coTrue, aqi] = shiftGas(t, ctx.noise);
    setGas(p, coTrue, aqi);
    if (ph === "smoke") {
      p.rssi = pyRound(clamp(-80 + ctx.noise(4), -120, -40), 1);
      p.snr = pyRound(clamp(5.0 + ctx.noise(1.5), -10, 12), 1);
    }
  }
}

/** Heat stress: the shift "work" phase, then a recovery rest back to the nominal values. */
class HeatStressSegment implements Segment {
  private readonly arm: ArmState = newArmState();
  private lastFix: [number, number] | null = null;
  private workEnd: { hr: number; temp: number; hum: number } | null = null;
  readonly endPosition = null;
  constructor(
    readonly def: ScenarioDef,
    readonly startT: number,
  ) {}

  apply(p: Reading, ctx: SegmentContext): void {
    const n = ctx.noise;
    const t = WORK.start + ctx.u;
    if (t < WORK.end) {
      const arm = shiftArm(this.arm, t, "work", ctx.dt, ctx.step, n);
      Object.assign(p, arm);
      p.armLossPct = pyInt(clamp(5 + n(1.5), 0, 12));
      p.rssi = pyRound(clamp(-88 + n(3), -120, -40), 1);
      p.snr = pyRound(clamp(2.0 + n(1.5), -10, 12), 1);
      const [coTrue, aqi] = shiftGas(t, n);
      setGas(p, coTrue, aqi);
      if (inWindow(t, INDOOR_GPS) && this.lastFix) {
        // hard work inside a structure: the chest keeps the last fix and reports its age
        p.lat = this.lastFix[0];
        p.lon = this.lastFix[1];
        p.gpsFresh = false;
        p.gpsAgeS = pyInt(t - INDOOR_GPS[0]);
        delete p.gpsSats;
        delete p.gpsHdop;
      } else if (p.lat !== undefined && p.lon !== undefined) {
        this.lastFix = [p.lat, p.lon];
      }
      this.workEnd = { hr: arm.hr, temp: arm.temp, hum: arm.hum };
      return;
    }
    // Recovery rest (the shift "recovery" arm model), HR decaying with its 70 s time constant.
    const u = t - WORK.end;
    const arm = shiftArm(this.arm, 1155 + u, "recovery", ctx.dt, ctx.step, n);
    const end = this.workEnd ?? { hr: arm.hr, temp: arm.temp, hum: arm.hum };
    const base = { hr: p.hr ?? 80, temp: p.temp ?? 25, hum: p.hum ?? 55 };
    const f = Math.min(1, u / (this.def.durationS - (WORK.end - WORK.start)));
    p.activityMg = arm.activityMg;
    p.stillS = arm.stillS;
    p.accel = arm.accel;
    p.hr = pyRound(base.hr + (end.hr - base.hr) * Math.exp(-u / 70.0));
    p.temp = pyRound(end.temp + (base.temp - end.temp) * f, 2);
    p.hum = pyRound(end.hum + (base.hum - end.hum) * f, 1);
  }
}

/** Nothing to change in the reading: the engine drops (radio) or withholds (arm) packets. */
class PassSegment implements Segment {
  readonly endPosition = null;
  constructor(
    readonly def: ScenarioDef,
    readonly startT: number,
  ) {}
  apply(): void {}
}

export function startSegment(name: Exclude<SimScenario, "calm">, startT: number): Segment {
  const def = SCENARIOS[name];
  switch (name) {
    case "fall":
      return new FallSegment(def, startT);
    case "co-leak":
      return new CoLeakSegment(def, startT);
    case "heat-stress":
      return new HeatStressSegment(def, startT);
    case "link-loss":
    case "arm-dropout":
      return new PassSegment(def, startT);
  }
}
