/**
 * Fall detection for Chip, built the way HALO's arm strap detects a fall:
 * an impact, then stillness, then a changed orientation. An impact alone is
 * an ordinary knock and is rejected.
 *
 * Everything here is pure and driven by timestamps in milliseconds, so it can
 * be tested with synthetic pointer and motion streams. The browser wiring
 * lives in engine.ts.
 *
 * Desktop: the pointer stands in for the accelerometer. Shaking the pointer
 * is shaking the table Chip stands on; its acceleration rocks Chip's body
 * (a rigid board rocking on two header-pin feet). A hard, sustained shake
 * knocks it over. The detector then watches for stillness and checks Chip's
 * tilt before it confirms.
 *
 * Phones: the same detector reads DeviceMotion (impact, free fall, movement)
 * and DeviceOrientation (the orientation change).
 */

// ---------------------------------------------------------------------------
// Pointer meter

/** Pointer acceleration that counts as "1 g" for display and for rocking Chip. */
export const POINTER_G = 60_000; // px/s²

/** Fastest believable hand speed; faster samples are clamped (px/s). */
const MAX_SPEED = 12_000;

export interface PointerMeterOptions {
  /** Velocity smoothing time constant (s). */
  tauV: number;
  /** Acceleration smoothing time constant (s). */
  tauA: number;
  /** Below this speed the pointer counts as stopped for stroke tracking (px/s). */
  deadband: number;
  /** A stroke counts towards a shake if it peaks at this speed (px/s)... */
  strokeSpeed: number;
  /** ...and travels at least this far (px). */
  strokeLength: number;
  /** Strokes needed inside `impactWindow` for an impact. */
  impactStrokes: number;
  impactWindow: number;
  /** Strokes needed inside `hardWindow`, at `hardSpeed` average peak, to knock Chip over. */
  hardStrokes: number;
  hardWindow: number;
  hardSpeed: number;
  /** Movement newer than this counts as "moving" (ms). */
  movingWindow: number;
}

export const POINTER_DEFAULTS: PointerMeterOptions = {
  tauV: 0.016,
  tauA: 0.024,
  deadband: 120,
  strokeSpeed: 1200,
  strokeLength: 40,
  impactStrokes: 3,
  impactWindow: 900,
  hardStrokes: 7,
  hardWindow: 1400,
  hardSpeed: 1700,
  movingWindow: 140,
};

export interface PointerReading {
  t: number;
  vx: number;
  vy: number;
  /** px/s */
  speed: number;
  /** px/s² */
  ax: number;
  ay: number;
  /** Acceleration magnitude in pointer g. */
  g: number;
  moving: boolean;
  /** At least two qualifying strokes in the last half second. */
  shaking: boolean;
  /**
   * Shake score, 0..1, from back-and-forth strokes in the last 0.7 s.
   * A single fast move to a button scores 0, so it never rocks Chip.
   */
  shake: number;
  /** Qualifying strokes in the impact window, on the busier axis. */
  strokes: number;
  /** Impact strength in pointer g, only on the reading that detects it. */
  impact: number;
  /** True on the reading where a hard, sustained shake is first seen. */
  hardShake: boolean;
  /** Direction of the latest stroke on the x axis. */
  direction: -1 | 1;
}

interface StrokeTrack {
  dir: -1 | 0 | 1;
  len: number;
  peak: number;
}

interface Stroke {
  t: number;
  peak: number;
  axis: 0 | 1;
}

export interface PointerMeter {
  /** Feed one pointer sample (CSS px, ms). */
  push(x: number, y: number, t: number): void;
  /** Advance time without a sample (the pointer is resting). */
  tick(t: number): PointerReading;
  readonly reading: PointerReading;
  reset(): void;
}

