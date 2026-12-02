import { clamp, pyInt, pyRound } from "./pyround";
import { Rng } from "./rng";
import type { Reading } from "./types";

/**
 * TypeScript port of HALO's simulator (backend/simulator.py, class Scenario).
 * Same modes, phases, constants, curves and noise order; only the random
 * generator differs (see rng.ts). Battery simulation (--battery) is not
 * ported: like the default simulator and the straps without the GPIO 33
 * divider, no battery values are sent.
 *
 * Additions for the browser demo, marked "browser:" below: a configurable
 * MQ warm-up length, and a movable standing point for nominal mode so a
 * responder stays where a scenario left them.
 */

/** BMS College of Engineering, Bengaluru: the simulator's default base. */
export const BASE_LAT = 12.9414;
export const BASE_LON = 77.566;
export const M_PER_DEG_LAT = 110_574.0;

export const SHIFT_LOOP_S = 30 * 60;
/** Arm sensor bits: IMU 1 | BME 2 | PPG 4 | BATT 8. */
export const ARM_SENSORS_ALL = 15;

// Simulated MQ7 (same Rs/R0 curve as the firmware). R0 = 10.68 kΩ puts the 3100 mV ADC
// ceiling at 230 ppm, so readings above 230 ppm come out as 230 with co_sat.
const MQ7_VC = 5.0;
const MQ7_RL = 10.0;
const MQ7_R0 = 10.68;
const ADC_CEILING_MV = 3100;
export const CO_CEILING_PPM = 230.0;
/** simulator.py shift mode: MQ warm-up countdown after the simulated chest boot. */
export const MQ_WARMUP_SIM_S = 60;

export type ShiftPhase = "warmup" | "work" | "smoke" | "fall" | "recovery" | "walk";
export type Phase = ShiftPhase | "nominal";

export const SHIFT_PHASES: readonly { name: ShiftPhase; start: number; end: number; label: string }[] = [
  { name: "warmup", start: 0, end: 120, label: "WARM-UP WALK   z1-z2, light activity" },
  { name: "work", start: 120, end: 720, label: "HARD WORK      HR 150-178, vigorous bursts, heat index rising to ~42 C" },
  { name: "smoke", start: 720, end: 1080, label: "SMOKE / CO     CO 40->230 ppm, AQI 150->320, walking ~1 m/s" },
  { name: "fall", start: 1080, end: 1155, label: "FALL           impact, then 75 s motionless" },
  { name: "recovery", start: 1155, end: 1500, label: "RECOVERY REST  HR decays, sedentary" },
  {
    name: "walk",
    start: 1500,
    end: 1800,
    label: "NORMAL WALK    arm dropout at 26:00, IMU fault at 27:00, radio shadow at 28:00",
  },
];

export type Window = readonly [start: number, end: number];
/** Hard work inside a structure: no fresh GPS fix. */
export const INDOOR_GPS: Window = [360, 540];
/** Arm strap silent (arm_ok false). */
export const ARM_DROPOUT: Window = [1560, 1580];
/** Arm link up, MPU6050 not answering. */
export const IMU_FAULT: Window = [1620, 1640];
/** Nothing reaches the gateway: the backend raises LINK after 20 s. */
export const RADIO_SHADOW: Window = [1680, 1715];
export const FALL_IMPACT_S = 1080;
/** The arm confirms after 1.5 s of stillness. */
export const FALL_CONFIRMED_S = 1082;
/** The arm clears the latch after >= 15 s and 3 s of movement. */
export const FALL_CLEARED_S = 1158;
export const GET_UP_S = 1155;

/** Closed walking route from the base point, metres (east, north). */
export const PATH_M: readonly (readonly [number, number])[] = [
  [0.0, 0.0],
  [50.0, 0.0],
  [50.0, -50.0],
  [0.0, -90.0],
  [-65.0, -90.0],
  [-65.0, 0.0],
];
export const SPEED_M_S: Record<ShiftPhase, number> = {
  warmup: 1.2,
  work: 0.0,
  smoke: 1.0,
  fall: 0.0,
  recovery: 0.0,
  walk: 1.2,
};

