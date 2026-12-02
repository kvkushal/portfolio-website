import { numText, pyFixed, pyRound } from "./pyround";
import { ALERT_KIND, ALERT_TIMING, CLEAR_HOLD_OVERRIDE, TH } from "./thresholds";
import type { ActiveAlert, AlertEventKind, AlertKind, AlertType, Severity } from "./types";

/**
 * The alert state machine from backend.py ("ALERTS"): every reading is turned
 * into a target condition per alert type, and each type steps through
 * raised -> (changed)* -> (ongoing)* -> cleared. Escalation is immediate; a
 * downgrade or a clear waits for the condition to stay weaker or false for
 * 10 s (FALL and LINK clear at once). Active alerts are re-logged as
 * "ongoing" every 2 minutes.
 */

export type Target = readonly [severity: Severity, reason: string];
export type Conditions = Partial<Record<AlertType, Target>>;

export interface AlertState {
  severity: Severity;
  reason: string;
  sinceT: number;
  lastLoggedT: number;
  /** Condition false since (s). */
  clearPendingSince: number | null;
  /** Condition weaker than the severity since (s). */
  downPendingSince: number | null;
}

export interface PendingEvent {
  type: AlertType;
  kind: AlertKind;
  priority: Severity;
  reason: string;
  event: AlertEventKind;
}

/** The parts of a live record the rules read. */
export interface RuleInput {
  mqWarmupS?: number | null;
  stillS?: number;
  skin?: boolean;
  co?: number;
  coSat?: boolean;
  aq?: number;
  heatIndex: number | null;
  spo2?: number;
  hr?: number;
  coreTempEst: number | null;
  armOk?: boolean;
  sensors?: { imu?: boolean };
}

export interface RuleContext {
  fallActive: boolean;
  twa: number | null;
  twaCov: number;
  /** backend HALO_BENCH=1: no-motion alerts off for a strap lying on a table. */
  bench?: boolean;
}

export const MQ_ALERT_TYPES: readonly AlertType[] = ["CO", "CO_TWA", "AIR", "FIRE_SUSPECTED", "CO_SENSOR"];
export const MQ_WARMUP_REASON = "sensor warming up";

/** Alert types evaluated on every reading (LINK belongs to the watchdog). */
export const PACKET_ALERT_TYPES: readonly AlertType[] = [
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
  "ARM_IMU",
  "CO_SENSOR",
];

/** True while the chest's MQ sensors warm up (its CO, saturation flag and air index are not valid). */
export function mqWarming(r: { mqWarmupS?: number | null }): boolean {
  return r.mqWarmupS !== undefined && r.mqWarmupS !== null && r.mqWarmupS > 0;
}

type ArmInput = "stillS" | "hr" | "spo2" | "heatIndex" | "imu";

/** Arm-strap alert types and the value each is computed from. */
export const ARM_ALERT_INPUTS: Partial<Record<AlertType, ArmInput>> = {
  NO_MOTION: "stillS",
  HR: "hr",
  SPO2: "spo2",
  HEAT: "heatIndex",
  FIRE_SUSPECTED: "heatIndex",
  ARM_IMU: "imu",
};

/**
 * False when the value an arm alert type is computed from is unknown in this
 * reading (arm silent, sensor down, HR/SpO2 at 0 or -1). Unknown is not
 * "condition false": the alert keeps its state until a valid value arrives.
 */
export function armInputKnown(r: RuleInput, type: AlertType): boolean {
  const field = ARM_ALERT_INPUTS[type];
  if (field === undefined) return true;
  const v = field === "imu" ? r.sensors?.imu : r[field];
  if (v === undefined || v === null) return false;
  return !(type === "HR" || type === "SPO2") || (typeof v === "number" && v > 0);
}

