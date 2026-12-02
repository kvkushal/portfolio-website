import { pyRound } from "./pyround";
import { DISPLAY_BANDS, TH } from "./thresholds";

/**
 * Derived metrics, ported from backend.py ("ANALYTICS: HEAT INDEX, CORE
 * TEMPERATURE, PSI, TWA" and "ZONES AND BANDS"). Operation order follows the
 * Python so results match to the last rounded digit.
 */

/**
 * NWS heat index (°C) from ambient temperature and relative humidity. Never
 * reported below the air temperature (conservative in hot, dry air).
 */
export function computeHeatIndex(tempC: number, rh: number | null | undefined): number {
  if (!rh || rh <= 0) return pyRound(tempC, 1);
  const t = (tempC * 9) / 5 + 32;
  let hi = 0.5 * (t + 61.0 + (t - 68.0) * 1.2 + rh * 0.094);
  if ((hi + t) / 2 >= 80) {
    hi =
      -42.379 +
      2.04901523 * t +
      10.14333127 * rh -
      0.22475541 * t * rh -
      0.00683783 * t * t -
      0.05481717 * rh * rh +
      0.00122874 * t * t * rh +
      0.00085282 * t * rh * rh -
      0.00000199 * t * t * rh * rh;
    if (rh < 13 && t >= 80 && t <= 112) {
      hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
    } else if (rh > 85 && t >= 80 && t <= 87) {
      hi += ((rh - 85) / 10) * ((87 - t) / 5);
    }
  }
  return pyRound(Math.max(((hi - 32) * 5) / 9, tempC), 1);
}

// Core temperature is estimated from the heart-rate sequence with the Kalman
// filter of Buller et al. 2013 (Physiol. Meas. 34:781), stepped once a minute.
export const CT_INIT = 37.1;
const CT_GAMMA = 0.022 ** 2;
const CT_SIGMA = 18.88 ** 2;
const CT_B0 = -7887.1;
const CT_B1 = 384.4286;
const CT_B2 = -4.5714;
/** No valid HR for this long: the estimate is withdrawn and restarts from CT_INIT. */
export const CT_STALE_S = 600;

export class CoreTempEstimator {
  private ct = CT_INIT;
  private v = 0;
  private steps = 0;
  private minuteStart: number | null = null;
  private hrSum = 0;
  private hrN = 0;
  private lastHrTime: number | null = null;

  private reset(): void {
    this.ct = CT_INIT;
    this.v = 0;
    this.steps = 0;
  }

  /**
   * Feed one HR reading (null or <= 0 means no valid HR) at time `now` (s).
   * Returns the estimate in °C, or null until a full minute with valid HR has
   * been processed, or once HR has been missing for longer than CT_STALE_S.
   */
  update(hr: number | null | undefined, now: number): number | null {
    if (hr && hr > 0) {
      if (this.lastHrTime !== null && now - this.lastHrTime > CT_STALE_S) this.reset();
      this.lastHrTime = now;
      this.hrSum += hr;
      this.hrN += 1;
    }
    if (this.minuteStart === null) this.minuteStart = now;
    if (now - this.minuteStart >= 60) {
      if (this.hrN) {
        this.step(this.hrSum / this.hrN);
        this.steps += 1;
      }
      this.minuteStart = now;
      this.hrSum = 0;
      this.hrN = 0;
    }
    if (this.steps === 0 || this.lastHrTime === null || now - this.lastHrTime > CT_STALE_S) return null;
    return pyRound(this.ct, 2);
  }

  private step(hr: number): void {
    const vPred = this.v + CT_GAMMA;
    const c = 2 * CT_B2 * this.ct + CT_B1;
    const k = (vPred * c) / (c * c * vPred + CT_SIGMA);
    const hrModel = CT_B2 * this.ct ** 2 + CT_B1 * this.ct + CT_B0;
    this.ct = this.ct + k * (hr - hrModel);
    this.v = (1 - k * c) * vPred;
  }
}

// Physiological Strain Index, Moran et al. 1998 (0-10).
export const HR_REST = 70.0;
const PSI_HR_MAX = 180.0;
const PSI_CORE_MAX = 39.5;

/** PSI from HR and the core estimate; null when either is not available. */
export function computePsi(hr: number | null | undefined, coreTemp: number | null | undefined): number | null {
  if (hr === null || hr === undefined || hr <= 0 || coreTemp === null || coreTemp === undefined) return null;
  const hrC = (5.0 * (hr - HR_REST)) / (PSI_HR_MAX - HR_REST);
  const coreC = (5.0 * (coreTemp - CT_INIT)) / (PSI_CORE_MAX - CT_INIT);
  return pyRound(Math.min(Math.max(hrC + coreC, 0), 10.0), 2);
}

// 15-min time-weighted average CO: trapezoids between consecutive samples,
// divided by the time the samples cover (not by 900 s). Gaps longer than
// TWA_MAX_GAP_S are not interpolated and reduce coverage.
export const TWA_WINDOW_S = 900;
export const TWA_MAX_GAP_S = 60;