const LEGS = PATH_M.map((a, i) => [a, PATH_M[(i + 1) % PATH_M.length]] as const);
const LEG_LENGTHS = LEGS.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
/** Length of the closed route, about 384 m. */
export const PATH_LENGTH_M = LEG_LENGTHS.reduce((s, x) => s + x, 0);

/** Point (east, north) in metres at distance distM along the closed route. */
export function pathPoint(distM: number): [number, number] {
  let d = ((distM % PATH_LENGTH_M) + PATH_LENGTH_M) % PATH_LENGTH_M;
  for (let i = 0; i < LEGS.length; i++) {
    const [a, b] = LEGS[i];
    const length = LEG_LENGTHS[i];
    if (d <= length) {
      const f = d / length;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    d -= length;
  }
  return [PATH_M[0][0], PATH_M[0][1]];
}

/** Distance along the route of the route point nearest to (east, north). */
export function nearestPathDistance(east: number, north: number): number {
  let best = 0;
  let bestD2 = Infinity;
  let acc = 0;
  for (let i = 0; i < LEGS.length; i++) {
    const [a, b] = LEGS[i];
    const length = LEG_LENGTHS[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const f = clamp(((east - a[0]) * dx + (north - a[1]) * dy) / (length * length), 0, 1);
    const px = a[0] + dx * f;
    const py = a[1] + dy * f;
    const d2 = (px - east) ** 2 + (py - north) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = acc + f * length;
    }
    acc += length;
  }
  return best;
}

/** MQ7 pin voltage (mV) for a CO level, inverting ppm = 99.042 * (Rs/R0)^-1.518. */
export function coPinMv(ppm: number): number {
  const rs = MQ7_R0 * (Math.max(ppm, 0.5) / 99.042) ** (-1.0 / 1.518);
  return pyRound(Math.min(((MQ7_VC * MQ7_RL) / (rs + MQ7_RL)) * 1000.0, ADC_CEILING_MV));
}

/** MQ135 pin voltage (mV) for an AQI value (AQI = mV * 500 / 3100). */
export function aqPinMv(aqi: number): number {
  return pyRound((aqi * 3100.0) / 500.0);
}

export function inWindow(t: number, w: Window): boolean {
  return w[0] <= t && t < w[1];
}

export function shiftPhaseAt(t: number): ShiftPhase {
  for (const p of SHIFT_PHASES) if (p.start <= t && t < p.end) return p.name;
  return SHIFT_PHASES[SHIFT_PHASES.length - 1].name;
}

export type Noise = (spread: number) => number;

/** simulator.py _gas(): [true CO ppm, AQI] for shift loop time t. */
export function shiftGas(t: number, n: Noise): [number, number] {
  if (t < 120) return [clamp(4 + n(0.8), 0.5, 10), 55 + n(2)];
  if (t < 720) return [clamp(6 + n(1.2), 0.5, 12), 75 + n(3)];
  if (t < 1080) {
    const u = t - 720;
    let co: number;
    let aqi: number;
    if (u < 240) {
      co = 40 + (220 * u) / 240;
      aqi = 150 + (170 * u) / 240;
    } else if (u < 300) {
      co = 260.0;
      aqi = 322 + 4 * Math.sin(u / 6);
    } else {
      co = 260 - (200 * (u - 300)) / 60;
      aqi = 322 - (192 * (u - 300)) / 60;
    }
    return [co + n(1.5), aqi + n(3)];
  }
  if (t < 1155) {
    const k = Math.exp(-(t - 1080) / 20.0);
    return [15 + 45 * k + n(0.8), 90 + 40 * k + n(2)];
  }
  if (t < 1500) return [clamp(6 + n(0.8), 0.5, 12), 65 + n(2)];
  return [clamp(4 + n(0.8), 0.5, 10), 55 + n(2)];
}

/** Arm-strap state the shift model carries between ticks. */
export interface ArmState {
  /** Last published HR/SpO2: the arm holds them during motion bursts (PPG motion gate). */
  held: [number, number];
  still: number;
  impactSent: boolean;
}

export function newArmState(): ArmState {
  return { held: [122, 98], still: 0, impactSent: false };
}

export type ArmFields = Required<
  Pick<
    Reading,
    | "hr"
    | "spo2"
    | "ppgQ"
    | "skin"
    | "ppgMotion"
    | "activityMg"
    | "stillS"
    | "temp"
    | "hum"
    | "pressure"
    | "bmeAlt"
    | "accel"
    | "fall"
  >
>;

/** simulator.py _arm(): arm-strap values for shift loop time t in phase ph. `step` is the tick count. */
export function shiftArm(state: ArmState, t: number, ph: ShiftPhase, dt: number, step: number, n: Noise): ArmFields {
  let burst = false;
  let hr: number;
  let spo2: number;
  let act: number;
  let q: number;
  let temp: number;
  let hum: number;
  if (ph === "warmup") {
    hr = 112 + (16 * t) / 120;
    spo2 = 98;
    act = 75 + n(8);
    q = 90;
    temp = 30.0;
    hum = 50.0;
  } else if (ph === "work") {
    const u = t - 120;
    hr = u < 30 ? 128 + (22 * u) / 30 : Math.min(178, 150 + (28 * (u - 30)) / 150) - Math.abs(n(0.8));
    spo2 = 97;
    burst = u % 15 < 9; // 9 s of vigorous movement, 6 s of static effort
    act = burst ? 650 + n(60) : 130 + n(6);
    q = burst ? 62 : 78;
    const f = Math.min(1.0, u / 480.0);
    temp = 30.0 + 6.5 * f;
    hum = 50.0 - 5.0 * f;
  } else if (ph === "smoke") {
    const u = t - 720;
    hr = 174 + 2 * Math.sin(u / 25);
    if (u < 120) spo2 = 97 - (4 * u) / 120;
    else if (u < 220) spo2 = 93 - (5 * (u - 120)) / 100;
    else if (u < 280) spo2 = 88;
    else spo2 = 88 + (7 * (u - 280)) / 80;
    act = 130 + n(8);
    q = 75;
    temp = 36.5;
    hum = 45.0;
  } else if (ph === "fall") {
    const u = t - 1080;
    hr = 160 - (10 * u) / 75;
    spo2 = 95;
    act = 4 + Math.abs(n(1.5));
    q = 82;
    temp = 36.5 - (3.5 * u) / 75;
    hum = 45.0 + (2.0 * u) / 75;
  } else if (ph === "recovery") {
    const u = t - 1155;
    hr = 95 + 55 * Math.exp(-u / 70.0);
    spo2 = 97;
    act = t < GET_UP_S + 5 ? 190 + n(15) : 25 + n(6);
    q = 92;
    const f = Math.min(1.0, u / 345.0);
    temp = 33.0 - 3.0 * f;
    hum = 47.0 + 3.0 * f;
  } else {
    hr = 115 + 3 * Math.sin(t / 40);
    spo2 = 98;
    act = 80 + n(8);
    q = 90;
    temp = 30.0;
    hum = 50.0;
  }

  // Stillness and the fall latch, as the arm reports them
  let accel = 1.0 + 0.3 * Math.sin(step * 0.4) + n(0.05);
  const fall = FALL_CONFIRMED_S <= t && t < FALL_CLEARED_S;
  if (ph === "fall") {
    if (!state.impactSent) {
      state.impactSent = true;
      accel = 3.6;
      act = 900;
    } else {
      accel = 1.0 + n(0.01);
    }
    state.still = Math.max(0.0, t - FALL_IMPACT_S);
  } else if (ph === "recovery" && t >= GET_UP_S + 5) {
    state.still += dt; // sitting; small movements every ~18 s
    if (state.still >= 18) state.still = 0.0;
    accel = 1.0 + n(0.03);
  } else {
    state.still = 0.0;
    if (ph === "work") {
      accel = burst ? 1.0 + 1.1 * Math.abs(Math.sin(step * 0.9)) + n(0.1) : 1.0 + n(0.08);
    }
  }

  let hrOut: number;
  let spo2Out: number;
  if (burst) {
    [hrOut, spo2Out] = state.held;
  } else {
    hrOut = pyRound(hr + n(1.0));
    spo2Out = pyRound(clamp(spo2 + n(0.3), 70, 100));
    state.held = [hrOut, spo2Out];
  }

  return {
    hr: hrOut,
    spo2: spo2Out,
    ppgQ: pyInt(clamp(q + n(3), 40, 99)),
    skin: true,
    ppgMotion: burst,
    activityMg: pyInt(clamp(act, 0, 2000)),
    stillS: pyInt(state.still),
    temp: pyRound(temp + n(0.05), 2),
    hum: pyRound(clamp(hum + n(0.3), 0, 100), 1),
    pressure: pyRound(913.2 + n(0.05), 1),
    bmeAlt: pyRound(905.0 + n(0.4), 1),
    accel: pyRound(clamp(accel, 0.0, 16.0), 3),
    fall,
  };
}

export interface SimulatorOptions {
  mode?: "nominal" | "shift";
  id?: string;
  seed?: number;
  base?: readonly [lat: number, lon: number];
  /** Shift mode: begin the loop at this time (simulator.py --start). */
  startS?: number;
  /**
   * browser: MQ warm-up seconds counted down after boot, or null for none.
   * simulator.py uses 60 s in shift mode and none in nominal mode.
   */
  mqWarmupS?: number | null;
}

/** simulator.py Scenario: tick(dt) advances the clock and returns the reading, or null in a radio shadow. */
export class Simulator {
  readonly mode: "nominal" | "shift";
  readonly id: string;
  readonly lat0: number;
  readonly lon0: number;
  readonly mPerDegLon: number;
  /** Seconds into the current loop (shift) or since start. */
  t: number;
  elapsed = 0;
  loop = 1;
  step = 0;
  seq = 0;
  private hum = 55.0;
  private dist: number;
  private lastFix: [number, number];
  private mqLeft: number | null;
  private arm: ArmState = newArmState();
  private readonly rng: Rng;
  /** browser: nominal mode stands here instead of at the base. */
  private stand: [number, number];

  constructor(opts: SimulatorOptions = {}) {
    const mode = opts.mode ?? "nominal";
    const startS = opts.startS ?? 0;
    if (!(startS >= 0 && startS < SHIFT_LOOP_S) || (startS && mode !== "shift")) {
      throw new RangeError("startS is for shift mode only, 0 to 29:59");
    }
    this.mode = mode;
    this.id = opts.id ?? "HALO-01";
    this.rng = new Rng(opts.seed ?? 1);
    [this.lat0, this.lon0] = opts.base ?? [BASE_LAT, BASE_LON];
    this.stand = [this.lat0, this.lon0];
    this.mPerDegLon = 111_320.0 * Math.cos((this.lat0 * Math.PI) / 180);
    this.t = startS;
    // metres walked along PATH_M (shift): what the phases before startS would have walked
    this.dist =
      mode === "shift"
        ? SHIFT_PHASES.reduce((s, p) => s + SPEED_M_S[p.name] * Math.max(0, Math.min(p.end, startS) - p.start), 0)
        : 0;
    const [east, north] = pathPoint(this.dist);
    this.lastFix = [pyRound(this.lat0 + north / M_PER_DEG_LAT, 7), pyRound(this.lon0 + east / this.mPerDegLon, 7)];
    const warm = opts.mqWarmupS === undefined ? (mode === "shift" ? MQ_WARMUP_SIM_S : null) : opts.mqWarmupS;
    this.mqLeft = warm === null || warm <= 0 ? null : warm;
  }

  readonly noise: Noise = (spread) => this.rng.gauss(0.0, spread);

  phase(): Phase {
    return this.mode === "nominal" ? "nominal" : shiftPhaseAt(this.t);
  }

  /** browser: move the nominal-mode standing point. */
  setStandPoint(lat: number, lon: number): void {
    this.stand = [lat, lon];
  }

  /** browser: end the MQ warm-up now (a scenario that skips it). */
  skipWarmup(): void {
    this.mqLeft = null;
  }

  /** Seconds of MQ warm-up left, or null once the sensors are ready. */
  warmupLeft(): number | null {
    return this.mqLeft;
  }

  tick(dt = 1.0): Reading | null {
    this.step += 1;
    this.elapsed += dt;
    this.t += dt;
    if (this.mode === "shift" && this.t >= SHIFT_LOOP_S) {
      this.t -= SHIFT_LOOP_S;
      this.loop += 1;
      this.arm = newArmState();
    }
    this.seq = (this.seq + 1) % 65536;
    const p = this.mode === "nominal" ? this.nominal() : this.shift(dt);
    this.mqCountdown(p, dt);
    return p;
  }

  /** MQ warm-up: mq_warmup_s = N, N-1, ... 1, 0 (one value per 1 s tick), then the key is left out. */
  private mqCountdown(p: Reading | null, dt: number): void {
    if (this.mqLeft === null) return;
    if (p !== null) p.mqWarmupS = Math.ceil(this.mqLeft);
    this.mqLeft = this.mqLeft > 0 ? Math.max(0.0, this.mqLeft - dt) : null;
  }

  private nominal(): Reading {
    const s = this.step;
    const n = this.noise;
    const hr = clamp(79.0 + 11.0 * Math.sin(s * 0.07) + n(0.4), 68.0, 90.0);
    const spo2 = clamp(98.9 + 0.9 * Math.sin(s * 0.05) + n(0.04), 98.0, 99.8);
    const co = clamp(5.5 + 4.5 * Math.sin(s * 0.1) + n(0.1), 1.0, 10.0);
    const temp = clamp(25.0 + n(0.05), 24.5, 25.5);
    const aq = clamp(52.0 + n(0.8), 49.0, 55.0);
    this.hum = clamp(this.hum + n(0.15), 50.0, 60.0);
    const accel = 1.0 + 0.3 * Math.sin(s * 0.4) + n(0.05);
    const p: Reading = { id: this.id, seq: this.seq };
    p.hr = pyRound(hr, 1);
    p.spo2 = pyRound(spo2, 1);
    p.ppgQ = pyInt(clamp(92 + n(2), 80, 99));
    p.skin = true;
    p.ppgMotion = false;
    p.activityMg = pyInt(clamp(75 + 15 * Math.sin(s * 0.3) + n(5), 50, 99));
    p.stillS = 0;
    p.temp = pyRound(temp, 2);
    p.hum = pyRound(this.hum, 1);
    p.pressure = pyRound(913.2 + n(0.05), 1);
    p.bmeAlt = pyRound(905.0 + n(0.4), 1);
    p.accel = pyRound(clamp(accel, 0.5, 2.0), 3);
    p.fall = false;
    p.lat = pyRound(this.stand[0] + n(0.00001), 7);
    p.lon = pyRound(this.stand[1] + n(0.00001), 7);
    p.alt = pyRound(905.0 + n(1.5), 1);
    p.gpsFresh = true;
    p.gpsUart = true;
    p.gpsSats = 8 + (s % 3 === 0 ? 1 : 0);
    p.gpsHdop = pyRound(clamp(1.0 + n(0.08), 0.8, 1.4), 1);
    p.gpsAgeS = s % 2;
    p.co = pyRound(co, 1);
    p.coRawMv = coPinMv(co);
    p.coSat = false;
    p.aq = pyRound(aq, 1);
    p.aqRawMv = aqPinMv(aq);
    p.armOk = true;
    p.armLossPct = pyInt(clamp(1 + n(1), 0, 3));
    p.rssi = pyRound(clamp(-65 + n(3), -90, -45), 1);
    p.snr = pyRound(clamp(9.5 + n(0.8), 5, 12), 1);
    p.armSensors = ARM_SENSORS_ALL;
    return p;
  }

  private shift(dt: number): Reading | null {
    const t = this.t;
    const n = this.noise;
    const ph = shiftPhaseAt(t);
    this.dist += SPEED_M_S[ph] * dt;
    const [east, north] = pathPoint(this.dist);
    if (inWindow(t, RADIO_SHADOW)) return null; // the chest transmits, nothing arrives

    const p: Reading = { id: this.id, seq: this.seq };

    // GPS (chest)
    if (inWindow(t, INDOOR_GPS)) {
      p.lat = this.lastFix[0];
      p.lon = this.lastFix[1];
      p.gpsFresh = false;
      p.gpsUart = true;
      p.gpsAgeS = pyInt(t - INDOOR_GPS[0]);
      p.alt = pyRound(905.0 + n(0.5), 1);
    } else {
      const lat = pyRound(this.lat0 + (north + n(0.8)) / M_PER_DEG_LAT, 7);
      const lon = pyRound(this.lon0 + (east + n(0.8)) / this.mPerDegLon, 7);
      this.lastFix = [lat, lon];
      p.lat = lat;
      p.lon = lon;
      p.gpsFresh = true;
      p.gpsUart = true;
      p.gpsAgeS = pyInt(this.step % 2);
      p.gpsSats = 7 + (this.step % 3);
      p.gpsHdop = pyRound(clamp(1.1 + n(0.12), 0.8, 1.6), 1);
      p.alt = pyRound(905.0 + n(1.5), 1);
    }

    // Gas sensors (chest)
    const [coTrue, aqi] = shiftGas(t, n);
    const co = Math.min(coTrue, CO_CEILING_PPM);
    p.co = pyRound(co, 1);
    p.coRawMv = coPinMv(co);
    p.coSat = coTrue >= CO_CEILING_PPM;
    p.aq = pyRound(clamp(aqi, 0, 500), 1);
    p.aqRawMv = aqPinMv(clamp(aqi, 0, 500));

    // Radio
    let rssi: number;
    let snr: number;
    if (inWindow(t, INDOOR_GPS) || ph === "work") {
      rssi = -88 + n(3);
      snr = 2.0 + n(1.5);
    } else if (ph === "smoke") {
      rssi = -80 + n(4);
      snr = 5.0 + n(1.5);
    } else {
      rssi = -63 + n(3);
      snr = 9.5 + n(1.0);
    }
    p.rssi = pyRound(clamp(rssi, -120, -40), 1);
    p.snr = pyRound(clamp(snr, -10, 12), 1);

    // Arm strap
    if (inWindow(t, ARM_DROPOUT)) {
      p.armOk = false;
      p.armSensors = 0;
      p.fall = false;
      return p;
    }
    p.armOk = true;
    p.armSensors = ARM_SENSORS_ALL;
    p.armLossPct = pyInt(clamp((ph === "work" ? 5 : 1) + n(1.5), 0, 12));
    Object.assign(p, shiftArm(this.arm, t, ph, dt, this.step, n));
    if (inWindow(t, IMU_FAULT)) {
      // as the hardware sends it: ACT/STILL 0, no AX/AY/AZ
      p.armSensors = ARM_SENSORS_ALL & ~1;
      p.activityMg = 0;
      p.stillS = 0;
      delete p.accel;
    }
    return p;
  }
}
