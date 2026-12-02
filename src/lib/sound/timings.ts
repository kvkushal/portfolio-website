import { BODY_DEFAULTS, knockBody, stepBody, uprightBody } from "@/features/chip/fall";
import { REST_ANGLE, TIP_ANGLE } from "@/features/chip/geometry";
import { TUBE_COUNT, tubeLevel } from "@/features/scene/boot";

/**
 * Timings the sound borrows from the visuals, computed from the same pure
 * code that drives them, so they stay in step if that code changes:
 * - when Chip's board meets the desk after a knock, and when it bounces
 *   (features/chip/fall.ts, the body Chip's engine runs);
 * - when each garage light strikes after the boot (features/scene/boot.ts).
 */

/** Seconds from a knock to each floor contact: the landing, then the bounces. */
export function chipContacts(maxS = 3): number[] {
  const p = { ...BODY_DEFAULTS, alpha: TIP_ANGLE, rest: REST_ANGLE };
  let s = knockBody(uprightBody(), -1, p);
  const dt = 1 / 240;
  const out: number[] = [];
  for (let t = dt; t < maxS; t += dt) {
    const r = stepBody(s, dt, 0, p);
    s = r.state;
    if (r.landed) out.push(t);
    if (r.settled) break;
  }
  return out;
}

/** Onsets (ms after bootDone) of every light strike, merged when closer than `mergeMs`. */
export function strikeOnsets(mergeMs = 10): number[] {
  const all: number[] = [];
  for (let i = 0; i < TUBE_COUNT; i++) {
    let prev = 0;
    for (let ms = 0; ms <= 1500; ms++) {
      const v = tubeLevel(i, ms / 1000);
      if (v > 0 && prev === 0) all.push(ms);
      prev = v;
    }
  }
  all.sort((a, b) => a - b);
  const out: number[] = [];
  for (const ms of all) if (out.length === 0 || ms - out[out.length - 1] >= mergeMs) out.push(ms);
  return out;
}

const contacts = chipContacts();
/** Knock to first contact, s (0.39 s with today's body). */
export const CHIP_LAND_S = contacts[0] ?? 0.39;
/** Each bounce, s after the first contact. */
export const CHIP_BOUNCES_S: readonly number[] = contacts.slice(1, 3).map((t) => t - CHIP_LAND_S);
export const STRIKE_ONSETS_MS: readonly number[] = strikeOnsets();