export function createPointerMeter(options: Partial<PointerMeterOptions> = {}): PointerMeter {
  const o = { ...POINTER_DEFAULTS, ...options };
  let has = false;
  let lx = 0;
  let ly = 0;
  let lt = 0;
  let vx = 0;
  let vy = 0;
  let ax = 0;
  let ay = 0;
  let gPeak = 0;
  let lastMoveAt = -Infinity;
  let lastImpactAt = -Infinity;
  let lastHardAt = -Infinity;
  let pendingImpact = 0;
  let pendingHard = false;
  let direction: -1 | 1 = 1;
  let strokes: Stroke[] = [];
  const tracks: [StrokeTrack, StrokeTrack] = [
    { dir: 0, len: 0, peak: 0 },
    { dir: 0, len: 0, peak: 0 },
  ];

  const emptyReading = (t: number): PointerReading => ({
    t,
    vx: 0,
    vy: 0,
    speed: 0,
    ax: 0,
    ay: 0,
    g: 0,
    moving: false,
    shaking: false,
    shake: 0,
    strokes: 0,
    impact: 0,
    hardShake: false,
    direction: 1,
  });
  let reading = emptyReading(0);

  function track(axis: 0 | 1, v: number, d: number, t: number) {
    const s = tracks[axis];
    const dir: -1 | 0 | 1 = v > o.deadband ? 1 : v < -o.deadband ? -1 : 0;
    if (dir !== 0 && dir === s.dir) {
      s.len += Math.abs(d);
      s.peak = Math.max(s.peak, Math.abs(v));
      return;
    }
    if (dir === s.dir) return;
    if (s.dir !== 0 && s.peak >= o.strokeSpeed && s.len >= o.strokeLength) {
      strokes.push({ t, peak: s.peak, axis });
      if (axis === 0) direction = s.dir;
    }
    s.dir = dir;
    s.len = dir === 0 ? 0 : Math.abs(d);
    s.peak = Math.abs(v);
  }

  function count(t: number, windowMs: number): { n: number; mean: number } {
    const n = [0, 0];
    const sum = [0, 0];
    for (const s of strokes) {
      if (t - s.t <= windowMs) {
        n[s.axis] += 1;
        sum[s.axis] += s.peak;
      }
    }
    const axis = n[0] >= n[1] ? 0 : 1;
    return { n: n[axis], mean: n[axis] ? sum[axis] / n[axis] : 0 };
  }

  function integrate(x: number, y: number, t: number) {
    if (!has) {
      has = true;
      lx = x;
      ly = y;
      lt = t;
      return;
    }
    const dtMs = t - lt;
    const dx = x - lx;
    const dy = y - ly;
    if (Math.abs(dx) + Math.abs(dy) >= 1) lastMoveAt = t;
    if (dtMs <= 0) {
      // Same timestamp (coalesced duplicates): keep the newest position.
      lx = x;
      ly = y;
      return;
    }
    const dt = Math.min(dtMs, 100) / 1000;
    const kv = 1 - Math.exp(-dt / o.tauV);
    // A pointer that jumps (a new window, a synthetic click) is not a 100 km/h hand.
    const rvx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, dx / dt));
    const rvy = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, dy / dt));
    const nvx = vx + (rvx - vx) * kv;
    const nvy = vy + (rvy - vy) * kv;
    const ka = 1 - Math.exp(-dt / o.tauA);
    ax += ((nvx - vx) / dt - ax) * ka;
    ay += ((nvy - vy) / dt - ay) * ka;
    vx = nvx;
    vy = nvy;
    lx = x;
    ly = y;
    lt = t;

    const g = Math.hypot(ax, ay) / POINTER_G;
    gPeak = Math.max(g, gPeak * Math.exp(-dt / 0.3));

    track(0, vx, dx, t);
    track(1, vy, dy, t);
    strokes = strokes.filter((s) => t - s.t <= 2000);

    const impact = count(t, o.impactWindow);
    if (impact.n >= o.impactStrokes && t - lastImpactAt >= 500) {
      lastImpactAt = t;
      pendingImpact = Math.max(pendingImpact, gPeak);
    }
    const hard = count(t, o.hardWindow);
    if (hard.n >= o.hardStrokes && hard.mean >= o.hardSpeed && t - lastHardAt >= 1500) {
      lastHardAt = t;
      pendingHard = true;
    }
  }

  function read(t: number): PointerReading {
    const recent = count(t, 500).n;
    const strokes700 = count(t, 700).n;
    reading = {
      t,
      vx,
      vy,
      speed: Math.hypot(vx, vy),
      ax,
      ay,
      g: Math.hypot(ax, ay) / POINTER_G,
      moving: t - lastMoveAt <= o.movingWindow,
      shaking: recent >= 2,
      shake: Math.min(1, Math.max(0, (strokes700 - 1) / 3)),
      strokes: count(t, o.impactWindow).n,
      impact: pendingImpact,
      hardShake: pendingHard,
      direction,
    };
    pendingImpact = 0;
    pendingHard = false;
    return reading;
  }

  return {
    push(x, y, t) {
      integrate(x, y, t);
    },
    tick(t) {
      // No sample for a couple of frames: the pointer is resting, so feed
      // its last position again and let velocity fall to zero.
      if (has && t - lt > 32) integrate(lx, ly, t);
      return read(t);
    },
    get reading() {
      return reading;
    },
    reset() {
      has = false;
      vx = vy = ax = ay = gPeak = 0;
      strokes = [];
      tracks[0] = { dir: 0, len: 0, peak: 0 };
      tracks[1] = { dir: 0, len: 0, peak: 0 };
      pendingImpact = 0;
      pendingHard = false;
      reading = emptyReading(lt);
    },
  };
}

