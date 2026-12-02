import { DISPLAY_BANDS, TH, type LiveRecord, type Severity } from "../engine";

/**
 * Display helpers ported from the HALO dashboard (lib/format.js,
 * lib/thresholds.js, lib/time.js). A reading turns amber exactly when the
 * backend raises its P1 alert and red when it raises P0; values in the normal
 * range use the neutral text colour.
 */

// ─── tones ───────────────────────────────────────────────────────────────

/** -1 unknown, 0 normal, 1 P1, 2 danger band (CO above the OSHA PEL), 3 P0. */
export type ToneLevel = -1 | 0 | 1 | 2 | 3;

export interface Tone {
  level: ToneLevel;
  label: string;
}

const tone = (level: ToneLevel, label = ""): Tone => ({ level, label });

const TEXT: Record<ToneLevel, string> = {
  [-1]: "var(--hc-text-dim)",
  0: "var(--hc-text-strong)",
  1: "var(--hc-amber)",
  2: "var(--hc-orange)",
  3: "var(--hc-red)",
};
const FILL: Record<ToneLevel, string> = {
  [-1]: "var(--hc-gray-fill)",
  0: "var(--hc-green-fill)",
  1: "var(--hc-amber-fill)",
  2: "var(--hc-orange-fill)",
  3: "var(--hc-red-fill)",
};

export const toneText = (t: Tone): string => TEXT[t.level];
export const toneFill = (t: Tone): string => FILL[t.level];

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function coBand(v: number | null, saturated?: boolean): Tone {
  if (!isNum(v) || v < 0) return tone(-1);
  const sat = saturated === true;
  if (v > TH.CO_CRITICAL_PPM || (sat && v >= TH.CO_CRITICAL_PPM)) return tone(3, "CRITICAL");
  if (v > DISPLAY_BANDS.CO_PEL_PPM) return tone(2, "DANGER");
  if (v > TH.CO_WARNING_PPM || sat) return tone(1, "ELEVATED");
  return tone(0, "SAFE");
}

export function twaBand(v: number | null): Tone {
  if (!isNum(v) || v < 0) return tone(-1);
  return v > TH.CO_TWA_LIMIT ? tone(1, "HIGH") : tone(0, "SAFE");
}

export function aqBand(v: number | null): Tone {
  if (!isNum(v) || v < 0) return tone(-1);
  if (v > TH.AQI_HAZARDOUS) return tone(1, "HAZARDOUS");
  if (v > TH.AQI_POOR) return tone(0, "POOR");
  if (v > DISPLAY_BANDS.AQ_MODERATE) return tone(0, "MODERATE");
  return tone(0, "GOOD");
}

export function heatTone(v: number | null): Tone {
  if (!isNum(v)) return tone(-1);
  if (v >= TH.HEAT_EXTREME) return tone(3, "EXTREME DANGER");
  if (v >= TH.HEAT_DANGER) return tone(1, "DANGER");
  if (v >= TH.HEAT_EXTREME_CAUTION) return tone(0, "EXTREME CAUTION");
  if (v >= TH.HEAT_CAUTION) return tone(0, "CAUTION");
  return tone(0, "NORMAL");
}

export function spo2Band(v: number | null): Tone {
  if (!isNum(v) || v <= 0) return tone(-1);
  if (v < TH.SPO2_CRITICAL) return tone(3, "CRITICAL");
  if (v < TH.SPO2_WARNING) return tone(1, "LOW");
  return tone(0, "NORMAL");
}

export function hrBand(v: number | null): Tone {
  if (!isNum(v) || v <= 0) return tone(-1);
  if (v > TH.HR_CRITICAL) return tone(3, "CRITICAL HIGH");
  if (v > TH.HR_HIGH) return tone(1, "HIGH");
  if (v < TH.HR_LOW) return tone(1, "LOW (BRADYCARDIA)");
  return tone(0, "NORMAL");
}

export function coreBand(v: number | null): Tone {
  if (!isNum(v) || v <= 0) return tone(-1);
  if (v > TH.CORE_CRITICAL) return tone(3, "CRITICAL (EST.)");
  if (v > TH.CORE_WARNING) return tone(1, "HIGH (EST.)");
  return tone(0, "NORMAL (EST.)");
}

/** Moran strain bands. PSI raises no alert of its own; the colours describe strain only. */
export function psiTone(v: number | null): Tone {
  if (!isNum(v) || v < 0) return tone(-1);
  if (v >= 9) return tone(3, "VERY HIGH");
  if (v >= 7) return tone(2, "HIGH");
  if (v >= 5) return tone(1, "MODERATE");
  if (v >= 3) return tone(0, "LOW");
  return tone(0, "NONE / LITTLE");
}

