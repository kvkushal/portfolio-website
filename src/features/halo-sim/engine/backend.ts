import {
  MQ_ALERT_TYPES,
  MQ_WARMUP_REASON,
  PACKET_ALERT_TYPES,
  activeAlertList,
  armInputKnown,
  clearAlertNow,
  evaluateAlerts,
  holdAlert,
  mqWarming,
  responderPriority,
  stepAlert,
  watchLink,
  type AlertState,
  type PendingEvent,
} from "./alerts";
import { SessionAccumulator } from "./analytics";
import {
  CoreTempEstimator,
  TWA_WINDOW_S,
  computeHeatIndex,
  computePsi,
  gpsDerived,
  haversineM,
  hrMaxForAge,
  twaUpdate,
  type TwaSample,
} from "./derived";
import { pyRound } from "./pyround";
import {
  HAZARD_TYPES,
  type AlertEvent,
  type AlertType,
  type Hazard,
  type HazardType,
  type HistoryPoint,
  type LiveRecord,
  type Reading,
  type SensorFlags,
  type Severity,
} from "./types";

/**
 * The HALO backend's per-reading processing (backend.py process_and_store and
 * the link watchdog), writing to memory instead of Firebase: live record,
 * alert log, map hazards, chart history and analytics.
 */

type NumKind = "int" | "float";

/** backend.py FIELDS for the numeric telemetry: kind, range and decimals. */
const NUM_FIELDS: Partial<Record<keyof Reading, readonly [NumKind, number, number, number]>> = {
  seq: ["int", 0, 65535, 0],
  lat: ["float", -90, 90, 7],
  lon: ["float", -180, 180, 7],
  alt: ["float", -1000, 20000, 1],
  gpsAgeS: ["int", 0, 65535, 0],
  gpsSats: ["int", 0, 255, 0],
  gpsHdop: ["float", 0, 99.9, 1],
  hr: ["float", -1, 250, 1],
  spo2: ["float", -1, 100, 1],
  ppgQ: ["int", 0, 100, 0],
  activityMg: ["int", 0, 65535, 0],
  stillS: ["int", 0, 65535, 0],
  temp: ["float", -40, 85, 2],
  hum: ["float", 0, 100, 2],
  pressure: ["float", 300, 1100, 1],
  bmeAlt: ["float", -1000, 10000, 1],
  accel: ["float", 0, 50, 3],
  co: ["float", 0, 2000, 1],
  coRawMv: ["int", 0, 5000, 0],
  aq: ["float", 0, 500, 1],
  aqRawMv: ["int", 0, 5000, 0],
  mqWarmupS: ["int", 0, 255, 0],
  armLossPct: ["int", 0, 100, 0],
  armSensors: ["int", 0, 255, 0],
  rssi: ["float", -200, 50, 1],
  snr: ["float", -50, 50, 1],
};

/** Arm-strap values: unknown while arm_ok is false. */
const ARM_FIELDS = [
  "hr",
  "spo2",
  "ppgQ",
  "skin",
  "ppgMotion",
  "activityMg",
  "stillS",
  "temp",
  "hum",
  "pressure",
  "bmeAlt",
  "accel",
] as const satisfies readonly (keyof Reading)[];
const IMU_FIELDS = ["activityMg", "stillS", "accel"] as const satisfies readonly (keyof Reading)[];
const ARM_SENS_IMU = 0x01;

/** _canonicalize + _finalize: typed, rounded and range-checked; arm fields dropped while the arm is offline. */
export function normalizeReading(raw: Reading): Reading {
  const d: Reading = { ...raw };
  for (const key of Object.keys(NUM_FIELDS) as (keyof Reading)[]) {
    const spec = NUM_FIELDS[key];
    const v = d[key];
    if (spec === undefined || v === undefined) continue;
    const [, lo, hi, dec] = spec;
    if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) {
      delete d[key];
      continue;
    }
    Object.assign(d, { [key]: pyRound(v, dec) });
  }
  if (d.armOk === false) {
    for (const k of ARM_FIELDS) delete d[k];
    delete d.armSensors;
  }
  if (d.armSensors !== undefined && (d.armSensors & ARM_SENS_IMU) === 0) {
    for (const k of IMU_FIELDS) delete d[k];
  }
  return d;
}

const HAZARD_SPLIT_M = 30.0;
const HAZARD_UNKNOWN_ACC_M = 100;
export const HAZARD_MIN_RADIUS_M = 20;

