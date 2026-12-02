import {
  ACTIVITY_BANDS,
  HEAT_BANDS,
  PSI_BANDS,
  activityBand,
  heatBand,
  hrZone,
  psiBand,
  type ActivityBand,
  type HeatBand,
  type PsiBand,
} from "./derived";
import { pyRound } from "./pyround";
import { DISPLAY_BANDS, TH } from "./thresholds";
import type { Severity } from "./types";

/**
 * Per-minute and per-session analytics from backend.py ("ANALYTICS: MINUTES
 * AND SESSIONS"), kept in memory instead of Firebase, and the dashboard's
 * KPI tiles and insights (dashboard/src/analytics/metrics.js). Time-in-band
 * attribution follows the backend: the seconds between two readings go to the
 * bands of the earlier one, capped at 30 s.
 */

const DT_CAP_S = 30;
const SED_HR_MAX = 1440;
const REST_HR_MIN_MINUTES = 5;

interface Agg {
  n: number;
  sum: number;
  min: number | null;
  max: number | null;
}

const agg = (): Agg => ({ n: 0, sum: 0, min: null, max: null });

function aggAdd(a: Agg, v: number): void {
  a.n += 1;
  a.sum += v;
  if (a.min === null || v < a.min) a.min = v;
  if (a.max === null || v > a.max) a.max = v;
}

const aggAvg = (a: Agg): number | null => (a.n ? a.sum / a.n : null);

function maxOf(a: number | null, b: number | null | undefined): number | null {
  if (b === null || b === undefined) return a;
  return a === null ? b : Math.max(a, b);
}

/** The fields of a processed reading the accumulators read. */
export interface AnalyticsInput {
  t: number;
  hr?: number;
  spo2?: number;
  co?: number;
  coSat?: boolean;
  aq?: number;
  heatIndex: number | null;
  psi: number | null;
  activityMg?: number;
  rssi?: number;
  snr?: number;
  stillS?: number;
  twaCo: number | null;
  twaCov: number;
  coreTempEst: number | null;
  priority: Severity;
}

export interface AnalyticsEvent {
  type: string;
  event: "raised" | "changed" | "ongoing" | "cleared";
  priority: Severity;
}

interface MinuteAcc {
  key: number;
  n: number;
  hr: Agg;
  spo2: Agg;
  co: Agg;
  aq: Agg;
  heat: Agg;
  psi: Agg;
  act: Agg;
  stillMax: number | null;
  twa: number | null;
  core: number | null;
  priWorst: Severity | null;
  falls: number;
  noMotion: number;
}

/** One closed (or current) minute, as analytics/<id>/minutes/<minute> stores it. */
export interface MinuteDoc {
  /** Minute start, simulation seconds. */
  t: number;
  n: number;
  hrAvg: number | null;
  hrMin: number | null;
  hrMax: number | null;
  zone: number | null;
  spo2Avg: number | null;
  spo2Min: number | null;
  coAvg: number | null;
  coMax: number | null;
  aqAvg: number | null;
  aqMax: number | null;
  heatAvg: number | null;
  heatMax: number | null;
  psiAvg: number | null;
  psiMax: number | null;
  actAvg: number | null;
  twa: number | null;
  core: number | null;
  priWorst: Severity | null;
  falls: number;
  noMotion: number;
}

interface Prev {
  t: number;
  zone: number | null;
  psi: number | null;
  heat: number | null;
  co: number | null;
  coSat: boolean;
  aq: number | null;
  spo2: number | null;
  act: number | null;
}