/** Man-down timer: stillness only counts with skin contact or an active fall. */
export function stillBand(stillS: number | null, skin?: boolean, fall?: boolean): Tone {
  if (!isNum(stillS) || stillS < 0) return tone(-1);
  const armed = skin === true || fall === true;
  if (armed && stillS >= TH.NO_MOTION_P0_S) return tone(3, "NO MOTION");
  if (armed && stillS >= TH.NO_MOTION_P1_S) return tone(1, "NO MOTION");
  return tone(0, stillS > 0 ? "STILL" : "MOVING");
}

export function activityTone(mg: number | null): Tone {
  if (!isNum(mg) || mg < 0) return tone(-1);
  if (mg >= DISPLAY_BANDS.ACT_VIGOROUS_MG) return tone(0, "VIGOROUS");
  if (mg >= DISPLAY_BANDS.ACT_MODERATE_MG) return tone(0, "MODERATE");
  if (mg >= DISPLAY_BANDS.ACT_LIGHT_MG) return tone(0, "LIGHT");
  return tone(0, "SEDENTARY");
}

/** Worst current CO / heat index / air reading at a responder, for the map's sensing halo. */
export function envWorst(r: LiveRecord): Tone | null {
  const warming = (r.mqWarmupS ?? 0) > 0;
  const all = warming
    ? [heatTone(r.heatIndex)]
    : [coBand(r.co ?? null, r.coSat), heatTone(r.heatIndex), aqBand(r.aq ?? null)];
  const known = all.filter((b) => b.level >= 0);
  if (!known.length) return null;
  return known.reduce((w, b) => (b.level > w.level ? b : w));
}

// ─── severities and status ───────────────────────────────────────────────

export const SEVERITY_NAME: Record<Severity, string> = { 0: "MAYDAY", 1: "WARNING", 2: "NOMINAL" };
export const SEVERITY_HUE: Record<Severity, "red" | "amber" | "green"> = { 0: "red", 1: "amber", 2: "green" };

export interface Status {
  key: "critical" | "warning" | "nominal" | "offline";
  label: string;
  priority: Severity;
  lost: boolean;
  hue: "red" | "amber" | "green" | "gray";
}

/** lib/status.js responderStatus: a lost link keeps its last priority visible. */
export function responderStatus(priority: Severity, lost: boolean): Status {
  if (lost) return { key: "offline", label: "LINK LOST", priority, lost, hue: "gray" };
  if (priority === 0) return { key: "critical", label: "CRITICAL", priority, lost, hue: "red" };
  if (priority === 1) return { key: "warning", label: "WARNING", priority, lost, hue: "amber" };
  return { key: "nominal", label: "NOMINAL", priority, lost, hue: "green" };
}

export const hueVar = (hue: string, part: "" | "-bg" | "-fill"): string => `var(--hc-${hue}${part})`;

// ─── values ──────────────────────────────────────────────────────────────

export interface Value {
  text: string;
  note: string | null;
  value: number | null;
  state: "ok" | "none" | "arm-offline" | "no-sensor" | "cal" | "no-signal" | "warming" | "saturated";
}

export const DASH = "--";
const result = (text: string, note: string | null, value: number | null, state: Value["state"] = "ok"): Value => ({
  text,
  note,
  value: isNum(value) ? value : null,
  state,
});
const NO_DATA = result(DASH, "NO DATA", null, "none");
const ARM_OFFLINE = result(DASH, "ARM OFFLINE", null, "arm-offline");
const NO_SENSOR = result(DASH, "NO SENSOR", null, "no-sensor");

export function fmtNum(v: number | null | undefined, digits = 0): string {
  return isNum(v) ? v.toFixed(digits) : DASH;
}

/** HR or SpO2 from the MAX30102: -1 calibrating, 0 no signal. */
export function ppgValue(r: LiveRecord, key: "hr" | "spo2"): Value {
  if (r.armOk === false) return ARM_OFFLINE;
  if (r.sensors.ppg === false) return NO_SENSOR;
  const v = r[key];
  if (!isNum(v)) return NO_DATA;
  if (v === -1) return result("CAL", "CALIBRATING", null, "cal");
  if (v <= 0) return result(DASH, "NO SIGNAL", null, "no-signal");
  return result(String(Math.round(v)), null, v);
}

