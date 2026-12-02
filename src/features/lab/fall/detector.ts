/**
 * HALO arm strap motion and fall logic, ported from MotionTracker and
 * FallDetector in arm_strap_v2.ino. The firmware counts samples at 100 Hz;
 * this port uses timestamps, so it also runs on a phone's DeviceMotion events
 * (about 60 Hz). Thresholds are the firmware's.
 *
 * Fall: (1) a trigger, |a| above 2.5 g or free fall below 0.5 g for 80 ms;
 * (2) within 5 s, 1.5 s of stillness (|a| within 1 g +/- 0.25 g, rotation
 * below 0.5 rad/s); (3) evidence: the arm turned at least 35 degrees between
 * the gravity vector before the trigger and the one during the stillness, or
 * the peak was at least 3.5 g, or the free fall lasted at least 150 ms.
 * A confirmed fall stays latched for at least 15 s and until 3 s of movement.
 */

export const GRAVITY = 9.80665;

export const FALL = {
  IMPACT_G: 2.5,
  FREEFALL_G: 0.5,
  FREEFALL_MIN_MS: 80,
  STILL_ACCEL_TOL_G: 0.25,
  STILL_GYRO_TOL: 0.5,
  STILL_MS: 1500,
  CONFIRM_TIMEOUT_MS: 5000,
  ORIENT_DEG: 35,
  STRONG_G: 3.5,
  LONG_FF_MS: 150,
  /** g_pre is the mean acceleration from 1.0 s to 0.2 s before the trigger ... */
  HIST_MS: 1000,
  PRE_SKIP_MS: 200,
  /** ... and needs at least 0.4 s of samples in that window. */
  PRE_MIN_MS: 400,
  HOLD_MS: 15_000,
  CLEAR_MG: 50,
  CLEAR_MS: 3000,
  CLEAR_GAP_MS: 1500,
} as const;

export const MOTION = {
  WINDOW_MS: 1000,
  LP_TAU_S: 0.5,
  DYN_G: 0.08,
  GYRO_RADS: 0.35,
  QUIET_G: 0.02,
  QUIET_MS: 1000,
  CAL_TAU_S: 5,
  BIAS_MAX: 0.2,
  G_MIN: 0.9,
  G_MAX: 1.1,
} as const;

/** Activity (ENMO, mg), stillness and gyro bias, from the arm strap's MotionTracker. */
export class MotionTracker {
  private lp: [number, number, number] = [0, 0, 1];
  private lpInit = false;
  private enmo: { t: number; mg: number }[] = [];
  private enmoSum = 0;
  private bias: [number, number, number] = [0, 0, 0];
  private gLevel = 1;
  private quietSinceMs: number | null = null;
  private lastT: number | null = null;
  private lastMoveMs = 0;

  activityMg = 0;
  stillS = 0;
  gyroMag = 0;
  dynG = 0;
  moving = false;

  reset(nowMs = 0): void {
    this.lpInit = false;
    this.enmo = [];
    this.enmoSum = 0;
    this.quietSinceMs = null;
    this.lastT = null;
    this.lastMoveMs = nowMs;
    this.activityMg = 0;
    this.stillS = 0;
    this.gyroMag = 0;
    this.dynG = 0;
    this.moving = false;
  }

  /** a in m/s^2, gyro in rad/s. */
  update(ax: number, ay: number, az: number, gx: number, gy: number, gz: number, nowMs: number): void {
    const dt = this.lastT === null ? 0.01 : Math.max(0, Math.min(0.1, (nowMs - this.lastT) / 1000));
    this.lastT = nowMs;
    const v: [number, number, number] = [ax / GRAVITY, ay / GRAVITY, az / GRAVITY];
    const mag = Math.hypot(v[0], v[1], v[2]);

    // ENMO = max(|a| / g_rest - 1, 0), averaged over the last second.
    const mg = Math.min(65_535, Math.max(0, mag / this.gLevel - 1) * 1000);
    this.enmo.push({ t: nowMs, mg });
    this.enmoSum += mg;
    while (this.enmo.length > 1 && nowMs - this.enmo[0].t >= MOTION.WINDOW_MS) {
      this.enmoSum -= this.enmo[0].mg;
      this.enmo.shift();
    }
    this.activityMg = this.enmoSum / this.enmo.length;

    // Dynamic acceleration against a 0.5 s low-pass of the vector.
    if (!this.lpInit) {
      this.lp = [v[0], v[1], v[2]];
      this.lpInit = true;
    }
    const lpAlpha = 1 - Math.exp(-dt / MOTION.LP_TAU_S);
    let d2 = 0;
    for (let i = 0; i < 3; i++) {
      this.lp[i] += lpAlpha * (v[i] - this.lp[i]);
      const d = v[i] - this.lp[i];
      d2 += d * d;
    }
    this.dynG = Math.sqrt(d2);

    const g: [number, number, number] = [gx, gy, gz];
    this.gyroMag = Math.hypot(gx - this.bias[0], gy - this.bias[1], gz - this.bias[2]);

    this.moving = this.dynG > MOTION.DYN_G || this.gyroMag > MOTION.GYRO_RADS;
    if (this.moving) this.lastMoveMs = nowMs;
    this.stillS = Math.floor((nowMs - this.lastMoveMs) / 1000);

    // At rest: learn the gyro zero-rate offset and the sensor's own 1 g level.
    if (this.dynG < MOTION.QUIET_G) {
      if (this.quietSinceMs === null) this.quietSinceMs = nowMs;
    } else {
      this.quietSinceMs = null;
    }
    if (this.quietSinceMs !== null && nowMs - this.quietSinceMs >= MOTION.QUIET_MS) {
      const calAlpha = 1 - Math.exp(-dt / MOTION.CAL_TAU_S);
      for (let i = 0; i < 3; i++) {
        this.bias[i] += calAlpha * (g[i] - this.bias[i]);
        this.bias[i] = Math.min(MOTION.BIAS_MAX, Math.max(-MOTION.BIAS_MAX, this.bias[i]));
      }
      this.gLevel += calAlpha * (mag - this.gLevel);
      this.gLevel = Math.min(MOTION.G_MAX, Math.max(MOTION.G_MIN, this.gLevel));
    }
  }
}