/** analytics/<id>/sessions/<start>: the running session of one responder. */
export class SessionAccumulator {
  readonly startT: number;
  endT: number;
  n = 0;
  minutes = 0;
  private lastMinute: number | null = null;
  private hr = agg();
  private psi = agg();
  private co = agg();
  private spo2 = agg();
  private act = agg();
  private coreMax: number | null = null;
  private heatMax: number | null = null;
  private aqMax: number | null = null;
  private twaMax: number | null = null;
  private doseS = 0;
  private zonesS = [0, 0, 0, 0, 0, 0];
  private psiS = Object.fromEntries(PSI_BANDS.map((b) => [b, 0])) as Record<PsiBand, number>;
  private heatS = Object.fromEntries(HEAT_BANDS.map((b) => [b, 0])) as Record<HeatBand, number>;
  private coS = { over35: 0, over200: 0, sat: 0 };
  private airS = { poor: 0, hazardous: 0 };
  private spo2S = { below94: 0, below90: 0 };
  private actS = Object.fromEntries(ACTIVITY_BANDS.map((b) => [b, 0])) as Record<ActivityBand, number>;
  private events = { falls: 0, noMotion: 0, alertsP0: 0, alertsP1: 0 };
  private sedHr: number[] = [];
  private prev: Prev | null = null;
  private minute: MinuteAcc | null = null;
  private closed: MinuteDoc[] = [];

  constructor(
    startT: number,
    readonly hrMax: number,
    /** Wall-clock seconds at simulation time 0, so minutes line up with the clock. */
    private readonly clockOffsetS = 0,
    private readonly keepMinutes = 180,
  ) {
    this.startT = startT;
    this.endT = startT;
  }

  private minuteKey(t: number): number {
    return Math.floor((t + this.clockOffsetS) / 60);
  }

  /** Minute start in simulation seconds. */
  minuteStartT(key: number): number {
    return key * 60 - this.clockOffsetS;
  }

  add(r: AnalyticsInput, events: readonly AnalyticsEvent[]): void {
    const key = this.minuteKey(r.t);
    if (this.minute !== null && key > this.minute.key) this.closeMinute();
    if (this.minute === null) {
      this.minute = newMinute(key);
      if (this.lastMinute !== key) {
        this.minutes += 1;
        this.lastMinute = key;
      }
    }
    this.minuteAdd(this.minute, r, events);
    this.sessionAdd(r, events);
  }

  /** LINK events from the watchdog count towards the alert totals too. */
  addEvents(events: readonly AnalyticsEvent[]): void {
    for (const e of events) {
      if (e.event === "raised") this.events[e.priority === 0 ? "alertsP0" : "alertsP1"] += 1;
      else if (e.event === "changed" && e.priority === 0) this.events.alertsP0 += 1;
    }
  }

  /** Close the current minute once the clock has moved past it. */
  tick(now: number): void {
    if (this.minute !== null && this.minuteKey(now) > this.minute.key) this.closeMinute();
  }

  private closeMinute(): void {
    const mb = this.minute;
    if (!mb) return;
    const doc = this.minuteDoc(mb);
    this.closed.push(doc);
    if (this.closed.length > this.keepMinutes) this.closed.shift();
    const act = aggAvg(mb.act);
    const hr = aggAvg(mb.hr);
    if (act !== null && act < DISPLAY_BANDS.ACT_LIGHT_MG && hr !== null) {
      this.sedHr.push(pyRound(hr, 1));
      if (this.sedHr.length > SED_HR_MAX) this.sedHr.shift();
    }
    this.minute = null;
  }

  private minuteAdd(mb: MinuteAcc, r: AnalyticsInput, events: readonly AnalyticsEvent[]): void {
    mb.n += 1;
    if (r.hr !== undefined && r.hr > 0) aggAdd(mb.hr, r.hr);
    if (r.spo2 !== undefined && r.spo2 > 0) aggAdd(mb.spo2, r.spo2);
    if (r.co !== undefined) aggAdd(mb.co, r.co);
    if (r.aq !== undefined) aggAdd(mb.aq, r.aq);
    if (r.heatIndex !== null) aggAdd(mb.heat, r.heatIndex);
    if (r.psi !== null) aggAdd(mb.psi, r.psi);
    if (r.activityMg !== undefined) aggAdd(mb.act, r.activityMg);
    mb.stillMax = maxOf(mb.stillMax, r.stillS);
    if (r.twaCo !== null && r.twaCov >= TH.TWA_ALERT_MIN_COVERAGE_S) mb.twa = r.twaCo;
    if (r.coreTempEst !== null) mb.core = r.coreTempEst;
    mb.priWorst = mb.priWorst === null ? r.priority : (Math.min(mb.priWorst, r.priority) as Severity);
    for (const e of events) {
      if (e.event === "raised" && e.type === "FALL") mb.falls += 1;
      if (e.event === "raised" && e.type === "NO_MOTION") mb.noMotion += 1;
    }
  }