// ---------------------------------------------------------------------------
// Body physics: a rigid board rocking on two feet

export type BodyPhase = "upright" | "tipping" | "down" | "rising";

export interface BodyState {
  /** Tilt in radians. Positive is clockwise (tipping right, about the right foot). */
  theta: number;
  /** rad/s */
  omega: number;
  phase: BodyPhase;
}

export interface BodyParams {
  /** Tilt past which the centre of mass leaves the feet (rad). */
  alpha: number;
  /** Lying angle (rad). */
  rest: number;
  /** Rocking frequency parameter p (rad/s); higher is a smaller, quicker body. */
  p: number;
  /** Share of angular velocity kept when the rocking lands on the other foot. */
  footRestitution: number;
  /** Share kept when the board hits the floor (the bounce). */
  floorRestitution: number;
  /** Air damping (1/s). */
  damping: number;
  /** A shake on its own can tilt Chip at most this share of `alpha`. */
  shakeLimit: number;
  /** Getting up: spring stiffness (1/s²) and damping (1/s). */
  riseK: number;
  riseC: number;
}

export const BODY_DEFAULTS: Omit<BodyParams, "alpha" | "rest"> = {
  p: 7.5,
  footRestitution: 0.72,
  floorRestitution: 0.3,
  damping: 0.9,
  shakeLimit: 0.8,
  riseK: 70,
  riseC: 11,
};

export interface BodyStep {
  state: BodyState;
  /** The board touched the floor during this step. */
  landed: boolean;
  /** Chip came to rest lying down during this step. */
  settled: boolean;
  /** Chip finished getting up during this step. */
  stood: boolean;
}

export function uprightBody(): BodyState {
  return { theta: 0, omega: 0, phase: "upright" };
}

/**
 * Advance the body by `dt` seconds under a ground acceleration in g
 * (positive: the table moves right, so Chip's inertia pushes it left).
 */
export function stepBody(input: BodyState, dt: number, groundG: number, p: BodyParams): BodyStep {
  const s: BodyState = { ...input };
  let landed = false;
  let settled = false;
  let stood = false;
  if (s.phase === "down" || dt <= 0) return { state: s, landed, settled, stood };

  const steps = Math.max(1, Math.ceil(dt / 0.004));
  const h = dt / steps;
  const p2 = p.p * p.p;

  for (let i = 0; i < steps; i++) {
    if (s.phase === "rising") {
      const acc = -p.riseK * s.theta - p.riseC * s.omega;
      s.omega += acc * h;
      s.theta += s.omega * h;
      if (Math.abs(s.theta) < p.alpha * 0.45) s.phase = "upright";
      continue;
    }

    if (s.phase === "upright" && s.theta === 0) {
      // Standing on both feet: it only lifts off when the shake beats gravity.
      if (Math.abs(groundG) <= Math.tan(p.alpha) && Math.abs(s.omega) < 1e-3) {
        s.omega = 0;
        continue;
      }
      if (s.omega === 0) s.theta = groundG > 0 ? -1e-5 : 1e-5;
    }

    const side = s.theta > 0 ? 1 : s.theta < 0 ? -1 : Math.sign(s.omega) || 1;
    const lean = p.alpha - side * s.theta;
    // Once it is going over, a continuing shake barely matters.
    const shake = s.phase === "tipping" ? groundG * 0.3 : groundG;
    const acc = -side * p2 * Math.sin(lean) - p2 * shake * Math.cos(lean) - p.damping * s.omega;
    s.omega += acc * h;
    const before = s.theta;
    s.theta += s.omega * h;

    if (s.phase === "upright") {
      if (before !== 0 && Math.sign(s.theta) !== Math.sign(before)) {
        // Landed on the other foot: the impact takes some energy out.
        s.omega *= p.footRestitution;
        if (Math.abs(s.omega) < 0.05) {
          s.theta = 0;
          s.omega = 0;
        }
      }
      const limit = p.alpha * p.shakeLimit;
      if (Math.abs(s.theta) > limit) {
        // The pins flex but hold: a shake alone never tips Chip.
        s.theta = Math.sign(s.theta) * limit;
        if (Math.sign(s.omega) === Math.sign(s.theta)) s.omega *= -0.35;
      }
      continue;
    }

    // Tipping: past alpha gravity takes over until the board meets the floor.
    if (side * s.theta < p.alpha * 0.5 && side * s.omega < 0) {
      // It never made it over and is falling back onto its feet.
      s.phase = "upright";
      continue;
    }
    if (Math.abs(s.theta) >= p.rest) {
      const dir = Math.sign(s.theta);
      s.theta = dir * p.rest;
      landed = true;
      if (Math.abs(s.omega) > 0.7) {
        s.omega = -s.omega * p.floorRestitution;
      } else {
        s.omega = 0;
        s.phase = "down";
        settled = true;
        break;
      }
    }
  }

  if (s.phase === "upright" && input.phase === "rising") stood = true;
  return { state: s, landed, settled, stood };
}

