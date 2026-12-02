import { createRng, type Rng } from "../rng";
import { GRAVITY } from "./detector";
import type { ImuSample } from "./scenarios";

/**
 * A rigid arm strap in a 2D box, for the desktop version of the fall tool.
 * Units are metres, seconds and radians; y points up, the origin is the
 * bottom-left corner of the bench. Contacts are stiff spring-dampers, so an
 * impact has a real pulse shape instead of a single-step velocity change.
 *
 * The simulated MPU6050 reads specific force (every force except gravity,
 * divided by mass) in the strap's own frame. Each 10 ms sample is the mean of
 * the physics substeps inside it; a 10 ms boxcar has its -3 dB point near
 * 44 Hz, like the 44 Hz filter the firmware sets. Readings clip at 16 g.
 */

export const STRAP = {
  LENGTH: 0.2,
  THICKNESS: 0.036,
  MASS: 0.08,
  CONTACT_K: 6000,
  CONTACT_C: 15,
  FRICTION: 0.6,
  SLIP_V: 0.02,
  HAND_K: 120,
  HAND_C: 5.5,
  // About 3.2 g on 80 g: a hand can trigger the detector but not pass the 3.5 g rule alone.
  HAND_MAX_N: 2.5,
  HOLD_K: 0.06,
  HOLD_C: 0.004,
  PIVOT_DAMP: 0.0015,
  AIR_DAMP: 0.05,
  DT: 0.0005,
  IMU_HZ: 100,
  RANGE_G: 16,
} as const;

const INERTIA = (STRAP.MASS * (STRAP.LENGTH ** 2 + STRAP.THICKNESS ** 2)) / 12;
const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [-STRAP.LENGTH / 2, -STRAP.THICKNESS / 2],
  [STRAP.LENGTH / 2, -STRAP.THICKNESS / 2],
  [STRAP.LENGTH / 2, STRAP.THICKNESS / 2],
  [-STRAP.LENGTH / 2, STRAP.THICKNESS / 2],
];

export interface Grab {
  /** Grab point in strap coordinates. */
  local: [number, number];
  /** Where the hand is now and where it was at the previous frame. */
  target: [number, number];
  prev: [number, number];
  /** Hold the strap at this angle (scripted drops); free to swing when undefined. */
  holdAngle?: number;
}

export class StrapSim {
  widthM: number;
  heightM: number;
  x: number;
  y: number;
  angle = 0;
  vx = 0;
  vy = 0;
  omega = 0;
  grab: Grab | null = null;
  timeMs = 0;
  private rng: Rng;
  private acc = { bx: 0, by: 0, w: 0, n: 0 };
  private nextSampleMs = 0;

  constructor(widthM: number, heightM: number, seed = 3) {
    this.widthM = widthM;
    this.heightM = heightM;
    this.x = widthM / 2;
    this.y = STRAP.THICKNESS / 2 - (STRAP.MASS * GRAVITY) / (2 * STRAP.CONTACT_K);
    this.rng = createRng(seed);
  }

  resize(widthM: number, heightM: number): void {
    this.widthM = widthM;
    this.heightM = heightM;
    const margin = STRAP.LENGTH / 2;
    this.x = Math.min(Math.max(this.x, margin), Math.max(margin, widthM - margin));
    // Only pull it down if the bench got shorter; resting contact sits slightly below T/2.
    this.y = Math.min(this.y, Math.max(STRAP.THICKNESS, heightM - margin));
  }

  /** Put the strap back on the bench, flat and at rest (two corners carrying its weight). */
  place(x = this.widthM / 2): void {
    this.x = x;
    this.y = STRAP.THICKNESS / 2 - (STRAP.MASS * GRAVITY) / (2 * STRAP.CONTACT_K);
    this.angle = 0;
    this.vx = this.vy = this.omega = 0;
    this.grab = null;
  }

  /** World point to strap coordinates. */
  toLocal(px: number, py: number): [number, number] {
    const c = Math.cos(-this.angle);
    const s = Math.sin(-this.angle);
    const dx = px - this.x;
    const dy = py - this.y;
    return [c * dx - s * dy, s * dx + c * dy];
  }

  /** Is the world point on the strap (with a margin for fingers)? */
  hit(px: number, py: number, margin = 0.012): boolean {
    const [lx, ly] = this.toLocal(px, py);
    return Math.abs(lx) <= STRAP.LENGTH / 2 + margin && Math.abs(ly) <= STRAP.THICKNESS / 2 + margin;
  }

  startGrab(px: number, py: number, holdAngle?: number): void {
    const local = this.toLocal(px, py);
    this.grab = { local, target: [px, py], prev: [px, py], holdAngle };
  }

  moveGrab(px: number, py: number): void {
    if (!this.grab) return;
    const m = 0.005;
    this.grab.target = [Math.min(Math.max(px, m), this.widthM - m), Math.min(Math.max(py, m), this.heightM - m)];
  }

  release(): void {
    this.grab = null;
  }

