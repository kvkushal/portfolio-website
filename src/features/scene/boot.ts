/**
 * Boot light sequence. Before boot finishes the garage is dark except for
 * standby LEDs. When it finishes, each LED batten strikes with its own short
 * flicker and the whole set is steady after about 1.2 s; the task lamp comes
 * on near the end and the monitors wake last. Pure functions of time so the
 * sequence is deterministic and testable.
 */

export const BOOT_DURATION = 1.2;
/** Monitors finish waking at this time (s after boot). */
export const WAKE_END = 1.6;

/** Battens in order A1..A3, B1..B3, then the pit wall light bar. */
export const TUBE_COUNT = 7;

type Interval = readonly [number, number];

function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Lit intervals for tube i: two or three short strikes, then steady. */
function pattern(i: number): { strikes: Interval[]; steady: number } {
  const order = [3, 0, 5, 1, 4, 2, 6][i] ?? i;
  const start = 0.04 + order * 0.085 + rand(i + 1) * 0.04;
  const strikes: Interval[] = [];
  let t = start;
  const count = 2 + Math.floor(rand(i + 11) * 2);
  for (let k = 0; k < count; k++) {
    const on = 0.025 + rand(i * 7 + k) * 0.035;
    const off = 0.04 + rand(i * 13 + k) * 0.07;
    strikes.push([t, t + on]);
    t += on + off;
  }
  return { strikes, steady: Math.min(t, BOOT_DURATION - 0.06) };
}

const PATTERNS = Array.from({ length: TUBE_COUNT }, (_, i) => pattern(i));

/** 0..1 output of tube i at t seconds after boot finished. */
export function tubeLevel(i: number, t: number, reducedMotion = false): number {
  if (t <= 0) return 0;
  if (reducedMotion) return Math.min(1, t / 0.4);
  const p = PATTERNS[i % TUBE_COUNT];
  if (t >= p.steady) return Math.min(1, (t - p.steady) / 0.06 + 0.35);
  for (const [a, b] of p.strikes) {
    if (t >= a && t < b) return 0.55 + 0.35 * rand(i * 31 + Math.floor(t * 120));
  }
  return 0;
}

/** Overall level of the baked lighting: the battens carry it, the bar adds a little. */
export function lightLevel(t: number, reducedMotion = false): number {
  let sum = 0;
  let weight = 0;
  for (let i = 0; i < TUBE_COUNT; i++) {
    const w = i === TUBE_COUNT - 1 ? 0.3 : 1;
    sum += tubeLevel(i, t, reducedMotion) * w;
    weight += w;
  }
  return sum / weight;
}

/** Task lamp: one short strike, then on. */
export function lampLevel(t: number, reducedMotion = false): number {
  if (reducedMotion) return Math.min(1, Math.max(0, t / 0.4));
  if (t < 0.72) return 0;
  if (t < 0.76) return 0.7;
  if (t < 0.84) return 0;
  return Math.min(1, (t - 0.84) / 0.08);
}

/** Monitors wake once the room is lit. */
export function wakeLevel(t: number, reducedMotion = false): number {
  const start = reducedMotion ? 0.2 : 1.0;
  const end = reducedMotion ? 0.6 : WAKE_END;
  return Math.min(1, Math.max(0, (t - start) / (end - start)));
}
