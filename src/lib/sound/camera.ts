import type { ChapterId } from "@/content/types";
import { BEATS, RAIL, STOPS, VIAS, lastStopIndex, stopIndex, type Vec3 } from "@/features/scene/rail/shots";

/**
 * How fast the 3D camera is moving, for the air sound. The camera holds on a
 * shot through the middle of each chapter and moves across the boundaries,
 * so scroll speed alone would whoosh while the picture stands still. This
 * follows the camera instead:
 *
 * 1. railS(): where the rig wants to be, in stop units. The same function as
 *    railParam() in features/scene/rail/path.ts (which pulls in three.js, so
 *    it is mirrored here; camera.test.ts checks the two agree).
 * 2. arcAt(): metres along the rail at that point, from the shot positions
 *    and the waypoints between chapters.
 * 3. CameraFollower: the rig's damping (maath damp, smooth time 0.42 s) on
 *    that distance, whose rate of change is the camera's speed in m/s.
 */

/** features/scene/rail/path.ts TRANSITION */
export const TRANSITION = 0.3;
/** features/scene/CameraRig.tsx SMOOTH */
export const SMOOTH_TIME = 0.42;

function smootherstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function span(x: number, a: number, b: number): number {
  return Math.min(1, Math.max(0, (x - a) / (b - a)));
}

export function chapterIndex(id: ChapterId): number {
  const i = RAIL.indexOf(id);
  return i < 0 ? 0 : i;
}

/** Mirror of railParam(): position along the rail in stop units. */
export function railS(index: number, progress: number, blend = TRANSITION): number {
  const count = RAIL.length;
  const k = Math.min(count - 1, Math.max(0, Math.round(index)));
  const id = RAIL[k];
  const p = Math.min(1, Math.max(0, progress));
  const half = blend / 2;
  const first = stopIndex(id);
  if (p < half && k > 0) return first - 1 + smootherstep(0.5 + 0.5 * (p / half));
  if (p > 1 - half && k < count - 1) return lastStopIndex(id) + smootherstep(0.5 * ((p - (1 - half)) / half));
  let s = first;
  for (const beat of BEATS[id] ?? []) s += smootherstep(span(p, beat.window[0], beat.window[1]));
  return s;
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Metres along the rail at each stop, through the waypoints between chapters. */
export const STOP_ARC: readonly number[] = (() => {
  const out = [0];
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1];
    const b = STOPS[i];
    const vias = a.chapter === b.chapter ? [] : (VIAS[`${a.chapter}>${b.chapter}`] ?? []);
    let len = 0;
    let at = a.shot.position;
    for (const via of vias) {
      len += dist(at, via.position);
      at = via.position;
    }
    len += dist(at, b.shot.position);
    out.push(out[i - 1] + len);
  }
  return out;
})();

/** Metres along the rail at stop position `s`. */
export function arcAt(s: number): number {
  const n = STOP_ARC.length;
  const c = Math.min(n - 1, Math.max(0, s));
  const k = Math.min(n - 2, Math.floor(c));
  if (k < 0) return 0;
  return STOP_ARC[k] + (STOP_ARC[k + 1] - STOP_ARC[k]) * (c - k);
}

/** Unity-style SmoothDamp, the same integrator maath's damp() uses. */
export function smoothDamp(current: number, target: number, velocity: number, smoothTime: number, dt: number): [number, number] {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity + omega * change) * dt;
  return [target + (change + temp) * exp, (velocity - omega * temp) * exp];
}

export class CameraFollower {
  private x = Number.NaN;
  private v = 0;

  /** Advance towards the rail target (metres) and return the camera speed, m/s. */
  step(targetM: number, dtS: number): number {
    if (!Number.isFinite(this.x) || dtS <= 0) {
      this.x = targetM;
      this.v = 0;
      return 0;
    }
    const dt = Math.min(dtS, 0.1);
    [this.x, this.v] = smoothDamp(this.x, targetM, this.v, SMOOTH_TIME, dt);
    return Math.abs(this.v);
  }

  /** Jump without motion (a cut, a page change). */
  reset(): void {
    this.x = Number.NaN;
    this.v = 0;
  }
}

/**
 * Camera speed (m/s) to air amount (0..1), on a log scale. Moves between
 * chapters cover 2 to 10 m of rail: scrolling at 40 vh/s peaks at 4 to 9 m/s,
 * a fast fling at 10 to 20 m/s (camera.test.ts simulates both). Below
 * AIR_FROM_MS (the settle at the end of a move) there is no air at all.
 */
export const AIR_FROM_MS = 0.4;
export const AIR_FULL_MS = 16;

export function airAmount(speed: number): number {
  if (!(speed > AIR_FROM_MS)) return 0;
  return Math.min(1, Math.log(speed / AIR_FROM_MS) / Math.log(AIR_FULL_MS / AIR_FROM_MS));
}