  private minuteDoc(mb: MinuteAcc): MinuteDoc {
    const hrAvg = aggAvg(mb.hr);
    const r1 = (v: number | null, d = 1) => (v === null ? null : pyRound(v, d));
    return {
      t: this.minuteStartT(mb.key),
      n: mb.n,
      hrAvg: r1(hrAvg),
      hrMin: mb.hr.min,
      hrMax: mb.hr.max,
      zone: hrAvg === null ? null : hrZone(hrAvg, this.hrMax),
      spo2Avg: r1(aggAvg(mb.spo2)),
      spo2Min: mb.spo2.min,
      coAvg: r1(aggAvg(mb.co)),
      coMax: mb.co.max,
      aqAvg: r1(aggAvg(mb.aq)),
      aqMax: mb.aq.max,
      heatAvg: r1(aggAvg(mb.heat)),
      heatMax: mb.heat.max,
      psiAvg: r1(aggAvg(mb.psi), 2),
      psiMax: mb.psi.max,
      actAvg: r1(aggAvg(mb.act)),
      twa: mb.twa,
      core: mb.core,
      priWorst: mb.priWorst,
      falls: mb.falls,
      noMotion: mb.noMotion,
    };
  }

  private attribute(prev: Prev, dt: number): void {
    if (prev.zone !== null) this.zonesS[prev.zone] += dt;
    if (prev.psi !== null) this.psiS[psiBand(prev.psi)] += dt;
    const hb = heatBand(prev.heat);
    if (hb) this.heatS[hb] += dt;
    if (prev.co !== null) {
      this.doseS += prev.co * dt;
      if (prev.co > TH.CO_WARNING_PPM) this.coS.over35 += dt;
      if (prev.co > TH.CO_CRITICAL_PPM) this.coS.over200 += dt;
      if (prev.coSat) this.coS.sat += dt;
    }
    if (prev.aq !== null) {
      if (prev.aq > TH.AQI_POOR) this.airS.poor += dt;
      if (prev.aq > TH.AQI_HAZARDOUS) this.airS.hazardous += dt;
    }
    if (prev.spo2 !== null) {
      if (prev.spo2 < TH.SPO2_WARNING) this.spo2S.below94 += dt;
      if (prev.spo2 < TH.SPO2_CRITICAL) this.spo2S.below90 += dt;
    }
    if (prev.act !== null) this.actS[activityBand(prev.act)] += dt;
  }

  private sessionAdd(r: AnalyticsInput, events: readonly AnalyticsEvent[]): void {
    if (this.prev) {
      const dt = Math.max(0, Math.min(r.t - this.prev.t, DT_CAP_S));
      if (dt > 0) this.attribute(this.prev, dt);
    }
    this.n += 1;
    this.endT = Math.max(this.endT, r.t);
    const hrOk = r.hr !== undefined && r.hr > 0;
    const spo2Ok = r.spo2 !== undefined && r.spo2 > 0;
    if (hrOk && r.hr !== undefined) aggAdd(this.hr, r.hr);
    if (spo2Ok && r.spo2 !== undefined) aggAdd(this.spo2, r.spo2);
    if (r.psi !== null) aggAdd(this.psi, r.psi);
    if (r.co !== undefined) aggAdd(this.co, r.co);
    if (r.activityMg !== undefined) aggAdd(this.act, r.activityMg);
    this.coreMax = maxOf(this.coreMax, r.coreTempEst);
    this.heatMax = maxOf(this.heatMax, r.heatIndex);
    this.aqMax = maxOf(this.aqMax, r.aq);
    if (r.twaCo !== null && r.twaCov >= TH.TWA_ALERT_MIN_COVERAGE_S) this.twaMax = maxOf(this.twaMax, r.twaCo);
    for (const e of events) {
      if (e.event === "raised") {
        if (e.type === "FALL") this.events.falls += 1;
        else if (e.type === "NO_MOTION") this.events.noMotion += 1;
        this.events[e.priority === 0 ? "alertsP0" : "alertsP1"] += 1;
      } else if (e.event === "changed" && e.priority === 0) {
        this.events.alertsP0 += 1;
      }
    }
    this.prev = {
      t: r.t,
      zone: hrOk && r.hr !== undefined ? hrZone(r.hr, this.hrMax) : null,
      psi: r.psi,
      heat: r.heatIndex,
      co: r.co ?? null,
      coSat: r.coSat === true,
      aq: r.aq ?? null,
      spo2: spo2Ok && r.spo2 !== undefined ? r.spo2 : null,
      act: r.activityMg ?? null,
    };
  }