/** Knock Chip over towards `side` (-1 left, 1 right). */
export function knockBody(input: BodyState, side: -1 | 1, p: BodyParams): BodyState {
  if (input.phase !== "upright") return input;
  let theta = input.theta;
  if (Math.sign(theta) !== side) theta = side * 1e-4;
  // Enough spin to carry the centre of mass over the foot, plus a margin.
  const lean = p.alpha - side * theta;
  const needed = Math.sqrt(Math.max(0, 2 * p.p * p.p * (1 - Math.cos(lean))));
  return { theta, omega: side * (needed * 1.12 + 0.9), phase: "tipping" };
}

export function riseBody(input: BodyState): BodyState {
  if (input.phase !== "down" && input.phase !== "tipping") return input;
  return { ...input, omega: 0, phase: "rising" };
}

// ---------------------------------------------------------------------------
// Three-stage detector

export type FallStage = "monitoring" | "impact" | "down";

export type FallEvent =
  | { type: "impact"; t: number; g: number }
  | { type: "stillness"; t: number }
  | { type: "orientation"; t: number; tilt: number }
  | { type: "confirmed"; t: number }
  | { type: "rejected"; t: number; reason: "orientation" | "moving" }
  | { type: "cleared"; t: number };

export interface FallInput {
  t: number;
  /** Impact strength (g) on the sample that saw one, else 0. */
  impact: number;
  moving: boolean;
  /** Still being shaken: does not count as getting-up movement. */
  shaking: boolean;
  /** Orientation change since before the impact, in degrees. */
  tilt: number;
}

export interface FallDetectorOptions {
  /** Impacts below this strength are ignored (g). */
  impactG: number;
  /** Stillness needed after the impact (ms). */
  stillMs: number;
  /** Orientation change that confirms a fall (degrees). */
  tiltDeg: number;
  /** Give up waiting for stillness this long after the last impact (ms). */
  impactTimeoutMs: number;
  /** Movement needed to get back up (ms). */
  recoverMs: number;
  /** Quiet period after getting up before another impact counts (ms). */
  cooldownMs: number;
}

export const FALL_DEFAULTS: FallDetectorOptions = {
  impactG: 0.4,
  stillMs: 1000,
  tiltDeg: 60,
  impactTimeoutMs: 4000,
  recoverMs: 2000,
  cooldownMs: 1500,
};

export type FallResult = "confirmed" | "rejected-orientation" | "rejected-moving";

export interface FallSnapshot {
  stage: FallStage;
  impactAt: number | null;
  impactG: number;
  /** How long the input has been still since the impact (ms). */
  stillFor: number;
  tilt: number;
  /** Getting-up movement collected so far (ms). */
  recovered: number;
  lastResult: FallResult | null;
  lastResultAt: number | null;
}

export interface FallDetector {
  step(input: FallInput): FallEvent[];
  readonly snapshot: FallSnapshot;
  reset(): void;
}

