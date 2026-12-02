import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { ROOM_MAX, ROOM_MIN } from "../config";
import { WINDOWS as HALO_TIMELINE } from "@/features/halo/timeline";
import { HALO_COMMAND_HOLD, Rail, TRANSITION, chapterIndex, railParam } from "./path";
import { BEATS, RAIL, STOPS, lastStopIndex, stopIndex } from "./shots";

const n = RAIL.length;
const half = TRANSITION / 2;

describe("railParam", () => {
  it("holds on the chapter's main shot through the middle of its section", () => {
    for (let k = 0; k < n; k++) {
      const id = RAIL[k];
      const firstBeat = BEATS[id]?.[0]?.window[0] ?? 1 - half;
      const mid = Math.min(0.5, (half + firstBeat) / 2);
      expect(railParam(k, mid)).toBe(stopIndex(id));
      expect(railParam(k, half + 0.01)).toBe(stopIndex(id));
      expect(railParam(k, Math.min(firstBeat, 1 - half) - 0.01)).toBe(stopIndex(id));
    }
  });

  it("holds on each beat once its window has passed", () => {
    for (let k = 0; k < n; k++) {
      const id = RAIL[k];
      (BEATS[id] ?? []).forEach((beat, j) => {
        const next = BEATS[id]?.[j + 1]?.window[0] ?? 1 - half;
        expect(railParam(k, (beat.window[1] + next) / 2)).toBeCloseTo(stopIndex(id) + j + 1, 9);
      });
    }
  });

  it("is continuous across chapter boundaries", () => {
    for (let k = 0; k < n - 1; k++) {
      expect(railParam(k, 1)).toBeCloseTo(railParam(k + 1, 0), 9);
      expect(railParam(k, 1)).toBeCloseTo(lastStopIndex(RAIL[k]) + 0.5, 9);
    }
  });

  it("never moves backwards while scrolling forwards", () => {
    let prev = -Infinity;
    for (let k = 0; k < n; k++) {
      for (let p = 0; p <= 1.0001; p += 0.005) {
        const s = railParam(k, p);
        expect(s).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = s;
      }
    }
  });

  it("clamps at both ends of the rail", () => {
    expect(railParam(0, 0)).toBe(0);
    expect(railParam(n - 1, 1)).toBe(STOPS.length - 1);
  });
});

/** Volumes the camera must never enter (metres, web axes). */
const OBSTACLES: { name: string; min: [number, number, number]; max: [number, number, number] }[] = [
  { name: "gantry top beam", min: [-2.75, 2.25, 2.38], max: [2.75, 2.42, 2.56] },
  { name: "pit wall monitors", min: [-2.1, 0.95, 2.45], max: [2.1, 1.6, 2.95] },
  { name: "pit wall desk", min: [-2.65, 0.0, 2.4], max: [2.65, 0.95, 3.25] },
  { name: "gantry posts", min: [-2.72, 0.0, 2.41], max: [-2.6, 2.4, 2.53] },
  { name: "gantry posts (right)", min: [2.6, 0.0, 2.41], max: [2.72, 2.4, 2.53] },
  { name: "workbench", min: [-1.3, 0.0, -5.0], max: [1.3, 1.0, -4.15] },
  { name: "wheel stack", min: [5.7, 0.0, 2.85], max: [6.6, 1.2, 3.75] },
  { name: "TV wall", min: [-7.0, 1.2, -1.3], max: [-6.8, 3.1, 1.9] },
  { name: "LED battens", min: [-5.0, 3.6, -3.6], max: [5.0, 4.5, 0.45] },
];

describe("Rail", () => {
  const rail = new Rail();

  it("passes exactly through every shot and beat", () => {
    STOPS.forEach((stop, k) => {
      const s = rail.sample(k);
      expect(s.position.distanceTo(new Vector3(...stop.shot.position))).toBeLessThan(1e-6);
      expect(s.target.distanceTo(new Vector3(...stop.shot.target))).toBeLessThan(1e-6);
      expect(s.fov).toBeCloseTo(stop.shot.fov, 6);
    });
  });

  it("moves smoothly and stays clear of the room's fixtures", () => {
    const steps = 6000;
    const end = STOPS.length - 1;
    let prev: Vector3 | null = null;
    for (let i = 0; i <= steps; i++) {
      const s = rail.sample((end * i) / steps);
      const p = s.position;
      for (let a = 0; a < 3; a++) {
        expect(p.getComponent(a)).toBeGreaterThan(ROOM_MIN[a] + 0.1);
        expect(p.getComponent(a)).toBeLessThan(ROOM_MAX[a] - 0.1);
      }
      for (const o of OBSTACLES) {
        const inside = [0, 1, 2].every((a) => p.getComponent(a) > o.min[a] && p.getComponent(a) < o.max[a]);
        if (inside) throw new Error(`rail enters ${o.name} at s=${((end * i) / steps).toFixed(3)}`);
      }
      if (prev) expect(p.distanceTo(prev)).toBeLessThan(0.08);
      prev = p.clone();
    }
  });

  it("holds on the HALO command center through HALO_COMMAND_HOLD, framed in the top band", () => {
    const halo = chapterIndex("halo");
    const [h0, h1] = HALO_COMMAND_HOLD;
    // The packet's hand-off has landed when the hold starts, and the hold is long enough to use the screen.
    expect(h0).toBeGreaterThanOrEqual(HALO_TIMELINE.handoff[1]);
    expect(h1 - h0).toBeGreaterThanOrEqual(0.15);
    // SCREEN_HALO centre and normal in garage.glb (left of the timing screen, facing the operators).
    const screen = new Vector3(-0.91, 1.29, 2.706);
    const normal = new Vector3(Math.sin((11 * Math.PI) / 180), 0, Math.cos((11 * Math.PI) / 180));
    for (const p of [h0 + 0.001, (h0 + h1) / 2, h1 - 0.001]) {
      const s = railParam(halo, p);
      expect(s).toBe(lastStopIndex("halo"));
      const shot = rail.sample(s);
      expect(shot.position.clone().sub(screen).dot(normal)).toBeGreaterThan(0.5);
      const cam = new PerspectiveCamera(shot.fov, 1440 / 900, 0.05, 40);
      cam.position.copy(shot.position);
      cam.lookAt(shot.target);
      cam.updateMatrixWorld();
      const ndc = screen.clone().project(cam);
      const px = { x: (ndc.x * 0.5 + 0.5) * 1440, y: (1 - (ndc.y * 0.5 + 0.5)) * 900 };
      // Clear of the HALO overlay: copy (x 240..706 from y ~407) and the small visual card (x >= 958 from y 284).
      expect(px.x).toBeGreaterThan(400);
      expect(px.x).toBeLessThan(860);
      expect(px.y).toBeLessThan(260);
      expect(ndc.z).toBeLessThan(1);
    }
  });
});