/** Per-responder backend state (backend.py Responder). */
export class ResponderState {
  readonly core = new CoreTempEstimator();
  readonly coHist: TwaSample[] = [];
  twa: number | null = null;
  twaCov = 0;
  fallActive = false;
  readonly alerts = new Map<AlertType, AlertState>();
  priority: Severity = 2;
  lastPacket: number | null = null;
  linkLost = false;
  pos: { lat: number; lon: number; acc: number | null } | null = null;
  /** The open hazard of each type. */
  readonly hazards = new Map<HazardType, Hazard>();
  live: LiveRecord | null = null;
  history: HistoryPoint[] = [];
  readonly session: SessionAccumulator;
  readonly hrMax: number;

  constructor(
    readonly id: string,
    startT: number,
    age: number,
    clockOffsetS: number,
  ) {
    this.hrMax = hrMaxForAge(age);
    this.session = new SessionAccumulator(startT, this.hrMax, clockOffsetS);
  }
}

export interface BackendOptions {
  /** Responder age for HRmax and the HR zones (HALO_PROFILE_AGE, default 30). */
  age?: number;
  /** Readings kept per responder for charts and the map trail. */
  historyLimit?: number;
  /** Map hazards kept (active and cleared). */
  hazardLimit?: number;
  /** Wall-clock seconds at simulation time 0 (minute alignment for analytics). */
  clockOffsetS?: number;
  bench?: boolean;
}

export class Backend {
  readonly responders = new Map<string, ResponderState>();
  /** Map hazards, oldest first. */
  hazards: Hazard[] = [];
  private eventSeq = 0;
  private hazardSeq = 0;
  private readonly age: number;
  private readonly historyLimit: number;
  private readonly hazardLimit: number;
  private readonly clockOffsetS: number;
  private readonly bench: boolean;

  constructor(opts: BackendOptions = {}) {
    this.age = opts.age ?? 30;
    this.historyLimit = opts.historyLimit ?? 900;
    this.hazardLimit = opts.hazardLimit ?? 120;
    this.clockOffsetS = opts.clockOffsetS ?? 0;
    this.bench = opts.bench ?? false;
  }

  responder(id: string, now: number): ResponderState {
    let st = this.responders.get(id);
    if (!st) {
      st = new ResponderState(id, now, this.age, this.clockOffsetS);
      this.responders.set(id, st);
    }
    return st;
  }

  private stamp(st: ResponderState, now: number, pending: PendingEvent[]): AlertEvent[] {
    return pending.map((e) => ({ ...e, id: ++this.eventSeq, t: now, responderId: st.id }));
  }