export function createFallDetector(options: Partial<FallDetectorOptions> = {}): FallDetector {
  const o = { ...FALL_DEFAULTS, ...options };
  let stage: FallStage = "monitoring";
  let lastT: number | null = null;
  let impactAt: number | null = null;
  let impactG = 0;
  let stillSince: number | null = null;
  let recovered = 0;
  let cooldownUntil = -Infinity;
  let tilt = 0;
  let lastResult: FallResult | null = null;
  let lastResultAt: number | null = null;
  let stillFor = 0;

  const finish = (result: FallResult, t: number) => {
    lastResult = result;
    lastResultAt = t;
  };

  return {
    step(i) {
      const events: FallEvent[] = [];
      const dt = lastT === null ? 0 : Math.max(0, i.t - lastT);
      lastT = i.t;
      tilt = i.tilt;
      stillFor = 0;

      if (stage === "monitoring") {
        if (i.impact >= o.impactG && i.t >= cooldownUntil) {
          stage = "impact";
          impactAt = i.t;
          impactG = i.impact;
          stillSince = null;
          recovered = 0;
          events.push({ type: "impact", t: i.t, g: i.impact });
        } else if (i.tilt >= o.tiltDeg) {
          // Lying down without a confirmed fall (for example the user kept
          // moving): the same movement rule gets Chip back up.
          recovered = collect(recovered, i, dt);
          if (recovered >= o.recoverMs) {
            recovered = 0;
            cooldownUntil = i.t + o.cooldownMs;
            events.push({ type: "cleared", t: i.t });
          }
        } else {
          recovered = 0;
        }
        return events;
      }

      if (stage === "impact") {
        if (i.impact >= o.impactG) {
          impactAt = i.t;
          impactG = Math.max(impactG, i.impact);
          stillSince = null;
        }
        if (!i.moving) {
          stillSince ??= i.t;
          stillFor = i.t - stillSince;
          if (stillFor >= o.stillMs) {
            events.push({ type: "stillness", t: i.t });
            if (i.tilt >= o.tiltDeg) {
              events.push({ type: "orientation", t: i.t, tilt: i.tilt });
              events.push({ type: "confirmed", t: i.t });
              stage = "down";
              recovered = 0;
              finish("confirmed", i.t);
            } else {
              events.push({ type: "rejected", t: i.t, reason: "orientation" });
              stage = "monitoring";
              finish("rejected-orientation", i.t);
            }
          }
        } else {
          stillSince = null;
          if (impactAt !== null && i.t - impactAt >= o.impactTimeoutMs) {
            events.push({ type: "rejected", t: i.t, reason: "moving" });
            stage = "monitoring";
            finish("rejected-moving", i.t);
          }
        }
        return events;
      }

      // Down: a confirmed fall stays flagged until Chip has been moved enough.
      recovered = collect(recovered, i, dt);
      if (recovered >= o.recoverMs) {
        recovered = 0;
        stage = "monitoring";
        cooldownUntil = i.t + o.cooldownMs;
        events.push({ type: "cleared", t: i.t });
      }
      return events;
    },
    get snapshot(): FallSnapshot {
      return { stage, impactAt, impactG, stillFor, tilt, recovered, lastResult, lastResultAt };
    },
    reset() {
      stage = "monitoring";
      impactAt = null;
      impactG = 0;
      stillSince = null;
      recovered = 0;
      stillFor = 0;
    },
  };
}

function collect(recovered: number, i: FallInput, dt: number): number {
  if (i.moving && !i.shaking) return recovered + dt;
  // Pauses wear the count down slowly instead of resetting it.
  return Math.max(0, recovered - dt * 0.5);
}

// ---------------------------------------------------------------------------
// Device motion (phones)

export const GRAVITY = 9.80665;

export interface DeviceMeterOptions {
  /** Acceleration that counts as an impact (g). */
  impactG: number;
  /** Below this the phone is in free fall (g)... */
  freeFallG: number;
  /** ...for at least this long (ms). */
  freeFallMs: number;
  /** Deviation from 1 g that counts as movement (g). */
  movingG: number;
  /** Rotation rate that counts as movement (deg/s). */
  movingRate: number;
}

export const DEVICE_DEFAULTS: DeviceMeterOptions = {
  impactG: 2.6,
  freeFallG: 0.35,
  freeFallMs: 90,
  movingG: 0.18,
  movingRate: 35,
};

export interface DeviceReading {
  t: number;
  g: number;
  impact: number;
  moving: boolean;
  shaking: boolean;
  /** Orientation change since before the last impact (degrees), 0 without one. */
  tilt: number;
}

type Vec3 = readonly [number, number, number];