type ArmKey = "temp" | "hum" | "pressure" | "bmeAlt" | "accel" | "activityMg" | "stillS";

export function armValue(r: LiveRecord, key: ArmKey, sensor: "bme" | "imu", digits = 0): Value {
  if (r.armOk === false) return ARM_OFFLINE;
  if (r.sensors[sensor] === false) return NO_SENSOR;
  const v = r[key];
  if (!isNum(v)) return NO_DATA;
  return result(v.toFixed(digits), null, v);
}

export function heatIndexValue(r: LiveRecord, digits = 1): Value {
  if (r.armOk === false) return ARM_OFFLINE;
  if (r.sensors.bme === false) return NO_SENSOR;
  return isNum(r.heatIndex) ? result(r.heatIndex.toFixed(digits), null, r.heatIndex) : NO_DATA;
}

/** "WARMING UP ~N min" while the MQ heaters warm up. */
export function warmupText(seconds: number): string {
  return `WARMING UP ~${Math.max(1, Math.ceil(seconds / 60))} min`;
}

function warming(r: LiveRecord): Value | null {
  const s = r.mqWarmupS;
  return isNum(s) && s > 0 ? result(DASH, warmupText(s), null, "warming") : null;
}

/** CO from the chest MQ7; at ADC saturation the true value is at least the reported one. */
export function coValue(r: LiveRecord, digits = 0): Value {
  const w = warming(r);
  if (w) return w;
  const v = r.co;
  if (!isNum(v) || v < 0) return NO_DATA;
  if (r.coSat === true) return result(`≥${v.toFixed(digits)}`, "SATURATED", v, "saturated");
  return result(v.toFixed(digits), null, v);
}

export function twaValue(r: LiveRecord, digits = 0): Value {
  if (!isNum(r.twaCo) || r.twaCo < 0) return NO_DATA;
  return result(r.twaCo.toFixed(digits), r.twaPartial === true ? "PARTIAL" : null, r.twaCo);
}

/** MQ135 relative index 0..500 (not a calibrated AQI). */
export function aqValue(r: LiveRecord): Value {
  const w = warming(r);
  if (w) return w;
  if (!isNum(r.aq) || r.aq < 0) return NO_DATA;
  return result(String(Math.round(r.aq)), null, r.aq);
}

const PENDING = result(DASH, "PENDING", null, "none");
const NEEDS_HR = result(DASH, "NEEDS HR", null, "none");
const hrPending = (r: LiveRecord) => (ppgValue(r, "hr").value !== null ? PENDING : NEEDS_HR);

/** The backend publishes the core estimate (and PSI) only after a minute of valid HR. */
export function coreValue(r: LiveRecord, digits = 1): Value {
  if (isNum(r.coreTempEst) && r.coreTempEst > 0) return result(r.coreTempEst.toFixed(digits), null, r.coreTempEst);
  if (r.armOk === false) return ARM_OFFLINE;
  return hrPending(r);
}

export function psiValue(r: LiveRecord, digits = 1): Value {
  if (isNum(r.psi) && r.psi >= 0) return result(r.psi.toFixed(digits), null, r.psi);
  if (r.armOk === false) return ARM_OFFLINE;
  return hrPending(r);
}

export function fmtBool(v: boolean | undefined, yes = "yes", no = "no"): string {
  if (v === true) return yes;
  if (v === false) return no;
  return DASH;
}

// ─── time ────────────────────────────────────────────────────────────────

/** Elapsed seconds as "4 s", "1 min 5 s", "12 min", "1 h 5 min" (lib/time.js fmtAgo). */
export function fmtAgo(seconds: number): string {
  if (!isNum(seconds)) return DASH;
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 10) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

const hms = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const hm = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export interface SimClock {
  /** Wall-clock ms at simulation time 0. */
  baseMs: number;
  /** Current simulation time, s. */
  t: number;
}

export const clockHMS = (c: SimClock, t: number): string => hms.format(c.baseMs + t * 1000);
export const clockHM = (c: SimClock, t: number): string => hm.format(c.baseMs + t * 1000);

/** Browser time-zone abbreviation, e.g. "IST" or "GMT+5:30". */
export function tzAbbrev(ms: number): string {
  try {
    const part = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" })
      .formatToParts(ms)
      .find((p) => p.type === "timeZoneName");
    return part ? part.value : "";
  } catch {
    return "";
  }
}

/** "m:ss" for scenario timers. */
export function fmtMinSec(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