  /** Process one reading at time `now`. Returns the alert events it caused. */
  ingest(raw: Reading, now: number): AlertEvent[] {
    const r = normalizeReading(raw);
    const st = this.responder(r.id, now);
    st.lastPacket = now;
    const armOk = r.armOk;

    if (r.fall === true) st.fallActive = true;
    else if (r.fall === false && armOk !== false) st.fallActive = false; // a silent arm cannot clear a fall

    // While the MQ sensors warm up, CO/AQ are not measurements: no TWA, alerts, hazards or analytics.
    const warming = mqWarming(r);
    [st.twa, st.twaCov] = twaUpdate(st.coHist, now, warming || r.co === undefined ? null : r.co);
    const twaPartial = st.twa === null ? null : st.twaCov < TWA_WINDOW_S - 0.5;

    const heatIndex = r.temp !== undefined ? computeHeatIndex(r.temp, r.hum) : null;
    const hrFeed = r.hr !== undefined && r.hr > 0 && armOk !== false ? r.hr : null;
    const core = st.core.update(hrFeed, now);
    const psi = computePsi(r.hr, core);

    const [plausible, gpsOk, acc] = gpsDerived(r);
    if (plausible && r.lat !== undefined && r.lon !== undefined) st.pos = { lat: r.lat, lon: r.lon, acc };

    const sensors: SensorFlags = { chestBatt: false };
    if (r.armSensors !== undefined) {
      sensors.imu = (r.armSensors & 1) !== 0;
      sensors.bme = (r.armSensors & 2) !== 0;
      sensors.ppg = (r.armSensors & 4) !== 0;
      sensors.armBatt = (r.armSensors & 8) !== 0;
    }
    if (r.gpsUart !== undefined) sensors.gpsUart = r.gpsUart;

    const rec: LiveRecord = {
      ...liveFields(r),
      t: now,
      source: "simulator",
      priority: st.priority,
      linkLost: false,
      fall: st.fallActive,
      twaCo: st.twa,
      twaPartial,
      heatIndex,
      coreTempEst: core,
      psi,
      gpsOk,
      gpsAccM: acc,
      sensors,
      activeAlerts: [],
      mqWarmupS: warming ? r.mqWarmupS : undefined,
    };
    if (!plausible) {
      delete rec.lat;
      delete rec.lon;
      delete rec.alt;
    }

    // Alerts: the next packet always clears LINK, then every other type is re-evaluated.
    const pending: PendingEvent[] = [];
    clearAlertNow(st.alerts, "LINK", pending);
    st.linkLost = false;
    const conds = evaluateAlerts(rec, { fallActive: st.fallActive, twa: st.twa, twaCov: st.twaCov, bench: this.bench });
    const before = new Map<AlertType, Severity>();
    for (const [type, a] of st.alerts) before.set(type, a.severity);
    for (const type of PACKET_ALERT_TYPES) {
      if (warming && MQ_ALERT_TYPES.includes(type)) clearAlertNow(st.alerts, type, pending, MQ_WARMUP_REASON);
      else if (!armInputKnown(rec, type)) holdAlert(st.alerts, type, now, pending);
      else stepAlert(st.alerts, type, conds[type], now, pending);
    }
    const escalated = new Set<AlertType>();
    for (const [type, a] of st.alerts) {
      const b = before.get(type);
      if (b !== undefined && a.severity < b) escalated.add(type);
    }
    st.priority = responderPriority(st.alerts);
    rec.priority = st.priority;
    rec.activeAlerts = activeAlertList(st.alerts);

    const measured: LiveRecord = warming ? { ...rec, co: undefined, aq: undefined, coSat: undefined } : rec;
    this.updateHazards(st, measured, now, gpsOk);

    const events = this.stamp(st, now, pending);
    st.session.add({ ...measured, twaCov: st.twaCov }, events);
    st.live = rec;
    st.history = appendCapped(st.history, historyPoint(measured), this.historyLimit);
    return events;
  }

  /** The link watchdog (every 5 s): LINK for silent responders; closes analytics minutes. */
  watchdog(now: number): AlertEvent[] {
    const out: AlertEvent[] = [];
    for (const st of this.responders.values()) {
      const pending: PendingEvent[] = [];
      const wasLost = st.linkLost;
      watchLink(st, now, pending);
      const events = this.stamp(st, now, pending);
      if (events.length) st.session.addEvents(events);
      if (st.live && (events.length || st.linkLost !== wasLost)) {
        st.live = { ...st.live, linkLost: st.linkLost, activeAlerts: activeAlertList(st.alerts) };
      }
      st.session.tick(now);
      out.push(...events);
    }
    return out;
  }

  private updateHazards(st: ResponderState, r: LiveRecord, now: number, gpsOk: boolean): void {
    const pos = st.pos;
    for (const type of HAZARD_TYPES) {
      const a = st.alerts.get(type);
      const h = st.hazards.get(type);
      if (!a) {
        if (h) this.closeHazard(st, type, now);
        continue;
      }
      const value = hazardValue(type, r);
      const sat = type === "CO" ? r.coSat === true : undefined;
      if (!h) {
        if (pos) this.openHazard(st, type, a.severity, value, pos, !gpsOk, now, sat);
        continue;
      }
      let next: Hazard = { ...h, severity: a.severity, lastT: now };
      if (value !== null) next = { ...next, value, peak: h.peak === null ? value : Math.max(h.peak, value) };
      if (sat && !h.sat) next = { ...next, sat: true }; // stays true: the peak is then a lower bound
      st.hazards.set(type, next);
      this.replaceHazard(next);
      if (pos && gpsOk && haversineM(h.lat, h.lon, pos.lat, pos.lon) > HAZARD_SPLIT_M) {
        // moved more than 30 m: close here, open at the new point
        this.closeHazard(st, type, now);
        this.openHazard(st, type, a.severity, value, pos, !gpsOk, now, sat);
      }
    }
  }