  /** Closed minutes plus the current one, oldest first. */
  minuteDocs(): MinuteDoc[] {
    return this.minute ? [...this.closed, this.minuteDoc(this.minute)] : [...this.closed];
  }

  summary(): SessionSummary {
    const minutes = this.minuteDocs();
    const restEst = this.sedHr.length >= REST_HR_MIN_MINUTES ? pyRound(percentile(this.sedHr, 5), 1) : null;
    const trimp = this.zonesS.reduce((s, sec, z) => s + (z * sec) / 60, 0);
    const peak = (pick: (m: MinuteDoc) => number | null, wantMax: boolean) => extreme(minutes, pick, wantMax);
    return {
      startT: this.startT,
      endT: this.endT,
      durationS: this.endT - this.startT,
      dataMinutes: this.minutes,
      readings: this.n,
      hrMax: this.hrMax,
      hr: { avg: avgRound(this.hr), max: this.hr.max, min: this.hr.min, restEst },
      zonesS: [...this.zonesS],
      trimp: pyRound(trimp, 1),
      psi: { avg: avgRound(this.psi, 2), max: this.psi.max, maxT: peak((m) => m.psiMax, true).t, bandsS: { ...this.psiS } },
      core: { max: this.coreMax, maxT: peak((m) => m.core, true).t },
      heat: { max: this.heatMax, maxT: peak((m) => m.heatMax, true).t, bandsS: { ...this.heatS } },
      co: {
        max: this.co.max,
        maxT: peak((m) => m.coMax, true).t,
        avg: avgRound(this.co),
        doseppmMin: pyRound(this.doseS / 60, 1),
        sOver35: this.coS.over35,
        sOver200: this.coS.over200,
        sSat: this.coS.sat,
        twaMax: this.twaMax,
        twaMaxT: peak((m) => m.twa, true).t,
      },
      air: { max: this.aqMax, sPoor: this.airS.poor, sHazardous: this.airS.hazardous },
      spo2: {
        min: this.spo2.min,
        minT: peak((m) => m.spo2Min, false).t,
        avg: avgRound(this.spo2),
        sBelow94: this.spo2S.below94,
        sBelow90: this.spo2S.below90,
      },
      activity: { avgMg: avgRound(this.act), bandsS: { ...this.actS } },
      events: { ...this.events },
    };
  }
}

function newMinute(key: number): MinuteAcc {
  return {
    key,
    n: 0,
    hr: agg(),
    spo2: agg(),
    co: agg(),
    aq: agg(),
    heat: agg(),
    psi: agg(),
    act: agg(),
    stillMax: null,
    twa: null,
    core: null,
    priWorst: null,
    falls: 0,
    noMotion: 0,
  };
}

function avgRound(a: Agg, digits = 1): number | null {
  const v = aggAvg(a);
  return v === null ? null : pyRound(v, digits);
}

/** backend.py _percentile: linear interpolation between closest ranks. */
export function percentile(values: readonly number[], p: number): number {
  const xs = [...values].sort((a, b) => a - b);
  if (!xs.length) return NaN;
  const k = ((xs.length - 1) * p) / 100;
  const f = Math.floor(k);
  const c = Math.min(f + 1, xs.length - 1);
  return xs[f] + (xs[c] - xs[f]) * (k - f);
}

function extreme(minutes: readonly MinuteDoc[], pick: (m: MinuteDoc) => number | null, wantMax: boolean) {
  let best: number | null = null;
  let bestT: number | null = null;
  for (const m of minutes) {
    const v = pick(m);
    if (v === null) continue;
    if (best === null || (wantMax ? v > best : v < best)) {
      best = v;
      bestT = m.t;
    }
  }
  return { value: best, t: bestT };
}

