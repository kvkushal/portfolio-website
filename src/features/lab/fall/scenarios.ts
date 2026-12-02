import { createRng } from "../rng";
import { GRAVITY } from "./detector";

/**
 * The synthetic fall tests from the HALO report (test T-4b): 2 s of standing
 * still, a 50 ms impact, then the new posture, at 100 samples per second.
 * Body axes as in the lab's strap drawing: x along the strap, y out of the
 * housing face, z through the strap. Standing still reads +1 g on y.
 */

export interface ImuSample {
  /** ms from the start of the scenario */
  t: number;
  /** m/s^2 */
  ax: number;
  ay: number;
  az: number;
  /** rad/s */
  gx: number;
  gy: number;
  gz: number;
}

export const SCENARIO_IDS = ["turn", "knock3", "knock4"] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export interface Scenario {
  id: ScenarioId;
  /** What the detector should do with it. */
  expect: "confirm" | "reject";
  impactG: number;
  /**
   * Strap angle for the drawing at time t (ms), degrees counter-clockwise with
   * y up. At +90 degrees gravity reads on +x, as in the turned posture.
   */
  poseDegAt(t: number): number;
  samples: ImuSample[];
  durationMs: number;
}

export const SCENARIO_RATE_HZ = 100;
const STILL_BEFORE_MS = 2000;
const IMPACT_MS = 50;
/** Long enough after the impact for the 5 s confirmation window to run out. */
const AFTER_MS = 5600;

export function buildScenario(id: ScenarioId, rateHz = SCENARIO_RATE_HZ, seed = 1): Scenario {
  const rng = createRng(seed);
  const dt = 1000 / rateHz;
  const impactG = id === "knock4" ? 4 : 3;
  const turned = id === "turn";
  const durationMs = STILL_BEFORE_MS + IMPACT_MS + AFTER_MS;
  const samples: ImuSample[] = [];
  const noise = () => 0.008 * GRAVITY * rng.gauss();
  for (let t = 0; t < durationMs; t += dt) {
    let g: [number, number, number];
    if (t < STILL_BEFORE_MS) g = [0, 1, 0];
    else if (t < STILL_BEFORE_MS + IMPACT_MS) g = [0, impactG, 0];
    else g = turned ? [1, 0, 0] : [0, 1, 0];
    samples.push({
      t,
      ax: g[0] * GRAVITY + noise(),
      ay: g[1] * GRAVITY + noise(),
      az: g[2] * GRAVITY + noise(),
      gx: 0.004 * rng.gauss(),
      gy: 0.004 * rng.gauss(),
      gz: 0.004 * rng.gauss(),
    });
  }
  const poseDegAt = (t: number) => {
    if (!turned || t < STILL_BEFORE_MS) return 0;
    const u = Math.min(1, (t - STILL_BEFORE_MS) / 180);
    return 90 * (1 - (1 - u) ** 3);
  };
  return { id, expect: id === "knock3" ? "reject" : "confirm", impactG, poseDegAt, samples, durationMs };
}
