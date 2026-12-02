import { CatmullRomCurve3, Vector3 } from "three";
import type { ChapterId } from "@/content/types";
import { BEATS, RAIL, STOPS, VIAS, lastStopIndex, stopIndex, type Stop, type Vec3 } from "./shots";

/** Fraction of each chapter's scroll spent moving to or from a neighbour (half at each end). */
export const TRANSITION = 0.3;

function smootherstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function span(x: number, a: number, b: number): number {
  return Math.min(1, Math.max(0, (x - a) / (b - a)));
}

/**
 * Position along the rail, in stop units: s = k means "exactly at STOPS[k]".
 * A chapter holds on its main shot through the middle of its section, eases
 * through its beats (if it has any) inside their windows, and moves to the
 * next chapter during the last TRANSITION/2 of its section and the first
 * TRANSITION/2 of the next one, as one eased move centred on the boundary.
 */
export function railParam(index: number, progress: number, blend = TRANSITION): number {
  const count = RAIL.length;
  const k = Math.min(count - 1, Math.max(0, Math.round(index)));
  const id = RAIL[k];
  const p = Math.min(1, Math.max(0, progress));
  const half = blend / 2;
  const first = stopIndex(id);
  if (p < half && k > 0) {
    // Second half of the move from the previous chapter's last stop (first - 1).
    return first - 1 + smootherstep(0.5 + 0.5 * (p / half));
  }
  if (p > 1 - half && k < count - 1) {
    // First half of the move to the next chapter.
    return lastStopIndex(id) + smootherstep(0.5 * ((p - (1 - half)) / half));
  }
  let s = first;
  for (const beat of BEATS[id] ?? []) s += smootherstep(span(p, beat.window[0], beat.window[1]));
  return s;
}

export interface RailSample {
  position: Vector3;
  target: Vector3;
  fov: number;
  focus: number;
  /** Exposure offset in EV. */
  exposure: number;
}

/** Precomputed spline through every stop and waypoint. */
export class Rail {
  readonly positions: CatmullRomCurve3;
  readonly targets: CatmullRomCurve3;
  /** Control-point index of each stop. */
  readonly shotIndex: number[];
  readonly stops: readonly Stop[];

  constructor(stops: readonly Stop[] = STOPS) {
    const pos: Vector3[] = [];
    const tgt: Vector3[] = [];
    this.shotIndex = [];
    this.stops = stops;
    const v = (a: Vec3) => new Vector3(a[0], a[1], a[2]);
    stops.forEach((stop, i) => {
      const shot = stop.shot;
      const prev = stops[i - 1];
      // A beat that crosses the room brings its own waypoints.
      if (prev && stop.vias?.length) {
        stop.vias.forEach((via, j) => {
          const f = (j + 1) / (stop.vias!.length + 1);
          pos.push(v(via.position));
          tgt.push(via.target ? v(via.target) : v(prev.shot.target).lerp(v(shot.target), f));
        });
      }
      this.shotIndex.push(pos.length);
      pos.push(v(shot.position));
      tgt.push(v(shot.target));
      const next = stops[i + 1];
      if (!next || next.chapter === stop.chapter) return;
      const vias = VIAS[`${stop.chapter}>${next.chapter}`] ?? [];
      vias.forEach((via, j) => {
        const f = (j + 1) / (vias.length + 1);
        pos.push(v(via.position));
        tgt.push(via.target ? v(via.target) : v(shot.target).lerp(v(next.shot.target), f));
      });
    });
    this.positions = new CatmullRomCurve3(pos, false, "centripetal");
    this.targets = new CatmullRomCurve3(tgt, false, "centripetal");
  }

  /** Sample the rail at s (see railParam). Writes into `out` when given. */
  sample(s: number, out?: RailSample): RailSample {
    const n = this.stops.length;
    const clamped = Math.min(n - 1, Math.max(0, s));
    const k = Math.min(n - 2, Math.floor(clamped));
    const f = clamped - k;
    const last = this.positions.points.length - 1;
    const ctrl = this.shotIndex[k] + (this.shotIndex[k + 1] - this.shotIndex[k]) * f;
    const t = last > 0 ? ctrl / last : 0;
    const res = out ?? { position: new Vector3(), target: new Vector3(), fov: 0, focus: 0, exposure: 0 };
    this.positions.getPoint(t, res.position);
    this.targets.getPoint(t, res.target);
    const a = this.stops[k].shot;
    const b = this.stops[k + 1]?.shot ?? a;
    const e = smootherstep(f);
    res.fov = a.fov + (b.fov - a.fov) * e;
    res.focus = a.focus + (b.focus - a.focus) * e;
    res.exposure = a.exposure + (b.exposure - a.exposure) * e;
    return res;
  }
}

/**
 * Chapter progress over which the camera holds on SCREEN_HALO, the HALO
 * command center: from the end of the last HALO beat (the packet's hand-off
 * has landed, see src/features/halo/timeline.ts) to the start of the move to
 * G2P. ActionRouter can scroll here to show the command center.
 */
export const HALO_COMMAND_HOLD: readonly [number, number] = (() => {
  const beats = BEATS.halo ?? [];
  const last = beats[beats.length - 1];
  return [last ? last.window[1] : 0.5, 1 - TRANSITION / 2] as const;
})();

/** Index of a chapter in rail order. */
export function chapterIndex(id: ChapterId, order: readonly ChapterId[] = RAIL): number {
  const i = order.indexOf(id);
  return i < 0 ? 0 : i;
}

export { stopIndex, lastStopIndex };