export type FallEvent = "trigger" | "confirm" | "reject" | "cancel" | "clear";

export type Evidence = "orientation" | "impact" | "freefall";

export interface FallSnapshot {
  /** Waiting for stillness after a trigger. */
  triggered: boolean;
  triggerAtMs: number | null;
  /** What started it: an impact above 2.5 g, or a free fall of 80 ms. */
  triggerKind: "impact" | "freefall" | null;
  /** |a| at the trigger, g. */
  triggerG: number;
  /** Peak |a| since the trigger, g. */
  peakG: number;
  /** Longest free fall since the trigger, ms. */
  freefallMs: number;
  /** Current still run, ms (0 when moving). */
  stillMs: number;
  /** Angle between g_pre and the mean of the current still run, degrees; null when unknown. */
  angleDeg: number | null;
  /** The stillness check ran without evidence; still watching until the timeout. */
  stillNoEvidence: boolean;
  latched: boolean;
  confirmAtMs: number | null;
  /** Which evidence confirmed the latched fall. */
  evidence: Evidence[];
  /** Sustained movement counted toward clearing the latch, ms. */
  clearMoveMs: number;
}

interface HistSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

/** Angle between two vectors in degrees (0 if either is near zero). */
export function angleBetweenDeg(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const na = Math.hypot(ax, ay, az);
  const nb = Math.hypot(bx, by, bz);
  if (na < 0.1 || nb < 0.1) return 0;
  const c = Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / (na * nb)));
  return (Math.acos(c) * 180) / Math.PI;
}

export class FallDetector {
  private hist: HistSample[] = [];
  private triggered = false;
  private impactTrig = false;
  private preValid = false;
  private pre: [number, number, number] = [0, 0, 0];
  private trigMs = 0;
  private trigG = 0;
  private peakG = 0;
  private ffActive = false;
  private ffStartMs = 0;
  private ffDurMs = 0;
  private ffMaxMs = 0;
  private stillRun = false;
  private stillSinceMs = 0;
  private stillNoEvidence = false;
  private sum: [number, number, number] = [0, 0, 0];
  private sN = 0;
  private latched = false;
  private moveRun = false;
  private confirmMs = 0;
  private moveSinceMs = 0;
  private lastMoveMs = 0;
  private evidence: Evidence[] = [];
  private lastAngle: number | null = null;
  private nowMs = 0;

  reset(): void {
    this.hist = [];
    this.triggered = false;
    this.impactTrig = false;
    this.preValid = false;
    this.ffActive = false;
    this.ffDurMs = 0;
    this.ffMaxMs = 0;
    this.stillRun = false;
    this.stillNoEvidence = false;
    this.sum = [0, 0, 0];
    this.sN = 0;
    this.latched = false;
    this.moveRun = false;
    this.evidence = [];
    this.lastAngle = null;
    this.peakG = 0;
    this.trigG = 0;
  }

  /** Drops a pending trigger (sensor gap); a latched fall stays latched. */
  cancelTrigger(): void {
    this.triggered = false;
    this.stillRun = false;
    this.ffActive = false;
    this.moveRun = false;
    this.hist = [];
  }