/** Current condition per alert type: {type: [severity, reason]}. */
export function evaluateAlerts(r: RuleInput, ctx: RuleContext): Conditions {
  const c: Conditions = {};
  const warming = mqWarming(r);
  const fall = ctx.fallActive;
  if (fall) c.FALL = [0, "FALL DETECTED"];

  const still = r.stillS;
  if (!ctx.bench && still !== undefined && (r.skin === true || fall)) {
    if (still >= TH.NO_MOTION_P0_S) c.NO_MOTION = [0, `NO MOTION ${still} s`];
    else if (still >= TH.NO_MOTION_P1_S) c.NO_MOTION = [1, `NO MOTION ${still} s`];
  }

  const co = warming ? undefined : r.co;
  const sat = !warming && r.coSat === true;
  if (sat) {
    if (co !== undefined) {
      c.CO = [co >= TH.CO_CRITICAL_PPM ? 0 : 1, `CO ≥ ${numText(co)} ppm (sensor saturated)`];
    } else {
      c.CO = [1, "CO above the sensor range (sensor saturated)"];
    }
    c.CO_SENSOR = [1, "CO SENSOR SATURATED"];
  } else if (co !== undefined) {
    if (co > TH.CO_CRITICAL_PPM) c.CO = [0, `CO CRITICAL: ${numText(co)} ppm`];
    else if (co > TH.CO_WARNING_PPM) c.CO = [1, `CO ELEVATED: ${numText(co)} ppm`];
  }

  if (!warming && ctx.twa !== null && ctx.twa > TH.CO_TWA_LIMIT && ctx.twaCov >= TH.TWA_ALERT_MIN_COVERAGE_S) {
    c.CO_TWA = [1, `CO 15-MIN TWA HIGH: ${numText(pyRound(ctx.twa))} ppm`];
  }

  const aq = warming ? undefined : r.aq;
  if (aq !== undefined && aq > TH.AQI_HAZARDOUS) c.AIR = [1, `AIR QUALITY HAZARDOUS: index ${pyFixed(aq, 0)}`];

  const hi = r.heatIndex;
  if (
    hi !== null &&
    hi >= TH.HEAT_DANGER &&
    ((aq !== undefined && aq > TH.AQI_POOR) || (co !== undefined && co > TH.CO_WARNING_PPM))
  ) {
    const parts = [`heat index ${pyFixed(hi, 1)}°C`];
    if (co !== undefined) parts.push(`CO ${numText(co)} ppm`);
    if (aq !== undefined) parts.push(`AQI ${pyFixed(aq, 0)}`);
    c.FIRE_SUSPECTED = [1, `POSSIBLE FIRE/SMOKE: ${parts.join(", ")}`];
  }

  const spo2 = r.spo2;
  if (spo2 !== undefined && spo2 > 0 && spo2 < TH.SPO2_CRITICAL) c.SPO2 = [0, `SpO2 CRITICAL: ${numText(spo2)}%`];
  else if (spo2 !== undefined && spo2 > 0 && spo2 < TH.SPO2_WARNING) c.SPO2 = [1, `SpO2 LOW: ${numText(spo2)}%`];

  const hr = r.hr;
  if (hr !== undefined && hr > TH.HR_CRITICAL) c.HR = [0, `HR CRITICAL: ${numText(hr)} bpm`];
  else if (hr !== undefined && hr > TH.HR_HIGH) c.HR = [1, `HR HIGH: ${numText(hr)} bpm`];
  else if (hr !== undefined && hr > 0 && hr < TH.HR_LOW) c.HR = [1, `HR LOW: ${numText(hr)} bpm`];

  const core = r.coreTempEst;
  if (core !== null && core > TH.CORE_CRITICAL) c.CORE_TEMP = [0, `CORE TEMP (EST) CRITICAL: ${pyFixed(core, 1)}°C`];
  else if (core !== null && core > TH.CORE_WARNING) c.CORE_TEMP = [1, `CORE TEMP (EST) HIGH: ${pyFixed(core, 1)}°C`];

  if (hi !== null && hi >= TH.HEAT_EXTREME) c.HEAT = [0, `EXTREME HEAT: heat index ${pyFixed(hi, 1)}°C`];
  else if (hi !== null && hi >= TH.HEAT_DANGER) c.HEAT = [1, `HEAT DANGER: heat index ${pyFixed(hi, 1)}°C`];

  if (r.armOk === false) c.ARM_LINK = [1, "ARM STRAP OFFLINE"];
  if (r.sensors?.imu === false) c.ARM_IMU = [1, "ARM IMU OFFLINE"];
  return c;
}

function event(type: AlertType, a: { severity: Severity; reason: string }, kind: AlertEventKind, reason = a.reason): PendingEvent {
  return { type, kind: ALERT_KIND[type], priority: a.severity, reason, event: kind };
}

function logOngoing(type: AlertType, a: AlertState, now: number, events: PendingEvent[]): void {
  if (now - a.lastLoggedT >= ALERT_TIMING.REPEAT_S) {
    events.push(event(type, a, "ongoing"));
    a.lastLoggedT = now;
  }
}

/** Advance one alert type's state. target null means the condition is false. */
export function stepAlert(
  alerts: Map<AlertType, AlertState>,
  type: AlertType,
  target: Target | null | undefined,
  now: number,
  events: PendingEvent[],
): void {
  const hold = CLEAR_HOLD_OVERRIDE[type] ?? ALERT_TIMING.CLEAR_HOLD_S;
  const a = alerts.get(type);
  if (a === undefined) {
    if (target) {
      const created: AlertState = {
        severity: target[0],
        reason: target[1],
        sinceT: now,
        lastLoggedT: now,
        clearPendingSince: null,
        downPendingSince: null,
      };
      alerts.set(type, created);
      events.push(event(type, created, "raised"));
    }
    return;
  }
  if (!target) {
    a.downPendingSince = null;
    if (a.clearPendingSince === null) a.clearPendingSince = now;
    if (now - a.clearPendingSince >= hold) {
      alerts.delete(type);
      events.push(event(type, a, "cleared"));
      return;
    }
  } else {
    const [severity, reason] = target;
    a.clearPendingSince = null;
    if (severity < a.severity) {
      // escalation: immediate
      a.severity = severity;
      a.reason = reason;
      a.downPendingSince = null;
      events.push(event(type, a, "changed"));
      a.lastLoggedT = now;
    } else if (severity === a.severity) {
      a.reason = reason;
      a.downPendingSince = null;
    } else {
      // weaker: downgrade after the same hold as a clear; until then the reason stays at the held level
      if (a.downPendingSince === null) a.downPendingSince = now;
      if (now - a.downPendingSince >= hold) {
        a.severity = severity;
        a.reason = reason;
        a.downPendingSince = null;
        events.push(event(type, a, "changed"));
        a.lastLoggedT = now;
      }
    }
  }
  logOngoing(type, a, now, events);
}