  private openHazard(
    st: ResponderState,
    type: HazardType,
    severity: Severity,
    value: number | null,
    pos: { lat: number; lon: number; acc: number | null },
    posStale: boolean,
    now: number,
    sat: boolean | undefined,
  ): void {
    const hazard: Hazard = {
      id: ++this.hazardSeq,
      responderId: st.id,
      type,
      severity,
      value,
      peak: value,
      lat: pos.lat,
      lon: pos.lon,
      accM: pos.acc ?? HAZARD_UNKNOWN_ACC_M,
      posStale,
      startT: now,
      lastT: now,
      active: true,
      ...(sat !== undefined ? { sat } : {}),
    };
    st.hazards.set(type, hazard);
    this.hazards = [...this.hazards, hazard];
    if (this.hazards.length > this.hazardLimit) {
      // drop the oldest cleared hazard first
      const i = this.hazards.findIndex((x) => !x.active);
      this.hazards = this.hazards.filter((_, j) => j !== (i >= 0 ? i : 0));
    }
  }

  private closeHazard(st: ResponderState, type: HazardType, now: number): void {
    const h = st.hazards.get(type);
    if (!h) return;
    st.hazards.delete(type);
    this.replaceHazard({ ...h, active: false, lastT: now });
  }

  private replaceHazard(next: Hazard): void {
    this.hazards = this.hazards.map((x) => (x.id === next.id ? next : x));
  }
}

/** The live-record fields (backend LIVE_FIELDS) that come straight from the reading. */
function liveFields(r: Reading): Omit<Reading, "armSensors" | "gpsUart" | "fall"> {
  return {
    id: r.id,
    seq: r.seq,
    hr: r.hr,
    spo2: r.spo2,
    ppgQ: r.ppgQ,
    skin: r.skin,
    ppgMotion: r.ppgMotion,
    activityMg: r.activityMg,
    stillS: r.stillS,
    temp: r.temp,
    hum: r.hum,
    pressure: r.pressure,
    bmeAlt: r.bmeAlt,
    accel: r.accel,
    lat: r.lat,
    lon: r.lon,
    alt: r.alt,
    gpsFresh: r.gpsFresh,
    gpsSats: r.gpsSats,
    gpsHdop: r.gpsHdop,
    gpsAgeS: r.gpsAgeS,
    co: r.co,
    coRawMv: r.coRawMv,
    coSat: r.coSat,
    aq: r.aq,
    aqRawMv: r.aqRawMv,
    mqWarmupS: r.mqWarmupS,
    armOk: r.armOk,
    armLossPct: r.armLossPct,
    rssi: r.rssi,
    snr: r.snr,
  };
}

function hazardValue(type: HazardType, r: LiveRecord): number | null {
  switch (type) {
    case "CO":
      return r.co ?? null;
    case "AIR":
      return r.aq ?? null;
    case "HEAT":
    case "FIRE_SUSPECTED":
      return r.heatIndex;
    case "NO_MOTION":
      return r.stillS ?? null;
    case "FALL":
      return 1;
  }
}

/** dashboard lib/series.js point(): sentinels and unknown values become null. */
function historyPoint(r: LiveRecord): HistoryPoint {
  const pos = (v: number | undefined) => (v !== undefined && v > 0 ? v : null);
  const nonNeg = (v: number | null | undefined) => (v !== undefined && v !== null && v >= 0 ? v : null);
  return {
    t: r.t,
    hr: r.sensors.ppg === false ? null : pos(r.hr),
    spo2: r.sensors.ppg === false ? null : pos(r.spo2),
    core: r.coreTempEst !== null && r.coreTempEst > 0 ? r.coreTempEst : null,
    psi: nonNeg(r.psi),
    co: nonNeg(r.co),
    twa: nonNeg(r.twaCo),
    aq: nonNeg(r.aq),
    heat: r.sensors.bme === false ? null : r.heatIndex,
    temp: r.sensors.bme === false ? null : (r.temp ?? null),
    hum: r.sensors.bme === false ? null : pos(r.hum),
    act: r.sensors.imu === false ? null : nonNeg(r.activityMg),
    still: r.sensors.imu === false ? null : nonNeg(r.stillS),
    accel: r.sensors.imu === false ? null : pos(r.accel),
    lat: r.lat ?? null,
    lon: r.lon ?? null,
    gpsOk: r.gpsOk,
    accM: r.gpsAccM,
    coSat: r.coSat === true,
    priority: r.priority,
  };
}

function appendCapped<T>(list: readonly T[], item: T, limit: number): T[] {
  const start = list.length + 1 > limit ? list.length + 1 - limit : 0;
  const out = list.slice(start);
  out.push(item);
  return out;
}