  /** Advance by dtS seconds; calls onSample for every 10 ms IMU sample. */
  step(dtS: number, onSample: (s: ImuSample) => void): void {
    const steps = Math.max(1, Math.round(Math.min(dtS, 0.05) / STRAP.DT));
    const grab = this.grab;
    const from = grab ? grab.prev : null;
    const to = grab ? grab.target : null;
    const handV: [number, number] = grab && from && to ? [(to[0] - from[0]) / (steps * STRAP.DT), (to[1] - from[1]) / (steps * STRAP.DT)] : [0, 0];

    for (let i = 1; i <= steps; i++) {
      let fx = 0;
      let fy = 0;
      let torque = 0;

      // Hand: a spring-damper pulling the grab point toward the pointer.
      if (grab && from && to) {
        const u = i / steps;
        const tx = from[0] + (to[0] - from[0]) * u;
        const ty = from[1] + (to[1] - from[1]) * u;
        const c = Math.cos(this.angle);
        const s = Math.sin(this.angle);
        const rx = c * grab.local[0] - s * grab.local[1];
        const ry = s * grab.local[0] + c * grab.local[1];
        const pvx = this.vx - this.omega * ry;
        const pvy = this.vy + this.omega * rx;
        let hx = STRAP.HAND_K * (tx - (this.x + rx)) - STRAP.HAND_C * (pvx - handV[0]);
        let hy = STRAP.HAND_K * (ty - (this.y + ry)) - STRAP.HAND_C * (pvy - handV[1]);
        const hm = Math.hypot(hx, hy);
        if (hm > STRAP.HAND_MAX_N) {
          hx *= STRAP.HAND_MAX_N / hm;
          hy *= STRAP.HAND_MAX_N / hm;
        }
        fx += hx;
        fy += hy;
        torque += rx * hy - ry * hx;
        if (grab.holdAngle !== undefined) {
          let d = grab.holdAngle - this.angle;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          torque += STRAP.HOLD_K * d - STRAP.HOLD_C * this.omega;
        } else {
          torque -= STRAP.PIVOT_DAMP * this.omega;
        }
      }

      // Walls: floor, ceiling, left, right.
      const c = Math.cos(this.angle);
      const s = Math.sin(this.angle);
      for (const [lx, ly] of CORNERS) {
        const rx = c * lx - s * ly;
        const ry = s * lx + c * ly;
        const px = this.x + rx;
        const py = this.y + ry;
        const cvx = this.vx - this.omega * ry;
        const cvy = this.vy + this.omega * rx;
        const walls: [number, number, number][] = [
          [0, 1, -py], // floor: normal up, depth below y = 0
          [0, -1, py - this.heightM],
          [1, 0, -px],
          [-1, 0, px - this.widthM],
        ];
        for (const [nx, ny, depth] of walls) {
          if (depth <= 0) continue;
          const vn = cvx * nx + cvy * ny;
          const fn = Math.max(0, STRAP.CONTACT_K * depth - STRAP.CONTACT_C * vn);
          const tx = -ny;
          const ty = nx;
          const vt = cvx * tx + cvy * ty;
          const ft = -STRAP.FRICTION * fn * Math.max(-1, Math.min(1, vt / STRAP.SLIP_V));
          const cfx = fn * nx + ft * tx;
          const cfy = fn * ny + ft * ty;
          fx += cfx;
          fy += cfy;
          torque += rx * cfy - ry * cfx;
        }
      }

      // Air drag (small).
      fx -= STRAP.AIR_DAMP * STRAP.MASS * this.vx;
      fy -= STRAP.AIR_DAMP * STRAP.MASS * this.vy;

      // The accelerometer reads everything but gravity, in the strap frame.
      const sfx = fx / STRAP.MASS;
      const sfy = fy / STRAP.MASS;
      this.acc.bx += c * sfx + s * sfy;
      this.acc.by += -s * sfx + c * sfy;
      this.acc.w += this.omega;
      this.acc.n++;

      // Semi-implicit Euler.
      this.vx += (fx / STRAP.MASS) * STRAP.DT;
      this.vy += (fy / STRAP.MASS - GRAVITY) * STRAP.DT;
      this.omega += (torque / INERTIA) * STRAP.DT;
      this.x += this.vx * STRAP.DT;
      this.y += this.vy * STRAP.DT;
      this.angle += this.omega * STRAP.DT;
      this.timeMs += STRAP.DT * 1000;

      if (this.timeMs >= this.nextSampleMs) {
        this.nextSampleMs += 1000 / STRAP.IMU_HZ;
        if (this.nextSampleMs < this.timeMs) this.nextSampleMs = this.timeMs + 1000 / STRAP.IMU_HZ;
        onSample(this.readImu());
      }
    }
    if (grab) grab.prev = grab.target;

    // Keep the angle bounded and recover if a huge pointer jump threw it out.
    this.angle = Math.atan2(Math.sin(this.angle), Math.cos(this.angle));
    if (!Number.isFinite(this.x + this.y + this.vx + this.vy + this.omega) || this.y < -0.2 || this.y > this.heightM + 0.2) {
      this.place();
    }
  }

  private readImu(): ImuSample {
    const n = Math.max(1, this.acc.n);
    const lim = STRAP.RANGE_G * GRAVITY;
    const clip = (v: number) => Math.max(-lim, Math.min(lim, v));
    const noise = () => 0.003 * GRAVITY * this.rng.gauss();
    const sample: ImuSample = {
      t: this.timeMs,
      ax: clip(this.acc.bx / n + noise()),
      ay: clip(this.acc.by / n + noise()),
      az: noise(),
      gx: 0.003 * this.rng.gauss(),
      gy: 0.003 * this.rng.gauss(),
      gz: this.acc.w / n + 0.003 * this.rng.gauss(),
    };
    this.acc = { bx: 0, by: 0, w: 0, n: 0 };
    return sample;
  }
}