/** Up vector in device coordinates from DeviceOrientation beta/gamma (degrees). */
export function upFromOrientation(beta: number, gamma: number): Vec3 {
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  return [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
}

export function angleBetween(a: Vec3, b: Vec3): number {
  const la = Math.hypot(a[0], a[1], a[2]);
  const lb = Math.hypot(b[0], b[1], b[2]);
  if (la === 0 || lb === 0) return 0;
  const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

export interface DeviceMeter {
  /** accelerationIncludingGravity in m/s², rotationRate magnitude in deg/s. */
  pushMotion(ax: number, ay: number, az: number, t: number, rotationRate?: number): void;
  /** DeviceOrientation beta and gamma in degrees. */
  pushOrientation(beta: number, gamma: number, t: number): void;
  tick(t: number): DeviceReading;
  /** Forget the pre-impact orientation (after Chip gets back up). */
  clearReference(): void;
  readonly reading: DeviceReading;
}

export function createDeviceMeter(options: Partial<DeviceMeterOptions> = {}): DeviceMeter {
  const o = { ...DEVICE_DEFAULTS, ...options };
  let g = 1;
  let lastT = 0;
  let lastMoveAt = -Infinity;
  let lastShakeAt = -Infinity;
  let freeFallSince: number | null = null;
  let freeFallFired = false;
  let pendingImpact = 0;
  let lastImpactAt = -Infinity;
  // Gravity direction: low-passed acceleration, replaced by orientation when available.
  let lp: [number, number, number] = [0, 0, 0];
  let lpReady = false;
  let orientUp: Vec3 | null = null;
  let orientAt = -Infinity;
  const history: { t: number; up: Vec3 }[] = [];
  let reference: Vec3 | null = null;
  let reading: DeviceReading = { t: 0, g: 1, impact: 0, moving: false, shaking: false, tilt: 0 };

  const currentUp = (t: number): Vec3 | null => {
    if (orientUp && t - orientAt < 500) return orientUp;
    return lpReady ? lp : null;
  };

  const remember = (t: number) => {
    const up = currentUp(t);
    if (!up) return;
    const last = history[history.length - 1];
    if (!last || t - last.t >= 50) history.push({ t, up: [up[0], up[1], up[2]] });
    while (history.length && t - history[0].t > 1500) history.shift();
  };

  return {
    pushMotion(ax, ay, az, t, rotationRate = 0) {
      const dt = lastT ? Math.min(0.1, Math.max(0, (t - lastT) / 1000)) : 0;
      lastT = t;
      g = Math.hypot(ax, ay, az) / GRAVITY;
      if (Math.abs(g - 1) > o.movingG || rotationRate > o.movingRate) lastMoveAt = t;
      if (g > 1.8) lastShakeAt = t;

      if (!lpReady) {
        lp = [ax, ay, az];
        lpReady = true;
      } else {
        const k = 1 - Math.exp(-dt / 0.35);
        lp = [lp[0] + (ax - lp[0]) * k, lp[1] + (ay - lp[1]) * k, lp[2] + (az - lp[2]) * k];
      }

      let impact = 0;
      if (g >= o.impactG) impact = g;
      if (g < o.freeFallG) {
        freeFallSince ??= t;
        if (!freeFallFired && t - freeFallSince >= o.freeFallMs) {
          freeFallFired = true;
          impact = Math.max(impact, o.impactG);
        }
      } else {
        freeFallSince = null;
        freeFallFired = false;
      }

      if (impact > 0 && t - lastImpactAt > 400) {
        // Orientation before the impact: the oldest sample from the last
        // second, so the impact's own spike does not pollute it.
        const before = history.find((h) => t - h.t <= 1000 && t - h.t >= 250) ?? history[0];
        reference = before ? before.up : currentUp(t);
        lastImpactAt = t;
      }
      if (impact > 0) pendingImpact = Math.max(pendingImpact, impact);
      remember(t);
    },
    pushOrientation(beta, gamma, t) {
      orientUp = upFromOrientation(beta, gamma);
      orientAt = t;
      remember(t);
    },
    tick(t) {
      const up = currentUp(t);
      reading = {
        t,
        g,
        impact: pendingImpact,
        moving: t - lastMoveAt <= 250,
        shaking: t - lastShakeAt <= 400,
        tilt: reference && up ? angleBetween(reference, up) : 0,
      };
      pendingImpact = 0;
      return reading;
    },
    clearReference() {
      reference = null;
    },
    get reading() {
      return reading;
    },
  };
}