/**
 * The input of `type` is unknown in this reading: nothing is raised, and an
 * active alert keeps its severity, reason and any pending clear or downgrade.
 * It is still re-logged as "ongoing".
 */
export function holdAlert(alerts: Map<AlertType, AlertState>, type: AlertType, now: number, events: PendingEvent[]): void {
  const a = alerts.get(type);
  if (a) logOngoing(type, a, now, events);
}

/** End an active alert at once (no hold) and log "cleared" with the severity it had. */
export function clearAlertNow(
  alerts: Map<AlertType, AlertState>,
  type: AlertType,
  events: PendingEvent[],
  reason?: string,
): void {
  const a = alerts.get(type);
  if (!a) return;
  alerts.delete(type);
  events.push(event(type, a, "cleared", reason ?? a.reason));
}

/** Lowest severity over active health and environment alerts plus ARM_LINK; 2 when there are none. */
export function responderPriority(alerts: Map<AlertType, AlertState>): Severity {
  let p: Severity = 2;
  for (const [type, a] of alerts) {
    const kind = ALERT_KIND[type];
    if ((kind === "health" || kind === "env" || type === "ARM_LINK") && a.severity < p) p = a.severity;
  }
  return p;
}

const KIND_RANK: Record<AlertKind, number> = { health: 0, env: 0, link: 1, device: 2 };

/** Dashboard order (lib/status.js): most severe first, health and env before link and device, newest first. */
export function compareActive(x: ActiveAlert, y: ActiveAlert): number {
  if (x.severity !== y.severity) return x.severity - y.severity;
  const k = KIND_RANK[x.kind] - KIND_RANK[y.kind];
  if (k !== 0) return k;
  if (x.sinceT !== y.sinceT) return y.sinceT - x.sinceT;
  return x.type < y.type ? -1 : x.type > y.type ? 1 : 0;
}

export function activeAlertList(alerts: Map<AlertType, AlertState>): ActiveAlert[] {
  const out: ActiveAlert[] = [];
  for (const [type, a] of alerts) {
    out.push({ type, kind: ALERT_KIND[type], severity: a.severity, reason: a.reason, sinceT: a.sinceT });
  }
  return out.sort(compareActive);
}

/** backend.py _fmt_minutes. */
export function fmtMinutes(m: number): string {
  const mm = pyRound(m);
  if (mm < 60) return `${mm} min`;
  const h = Math.floor(mm / 60);
  const rest = mm % 60;
  return rest ? `${h}h${String(rest).padStart(2, "0")}m` : `${h}h`;
}

/** backend.py _fmt_age: whole units, floored ("45 s", "21 min", "2h05m"). */
export function fmtAge(seconds: number): string {
  const s = Math.trunc(seconds);
  if (s < 120) return `${s} s`;
  return fmtMinutes(Math.floor(s / 60));
}

export interface LinkWatchState {
  alerts: Map<AlertType, AlertState>;
  lastPacket: number | null;
  priority: Severity;
  fallActive: boolean;
  linkLost: boolean;
}

/**
 * The backend's link watchdog for one responder (run every 5 s): LINK after
 * 20 s without data, P0 when the last state was P0 or a fall is active,
 * otherwise P1. The next packet clears it (see the ingest step).
 */
export function watchLink(st: LinkWatchState, now: number, events: PendingEvent[]): void {
  if (st.lastPacket === null) return;
  const silent = now - st.lastPacket;
  if (silent < TH.LINK_LOST_S) return;
  const severity: Severity = st.priority === 0 || st.fallActive ? 0 : 1;
  const reason = `LINK LOST: no data for ${fmtAge(silent)}`;
  const a = st.alerts.get("LINK");
  if (!a) {
    const created: AlertState = {
      severity,
      reason,
      sinceT: now,
      lastLoggedT: now,
      clearPendingSince: null,
      downPendingSince: null,
    };
    st.alerts.set("LINK", created);
    events.push(event("LINK", created, "raised"));
  } else {
    a.reason = reason;
    if (severity < a.severity) {
      a.severity = severity;
      events.push(event("LINK", a, "changed"));
      a.lastLoggedT = now;
    } else if (now - a.lastLoggedT >= ALERT_TIMING.REPEAT_S && silent < ALERT_TIMING.LINK_ONGOING_MAX_S) {
      events.push(event("LINK", a, "ongoing"));
      a.lastLoggedT = now;
    }
  }
  st.linkLost = true;
}