export interface SessionSummary {
  startT: number;
  endT: number;
  durationS: number;
  dataMinutes: number;
  readings: number;
  hrMax: number;
  hr: { avg: number | null; max: number | null; min: number | null; restEst: number | null };
  /** Seconds in HR zones Z0-Z5. */
  zonesS: number[];
  trimp: number;
  psi: { avg: number | null; max: number | null; maxT: number | null; bandsS: Record<PsiBand, number> };
  core: { max: number | null; maxT: number | null };
  heat: { max: number | null; maxT: number | null; bandsS: Record<HeatBand, number> };
  co: {
    max: number | null;
    maxT: number | null;
    avg: number | null;
    doseppmMin: number;
    sOver35: number;
    sOver200: number;
    sSat: number;
    twaMax: number | null;
    twaMaxT: number | null;
  };
  air: { max: number | null; sPoor: number; sHazardous: number };
  spo2: {
    min: number | null;
    minT: number | null;
    avg: number | null;
    sBelow94: number;
    sBelow90: number;
  };
  activity: { avgMg: number | null; bandsS: Record<ActivityBand, number> };
  events: { falls: number; noMotion: number; alertsP0: number; alertsP1: number };
}

// ─── Dashboard KPI tiles and insights (analytics/metrics.js) ─────────────

/** Edwards training load band (metrics.js trimpBand). */
export function trimpBand(trimp: number): string {
  if (trimp < 50) return "light";
  if (trimp < 150) return "moderate";
  if (trimp <= 300) return "hard";
  return "very hard";
}

export const PSI_BAND_LABEL: Record<PsiBand, string> = {
  none: "none/little",
  low: "low",
  moderate: "moderate",
  high: "high",
  very_high: "very high",
};