  /**
   * One IMU sample. a in m/s^2, gyroMag in rad/s with the bias removed,
   * activityMg from MotionTracker. Returns the events this sample caused.
   */
  update(ax: number, ay: number, az: number, gyroMag: number, activityMg: number, nowMs: number): FallEvent[] {
    const x = ax / GRAVITY;
    const y = ay / GRAVITY;
    const z = az / GRAVITY;
    const mag = Math.hypot(x, y, z);
    const events: FallEvent[] = [];
    this.nowMs = nowMs;

    this.hist.push({ t: nowMs, x, y, z });
    while (this.hist.length > 1 && nowMs - this.hist[0].t >= FALL.HIST_MS) this.hist.shift();

    if (mag < FALL.FREEFALL_G) {
      if (!this.ffActive) {
        this.ffActive = true;
        this.ffStartMs = nowMs;
      }
      this.ffDurMs = nowMs - this.ffStartMs;
    } else {
      this.ffActive = false;
      this.ffDurMs = 0;
    }

    if (this.latched) {
      // Release only after the hold AND sustained movement; short pauses do not restart the count.
      if (activityMg > FALL.CLEAR_MG) {
        if (!this.moveRun) {
          this.moveRun = true;
          this.moveSinceMs = nowMs;
        }
        this.lastMoveMs = nowMs;
      } else if (this.moveRun && nowMs - this.lastMoveMs > FALL.CLEAR_GAP_MS) {
        this.moveRun = false;
      }
      if (nowMs - this.confirmMs >= FALL.HOLD_MS && this.moveRun && this.lastMoveMs - this.moveSinceMs >= FALL.CLEAR_MS) {
        this.latched = false;
        this.moveRun = false;
        events.push("clear");
      }
    }

    if (!this.triggered) {
      const impact = mag > FALL.IMPACT_G;
      const freefall = this.ffActive && this.ffDurMs >= FALL.FREEFALL_MIN_MS;
      if (impact || freefall) {
        this.triggered = true;
        this.impactTrig = impact;
        this.trigMs = nowMs;
        this.trigG = mag;
        this.peakG = mag;
        this.ffMaxMs = this.ffDurMs;
        this.stillRun = false;
        this.stillNoEvidence = false;
        this.lastAngle = null;
        // g_pre: mean of the samples from 1.0 s to 0.2 s before the trigger.
        let s0 = 0;
        let s1 = 0;
        let s2 = 0;
        let c = 0;
        let oldest = nowMs;
        for (const h of this.hist) {
          if (nowMs - h.t < FALL.PRE_SKIP_MS) continue;
          s0 += h.x;
          s1 += h.y;
          s2 += h.z;
          c++;
          oldest = Math.min(oldest, h.t);
        }
        this.preValid = c > 0 && nowMs - oldest >= FALL.PRE_SKIP_MS + FALL.PRE_MIN_MS - 15;
        if (this.preValid) this.pre = [s0 / c, s1 / c, s2 / c];
        events.push("trigger");
      }
      return events;
    }

    if (mag > this.peakG) this.peakG = mag;
    if (this.ffDurMs > this.ffMaxMs) this.ffMaxMs = this.ffDurMs;
    const still = Math.abs(mag - 1) < FALL.STILL_ACCEL_TOL_G && gyroMag < FALL.STILL_GYRO_TOL;
    if (!still) {
      this.stillRun = false;
    } else {
      if (!this.stillRun) {
        this.stillRun = true;
        this.stillSinceMs = nowMs;
        this.sum = [0, 0, 0];
        this.sN = 0;
      }
      this.sum[0] += x;
      this.sum[1] += y;
      this.sum[2] += z;
      this.sN++;
    }
    if (this.stillRun && this.preValid && this.sN > 0) {
      this.lastAngle = angleBetweenDeg(this.pre[0], this.pre[1], this.pre[2], this.sum[0] / this.sN, this.sum[1] / this.sN, this.sum[2] / this.sN);
    }
    if (this.stillRun && nowMs - this.stillSinceMs >= FALL.STILL_MS) {
      const evidence: Evidence[] = [];
      if (this.preValid && this.lastAngle !== null && this.lastAngle >= FALL.ORIENT_DEG) evidence.push("orientation");
      if (this.peakG >= FALL.STRONG_G) evidence.push("impact");
      if (this.ffMaxMs >= FALL.LONG_FF_MS) evidence.push("freefall");
      if (evidence.length > 0) {
        this.latched = true;
        this.confirmMs = nowMs;
        this.moveRun = false;
        this.triggered = false;
        this.evidence = evidence;
        events.push("confirm");
        return events;
      }
      // Keep watching: the wearer may still settle into a new pose.
      this.stillNoEvidence = true;
    }
    if (nowMs - this.trigMs > FALL.CONFIRM_TIMEOUT_MS) {
      this.triggered = false;
      events.push(this.stillNoEvidence ? "reject" : "cancel");
    }
    return events;
  }

  snapshot(): FallSnapshot {
    const now = this.nowMs;
    return {
      triggered: this.triggered,
      triggerAtMs: this.triggered || this.latched ? this.trigMs : null,
      triggerKind: this.triggered || this.latched ? (this.impactTrig ? "impact" : "freefall") : null,
      triggerG: this.trigG,
      peakG: this.peakG,
      freefallMs: this.ffMaxMs,
      stillMs: this.triggered && this.stillRun ? now - this.stillSinceMs : 0,
      angleDeg: this.preValid ? this.lastAngle : null,
      stillNoEvidence: this.stillNoEvidence,
      latched: this.latched,
      confirmAtMs: this.latched ? this.confirmMs : null,
      evidence: this.latched ? [...this.evidence] : [],
      clearMoveMs: this.latched && this.moveRun ? this.lastMoveMs - this.moveSinceMs : 0,
    };
  }
}