export type TwaSample = readonly [t: number, ppm: number];

/**
 * Add (now, coPpm) to `history` (mutated; oldest first), drop samples that
 * have left the 15-min window and return [twaPpm, coverageS]. coPpm null adds
 * no sample (CO unknown or the MQ7 warming up) but the window still moves.
 */
export function twaUpdate(history: TwaSample[], now: number, coPpm: number | null = null): [number | null, number] {
  if (coPpm !== null) history.push([now, coPpm]);
  const cutoff = now - TWA_WINDOW_S;
  while (history.length >= 2 && history[1][0] <= cutoff) history.shift();
  let total = 0;
  let covered = 0;
  let prev: TwaSample | null = null;
  for (const [t1, c1] of history) {
    if (prev !== null) {
      const t0 = prev[0];
      let c0 = prev[1];
      let dt = t1 - t0;
      if (dt > 0 && dt <= TWA_MAX_GAP_S && t1 > cutoff) {
        if (t0 < cutoff) {
          // clip the first segment at the window start
          c0 = c0 + ((c1 - c0) * (cutoff - t0)) / dt;
          dt = t1 - cutoff;
        }
        total += ((c0 + c1) / 2.0) * dt;
        covered += dt;
      }
    }
    prev = [t1, c1];
  }
  if (covered > 0) return [pyRound(total / covered, 2), covered];
  if (history.length && history[history.length - 1][0] > cutoff) {
    return [pyRound(history[history.length - 1][1], 2), 0];
  }
  return [null, 0];
}

/** Tanaka HRmax, 208 - 0.7 × age (README: HALO_PROFILE_AGE, default 30). */
export function hrMaxForAge(age: number): number {
  return pyRound(208 - 0.7 * age, 1);
}

export const DEFAULT_AGE = 30;

/** Edwards zone 0-5 from % of HRmax: <50, 50-60, 60-70, 70-80, 80-90, >=90. */
export function hrZone(hr: number, hrMax: number): number {
  const pct = (100.0 * hr) / hrMax;
  const uppers = [50, 60, 70, 80, 90];
  for (let zone = 0; zone < uppers.length; zone++) {
    if (pct < uppers[zone]) return zone;
  }
  return 5;
}

export const PSI_BANDS = ["none", "low", "moderate", "high", "very_high"] as const;
export type PsiBand = (typeof PSI_BANDS)[number];

/** Moran bands: 0-2 none/little, 3-4 low, 5-6 moderate, 7-8 high, 9-10 very high. */
export function psiBand(psi: number): PsiBand {
  const uppers = [3, 5, 7, 9];
  for (let i = 0; i < uppers.length; i++) {
    if (psi < uppers[i]) return PSI_BANDS[i];
  }
  return "very_high";
}

export const HEAT_BANDS = ["caution", "extreme_caution", "danger", "extreme_danger"] as const;
export type HeatBand = (typeof HEAT_BANDS)[number];

/** NWS heat index band, or null below caution (26.7 °C). */
export function heatBand(hi: number | null | undefined): HeatBand | null {
  if (hi === null || hi === undefined || hi < TH.HEAT_CAUTION) return null;
  if (hi < TH.HEAT_EXTREME_CAUTION) return "caution";
  if (hi < TH.HEAT_DANGER) return "extreme_caution";
  if (hi < TH.HEAT_EXTREME) return "danger";
  return "extreme_danger";
}

export const ACTIVITY_BANDS = ["sedentary", "light", "moderate", "vigorous"] as const;
export type ActivityBand = (typeof ACTIVITY_BANDS)[number];

export function activityBand(mg: number): ActivityBand {
  if (mg < DISPLAY_BANDS.ACT_LIGHT_MG) return "sedentary";
  if (mg < DISPLAY_BANDS.ACT_MODERATE_MG) return "light";
  if (mg < DISPLAY_BANDS.ACT_VIGOROUS_MG) return "moderate";
  return "vigorous";
}

const EARTH_R_M = 6371000.0;

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const p1 = lat1 * rad;
  const p2 = lat2 * rad;
  const dp = p2 - p1;
  const dl = (lon2 - lon1) * rad;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_R_M * Math.asin(Math.sqrt(Math.min(1, a)));
}

/** backend.py _gps_derived: [plausible, gpsOk, accuracy in m]. Accuracy is HDOP × 5 m, kept within 5-100 m. */
export function gpsDerived(r: {
  lat?: number;
  lon?: number;
  gpsFresh?: boolean;
  gpsHdop?: number;
}): [boolean, boolean, number | null] {
  const { lat, lon } = r;
  const plausible =
    lat !== undefined && lon !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  const gpsOk = r.gpsFresh !== undefined ? r.gpsFresh === true && plausible : plausible;
  let acc: number | null;
  if (r.gpsHdop !== undefined) acc = pyRound(Math.min(Math.max(r.gpsHdop * 5.0, 5.0), 100.0), 1);
  else acc = gpsOk ? 15 : null;
  return [plausible, gpsOk, acc];
}