/** "45 s", "5 min", "1 h 5 min" (metrics.js fmtDuration). */
export function fmtDurationShort(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

export interface KpiTile {
  id: string;
  label: string;
  value: string;
  unit: string;
  sub: string;
  status: { level: "critical" | "warning"; text: string } | null;
}

const fmtInt = (v: number | null) => (v === null ? "--" : String(Math.round(v)));
const fmtFixed1 = (v: number | null) => (v === null ? "--" : v.toFixed(1));
const pctOf = (v: number | null, of: number) => (v === null ? null : Math.round((100 * v) / of));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Session KPI tiles, as the ANALYTICS tab shows them (metrics.js buildKpis, session mode). */
export function buildKpis(s: SessionSummary, clock: (t: number) => string): KpiTile[] {
  const tiles: KpiTile[] = [];
  tiles.push({
    id: "duration",
    label: "Duration",
    value: fmtDurationShort(s.durationS),
    unit: "",
    sub: `${clock(s.startT)}–${clock(s.endT)} · ${plural(s.dataMinutes, "minute")} with data`,
    status: null,
  });
  tiles.push({ id: "trimp", label: "Training load", value: fmtInt(s.trimp), unit: "", sub: trimpBand(s.trimp), status: null });
  const pa = pctOf(s.hr.avg, s.hrMax);
  const pm = pctOf(s.hr.max, s.hrMax);
  tiles.push({
    id: "hr",
    label: "Avg / max HR",
    value: `${fmtInt(s.hr.avg)} / ${fmtInt(s.hr.max)}`,
    unit: "bpm",
    sub: pa !== null && pm !== null ? `${pa}% / ${pm}% of HRmax ${Math.round(s.hrMax)}` : `HRmax ${Math.round(s.hrMax)} bpm`,
    status: null,
  });
  tiles.push({ id: "rest", label: "Est. resting HR", value: fmtInt(s.hr.restEst), unit: "bpm", sub: "", status: null });

  let psiStatus: KpiTile["status"] = null;
  if (s.psi.max !== null && s.psi.max >= 9) psiStatus = { level: "critical", text: "very high" };
  else if (s.psi.max !== null && s.psi.max >= 7) psiStatus = { level: "warning", text: "high" };
  tiles.push({
    id: "psi",
    label: "Peak PSI",
    value: fmtFixed1(s.psi.max),
    unit: "/ 10",
    sub: s.psi.max !== null ? `${PSI_BAND_LABEL[psiBand(s.psi.max)]} (est.)` : "",
    status: psiStatus,
  });

  const hb = s.heat.bandsS;
  const dangerS = hb.danger + hb.extreme_danger;
  let heatStatus: KpiTile["status"] = null;
  if (hb.extreme_danger > 0) heatStatus = { level: "critical", text: "extreme danger" };
  else if (dangerS > 0) heatStatus = { level: "warning", text: "danger" };
  tiles.push({
    id: "heat",
    label: "Time in heat danger",
    value: fmtDurationShort(dangerS),
    unit: "",
    sub: s.heat.max !== null ? `peak heat index ${s.heat.max.toFixed(1)} °C` : "",
    status: heatStatus,
  });

  let coStatus: KpiTile["status"] = null;
  if (s.co.max !== null && s.co.max > TH.CO_CRITICAL_PPM) coStatus = { level: "critical", text: `above ${TH.CO_CRITICAL_PPM} ppm` };
  else if (s.co.twaMax !== null && s.co.twaMax > TH.CO_TWA_LIMIT) coStatus = { level: "warning", text: `TWA above ${TH.CO_TWA_LIMIT} ppm` };
  tiles.push({
    id: "co",
    label: "CO dose",
    value: fmtInt(s.co.doseppmMin),
    unit: "ppm·min",
    sub: `max 15-min TWA ${fmtInt(s.co.twaMax)} ppm${s.co.max !== null ? ` · peak ${fmtInt(s.co.max)} ppm` : ""}`,
    status: coStatus,
  });

  let spStatus: KpiTile["status"] = null;
  if (s.spo2.min !== null && s.spo2.min < TH.SPO2_CRITICAL) spStatus = { level: "critical", text: `below ${TH.SPO2_CRITICAL}%` };
  else if (s.spo2.min !== null && s.spo2.min < TH.SPO2_WARNING) spStatus = { level: "warning", text: `below ${TH.SPO2_WARNING}%` };
  tiles.push({
    id: "spo2",
    label: "Min SpO2",
    value: fmtInt(s.spo2.min),
    unit: "%",
    sub:
      s.spo2.min !== null
        ? `${fmtDurationShort(s.spo2.sBelow90)} below ${TH.SPO2_CRITICAL}% · ${fmtDurationShort(s.spo2.sBelow94)} below ${TH.SPO2_WARNING}%`
        : "no valid SpO2",
    status: spStatus,
  });

  const ab = s.activity.bandsS;
  tiles.push({
    id: "active",
    label: "Active minutes",
    value: fmtInt((ab.moderate + ab.vigorous) / 60),
    unit: "min",
    sub: `moderate ${fmtInt(ab.moderate / 60)} + vigorous ${fmtInt(ab.vigorous / 60)}`,
    status: null,
  });

  let evStatus: KpiTile["status"] = null;
  if (s.events.falls > 0) evStatus = { level: "critical", text: plural(s.events.falls, "fall") };
  else if (s.events.noMotion > 0) evStatus = { level: "warning", text: "no motion" };
  tiles.push({
    id: "events",
    label: "Falls / no-motion",
    value: `${s.events.falls} / ${s.events.noMotion}`,
    unit: "",
    sub: `alerts raised: ${s.events.alertsP0} P0 · ${s.events.alertsP1} P1`,
    status: evStatus,
  });
  return tiles;
}

/** Up to 6 short factual bullets, most important first (metrics.js buildInsights, session mode). */
export function buildInsights(s: SessionSummary, clockHM: (t: number) => string): string[] {
  if (s.dataMinutes <= 0) return [];
  const items: { rank: number; text: string }[] = [];
  const add = (rank: number, text: string) => items.push({ rank, text });
  const at = (t: number | null) => (t === null ? "" : ` at ${clockHM(t)}`);

  const { falls, noMotion } = s.events;
  if (falls > 0 || noMotion > 0) add(0, `${plural(falls, "fall")} and ${plural(noMotion, "no-motion event")} in this session`);
  if (s.co.max !== null && s.co.max > TH.CO_CRITICAL_PPM) {
    add(1, `CO reached ${Math.round(s.co.max)} ppm${at(s.co.maxT)}, above the ${TH.CO_CRITICAL_PPM} ppm alert level`);
  }
  if (s.spo2.min !== null && s.spo2.min < TH.SPO2_CRITICAL) {
    add(1, `SpO2 fell to ${Math.round(s.spo2.min)}%${at(s.spo2.minT)}, below the ${TH.SPO2_CRITICAL}% alert level`);
  }
  if (s.co.twaMax !== null && s.co.twaMax > TH.CO_TWA_LIMIT) {
    add(2, `15-min CO TWA peaked at ${Math.round(s.co.twaMax)} ppm${at(s.co.twaMaxT)}, above the ${TH.CO_TWA_LIMIT} ppm alert level`);
  }
  const dangerS = s.heat.bandsS.danger + s.heat.bandsS.extreme_danger;
  if (dangerS > 0) {
    const peak = s.heat.max !== null ? `; peak ${Math.round(s.heat.max)} °C${at(s.heat.maxT)}` : "";
    add(2, `${fmtDurationShort(dangerS)} at heat index ${TH.HEAT_DANGER} °C or more${peak}`);
  }
  const zs = s.zonesS;
  if (zs.some((x) => x > 0)) {
    const z45 = (zs[4] + zs[5]) / 60;
    if (z45 >= 0.5) add(3, `${fmtDurationShort(z45 * 60)} in zones 4–5`);
    else {
      let top = 0;
      zs.forEach((x, z) => {
        if (x > zs[top]) top = z;
      });
      add(6, `No time in zones 4–5; most HR time in zone ${top}`);
    }
  }
  if (s.psi.max !== null) {
    add(s.psi.max >= 7 ? 2 : 4, `Peak strain PSI ${s.psi.max.toFixed(1)} (${PSI_BAND_LABEL[psiBand(s.psi.max)]}, est.)${at(s.psi.maxT)}`);
  }
  if (s.core.max !== null && s.core.max > TH.CORE_WARNING) {
    add(3, `Estimated core temperature peaked at ${s.core.max.toFixed(1)} °C${at(s.core.maxT)}`);
  }
  if (s.co.max !== null && s.co.max > TH.CO_WARNING_PPM && s.co.max <= TH.CO_CRITICAL_PPM) {
    const dur = s.co.sOver35 > 0 ? `${fmtDurationShort(s.co.sOver35)} with CO above ${TH.CO_WARNING_PPM} ppm; ` : "";
    add(3, `${dur}CO peaked at ${Math.round(s.co.max)} ppm${at(s.co.maxT)}`);
  } else if (s.co.max !== null && s.co.max <= TH.CO_WARNING_PPM) {
    add(8, `CO stayed at or below ${TH.CO_WARNING_PPM} ppm (peak ${Math.round(s.co.max)} ppm)`);
  }
  if (s.spo2.min !== null && s.spo2.min >= TH.SPO2_CRITICAL && s.spo2.min < TH.SPO2_WARNING) {
    const dur = s.spo2.sBelow94 > 0 ? `; ${fmtDurationShort(s.spo2.sBelow94)} below ${TH.SPO2_WARNING}%` : "";
    add(3, `SpO2 dipped to ${Math.round(s.spo2.min)}%${at(s.spo2.minT)}${dur}`);
  } else if (s.spo2.min !== null && s.spo2.min >= TH.SPO2_WARNING) {
    add(8, `SpO2 stayed at ${TH.SPO2_WARNING}% or above (lowest ${Math.round(s.spo2.min)}%)`);
  }
  const act = (s.activity.bandsS.moderate + s.activity.bandsS.vigorous) / 60;
  if (act >= 0.5) add(6, `${fmtDurationShort(act * 60)} of moderate or vigorous activity`);
  else add(7, "No moderate or vigorous activity");

  items.sort((a, b) => a.rank - b.rank);
  return items.slice(0, 6).map((i) => i.text);
}
