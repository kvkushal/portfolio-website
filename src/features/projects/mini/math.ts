/** Small pure helpers shared by the mini visuals and screens. */

/** Clamp to 0..1. */
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 0 before a, 1 after b, linear between. */
export const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

/** Expo-out, the site's entrance ease. */
export const easeOut = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));

/** Smooth in-out (cubic). */
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/** Small deterministic PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
