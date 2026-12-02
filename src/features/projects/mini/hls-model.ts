/**
 * A simulated stream for the HLS Monitor visuals. What is real: polls every
 * 7 s, a media sequence that should keep advancing, a stale playlist when it
 * stops, an immediate penalty for a stale stream and a penalty that decays
 * after the fault clears, on a 0 to 100 score (docs/CONTENT-SOURCES.md, P6).
 * The sequence numbers, penalty size and decay rate are illustrative, so the
 * visuals are badged SIM.
 */

export const POLL_SECONDS = 7;
export const CYCLE_POLLS = 16;

export interface Poll {
  /** Poll number since the start. */
  index: number;
  /** #EXT-X-MEDIA-SEQUENCE read on this poll. */
  sequence: number;
  /** How far it moved since the last poll. */
  advanced: number;
  stale: boolean;
  /** 0..100 */
  health: number;
}

/** Per-poll advance in one cycle: steady, then three polls with no change, then steady again. */
const ADVANCE = [1, 1, 1, 2, 1, 1, 1, 1, 0, 0, 0, 1, 1, 2, 1, 1] as const;
const STALE_PENALTY = 38;
const DECAY = 0.52;

export interface StreamProfile {
  /** Media sequence at poll 0. */
  start: number;
  /** Polls into the cycle at which this stream starts (to desynchronise screens). */
  offset: number;
  /** Streams that never go stale. */
  healthy: boolean;
}

export function pollAt(index: number, profile: StreamProfile): Poll {
  const k = index + profile.offset;
  const cycle = Math.floor(k / CYCLE_POLLS);
  const within = ((k % CYCLE_POLLS) + CYCLE_POLLS) % CYCLE_POLLS;
  const advance = (i: number) => (profile.healthy && ADVANCE[i] === 0 ? 1 : ADVANCE[i]);
  const perCycle = ADVANCE.reduce<number>((sum, _a, i) => sum + advance(i), 0);
  let sequence = profile.start + cycle * perCycle;
  for (let i = 0; i <= within; i++) sequence += advance(i);
  const advanced = advance(within);
  const stale = advanced === 0;

  // Penalty: full while stale, then decays poll by poll.
  let penalty = 0;
  if (!profile.healthy) {
    const firstStale = ADVANCE.indexOf(0);
    const lastStale = ADVANCE.lastIndexOf(0);
    if (within >= firstStale && within <= lastStale) penalty = STALE_PENALTY + (within - firstStale) * 3;
    else if (within > lastStale) penalty = (STALE_PENALTY + (lastStale - firstStale) * 3) * Math.pow(DECAY, within - lastStale);
  }
  const jitter = profile.healthy ? ((index * 7919) % 3) : 0;
  return { index, sequence, advanced, stale, health: Math.max(0, Math.round(100 - penalty - jitter)) };
}

/** "02:21" for poll 20 (20 × 7 s). */
export function simClock(index: number): string {
  const seconds = index * POLL_SECONDS;
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
