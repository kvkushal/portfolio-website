/**
 * Idle behaviour: small things Chip does when nobody is interacting.
 * They are drawn from a shuffle bag so every variation plays once per round
 * and the same one never plays twice in a row, including across rounds.
 */

export const IDLE_KINDS = [
  "lookAround",
  "doubleBlink",
  "antennaTwitch",
  "glancePage",
  "bob",
  "shimmer",
  "lean",
  "content",
] as const;

export type IdleKind = (typeof IDLE_KINDS)[number];

export const IDLE_DURATION_MS: Readonly<Record<IdleKind, number>> = {
  lookAround: 2300,
  doubleBlink: 520,
  antennaTwitch: 1100,
  glancePage: 1900,
  bob: 900,
  shimmer: 1000,
  lean: 1700,
  content: 1600,
};

/** Idles that move the body. They pause while the radio is open. */
export const BODY_IDLES: ReadonlySet<IdleKind> = new Set<IdleKind>(["bob", "lean"]);

export const IDLE_LABELS: Readonly<Record<IdleKind, string>> = {
  lookAround: "Look around",
  doubleBlink: "Blink twice",
  antennaTwitch: "Antenna twitch",
  glancePage: "Glance at the page",
  bob: "Bob",
  shimmer: "LED shimmer",
  lean: "Lean in",
  content: "Content",
};

export interface ShuffleBag<T> {
  /** Next item, skipping any the filter rejects (they stay in the bag). */
  next(allow?: (item: T) => boolean): T | undefined;
  readonly last: T | undefined;
}

export function createShuffleBag<T>(items: readonly T[], random: () => number = Math.random): ShuffleBag<T> {
  let bag: T[] = [];
  let last: T | undefined;

  const refill = () => {
    bag = [...items];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
  };

  return {
    next(allow) {
      if (!items.length) return undefined;
      for (let pass = 0; pass < 2; pass++) {
        if (!bag.length) refill();
        for (let i = bag.length - 1; i >= 0; i--) {
          const item = bag[i];
          // Never the same one twice in a row, even across a refill.
          if (item === last && items.length > 1) continue;
          if (allow && !allow(item)) continue;
          bag.splice(i, 1);
          last = item;
          return item;
        }
        // Nothing usable left in this round: start a fresh one.
        bag = [];
      }
      return undefined;
    },
    get last() {
      return last;
    },
  };
}

/** Random wait before the next idle, in ms. */
export function nextIdleDelay(random: () => number = Math.random): number {
  return 4200 + random() * 5200;
}

/** Random wait before the next blink, in ms. People blink every 2 to 6 s. */
export function nextBlinkDelay(random: () => number = Math.random): number {
  return 2600 + random() * 3800;
}

const smooth = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export const BLINK_MS = 160;

/** Blink: eye-open multiplier over one blink (1 open, 0 shut). */
export function blinkCurve(ms: number): number {
  if (ms < 0 || ms >= BLINK_MS) return 1;
  if (ms < 55) return 1 - smooth(ms / 55);
  if (ms < 80) return 0;
  return smooth((ms - 80) / 80);
}

/** Bob: vertical offset in body units (negative is up). */
export function bobCurve(ms: number): number {
  const T = IDLE_DURATION_MS.bob;
  if (ms <= 0 || ms >= T) return 0;
  const t = ms / T;
  // A slight dip first, then a lift of about one unit, then settle.
  const dip = t < 0.18 ? 0.25 * Math.sin((Math.PI * t) / 0.18) : 0;
  return dip - 1.1 * Math.sin(Math.PI * t) ** 2;
}

/** Lean: 0..1 amount over the idle (ease in, hold, ease out). */
export function leanCurve(ms: number): number {
  const T = IDLE_DURATION_MS.lean;
  if (ms <= 0 || ms >= T) return 0;
  if (ms < 420) return smooth(ms / 420);
  if (ms > T - 480) return smooth((T - ms) / 480);
  return 1;
}

/** Shimmer: position of the glint band, -0.3..1.3 across the face, or null when done. */
export function shimmerPhase(ms: number): number | null {
  const T = IDLE_DURATION_MS.shimmer;
  if (ms < 0 || ms >= T) return null;
  return -0.3 + 1.6 * (ms / T);
}
