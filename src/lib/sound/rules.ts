import type { ChapterId } from "@/content/types";
import type { CueId } from "./cues";

/**
 * When sounds fire. Pure and clock-injected (milliseconds), so every rule
 * here is unit-tested without a browser or an AudioContext.
 */

// ---------------------------------------------------------------------------
// Throttles

/** Minimum gap between two plays of the same cue, ms. */
export const COOLDOWN_MS: Partial<Record<CueId, number>> = {
  "ui-hover": 70,
  "ui-press": 45,
  "palette-open": 150,
  "palette-close": 150,
  "lap-forward": 260,
  "lap-back": 260,
  "lora-packet": 1600,
  "hop-espnow": 150,
  "hop-lora": 400,
  "hop-usb": 150,
  "hop-screen": 400,
  "halo-clear": 3000,
  "squelch-open": 150,
  "squelch-close": 150,
  "radio-key": 300,
  "radio-tail": 300,
  "radio-down": 2000,
  "radio-bleep": 180,
  "chip-land": 600,
  "chip-detected": 1500,
  "chip-recover": 600,
  "power-on": 400,
  "power-off": 400,
};

/** HALO alert motifs share one gate: at most one every 2.2 s; a P0 may cut in after 0.9 s. */
export const MOTIF_GAP_MS = 2200;
export const MOTIF_P0_GAP_MS = 900;

/** At most this many one-shot voices at once; UI ticks are dropped first. */
export const MAX_VOICES = 12;

export class Throttle {
  private readonly last = new Map<string, number>();
  constructor(private readonly gaps: Partial<Record<string, number>>) {}

  /** True (and recorded) if `key` may play at `now`. */
  take(key: string, now: number, gap = this.gaps[key] ?? 0): boolean {
    const prev = this.last.get(key);
    if (prev !== undefined && now - prev < gap) return false;
    this.last.set(key, now);
    return true;
  }

  reset(): void {
    this.last.clear();
  }
}

// ---------------------------------------------------------------------------
// Chapter lock-in: the tower beeps once a chapter has held for a moment, so a
// fly-through across ten chapters beeps at the end, not ten times.

export const LOCK_IN_MS = 140;

export class ChapterLockIn {
  private pending: { chapter: ChapterId; at: number } | null = null;
  private locked: ChapterId | null;

  constructor(
    private readonly order: readonly ChapterId[],
    start: ChapterId | null,
  ) {
    this.locked = start;
  }

  /** A chapter change from the store. "boot" never beeps (the page load). */
  change(next: ChapterId, prev: ChapterId, now: number): void {
    if (prev === "boot" || next === "boot") {
      this.locked = next;
      this.pending = null;
      return;
    }
    this.pending = { chapter: next, at: now };
  }

  /** Call LOCK_IN_MS after a change. Returns the beep to play, if any. */
  poll(now: number): "lap-forward" | "lap-back" | null {
    const p = this.pending;
    if (!p || now - p.at < LOCK_IN_MS - 1) return null;
    this.pending = null;
    const from = this.locked;
    this.locked = p.chapter;
    if (from === null || from === p.chapter) return null;
    return this.order.indexOf(p.chapter) > this.order.indexOf(from) ? "lap-forward" : "lap-back";
  }
}

// ---------------------------------------------------------------------------
// HALO sim: alerts to motifs

/** The slice of the sim's AlertEvent the sound needs (features/halo-sim/engine/types.ts). */
export interface SimAlertEvent {
  id: number;
  responderId: string;
  type: string;
  priority: number;
  event: "raised" | "changed" | "ongoing" | "cleared";
}

export interface SimView {
  t: number;
  alertLog: readonly SimAlertEvent[];
  responders: readonly {
    id: string;
    lastPacketT: number | null;
    live: { priority: number } | null;
    activeAlerts: readonly { type: string; severity: number }[];
  }[];
}

export type MotifCue = "halo-fall" | "halo-still" | "halo-gas" | "halo-vitals" | "halo-device" | "halo-link" | "halo-clear";

const FAMILY: Record<string, MotifCue> = {
  FALL: "halo-fall",
  NO_MOTION: "halo-still",
  CO: "halo-gas",
  CO_TWA: "halo-gas",
  AIR: "halo-gas",
  FIRE_SUSPECTED: "halo-gas",
  SPO2: "halo-vitals",
  HR: "halo-vitals",
  CORE_TEMP: "halo-vitals",
  HEAT: "halo-vitals",
  ARM_LINK: "halo-device",
  ARM_IMU: "halo-device",
  CO_SENSOR: "halo-device",
  LINK: "halo-link",
};

export function motifFor(type: string): MotifCue | null {
  return FAMILY[type] ?? null;
}

export interface MotifRequest {
  cue: MotifCue;
  priority: 0 | 1;
}

/**
 * Reads the sim's alert log between snapshots. New alerts and escalations
 * become motifs; downgrades and "ongoing" re-logs stay silent; clears become
 * one "cleared" motif. The most urgent request of a batch wins.
 */
export class AlertTracker {
  private lastId = -1;
  private lastT = -1;
  private readonly severity = new Map<string, number>();

  ingest(view: SimView): MotifRequest | null {
    const newest = view.alertLog.length > 0 ? view.alertLog[0].id : -1;
    // First look, or the sim was reset (time ran backwards or ids restarted): only take stock.
    if (this.lastT < 0 || view.t < this.lastT || newest < this.lastId) {
      this.seed(view, newest);
      return null;
    }
    this.lastT = view.t;
    if (newest <= this.lastId) return null;
    const fresh: SimAlertEvent[] = [];
    for (const e of view.alertLog) {
      if (e.id <= this.lastId) break;
      fresh.push(e);
    }
    this.lastId = newest;
    let best: MotifRequest | null = null;
    let clear = false;
    for (const e of fresh.reverse()) {
      const key = `${e.responderId}:${e.type}`;
      const before = this.severity.get(key);
      if (e.event === "cleared") {
        this.severity.delete(key);
        clear = true;
        continue;
      }
      this.severity.set(key, e.priority);
      if (e.event === "ongoing") continue;
      if (e.event === "changed" && before !== undefined && e.priority >= before) continue; // a downgrade
      const cue = motifFor(e.type);
      if (!cue || e.priority > 1) continue;
      const req: MotifRequest = { cue, priority: e.priority === 0 ? 0 : 1 };
      if (!best || req.priority < best.priority) best = req;
    }
    if (best) return best;
    return clear ? { cue: "halo-clear", priority: 1 } : null;
  }

  private seed(view: SimView, newest: number): void {
    this.lastId = newest;
    this.lastT = view.t;
    this.severity.clear();
    for (const r of view.responders) for (const a of r.activeAlerts) this.severity.set(`${r.id}:${a.type}`, a.severity);
  }
}

/** Counts packets that reached the gateway between two snapshots. */
export class PacketTracker {
  private readonly last = new Map<string, number | null>();
  private seeded = false;

  ingest(view: SimView): { packets: number; p0: boolean } {
    let packets = 0;
    let p0 = false;
    for (const r of view.responders) {
      const prev = this.last.get(r.id);
      this.last.set(r.id, r.lastPacketT);
      if (!this.seeded) continue;
      if (r.lastPacketT !== null && (prev === undefined || prev === null || r.lastPacketT > prev)) {
        packets += 1;
        if (r.live?.priority === 0) p0 = true;
      }
      // a reset moves time backwards: take the new value without counting it
    }
    this.seeded = true;
    return { packets, p0 };
  }

  reset(): void {
    this.last.clear();
    this.seeded = false;
  }
}

// ---------------------------------------------------------------------------
// Hover ticks: only from real pointer movement, never from content scrolling
// under a still pointer.

export const HOVER_MOVE_WINDOW_MS = 80;
export const HOVER_SCROLL_QUIET_MS = 160;

export class HoverGate {
  private lastMoveAt = -Infinity;
  private lastScrollAt = -Infinity;
  private x = Number.NaN;
  private y = Number.NaN;
  private lastTarget: unknown = null;

  /** A pointermove. Browsers send synthetic moves at the same position after a scroll; those do not count. */
  move(x: number, y: number, now: number): void {
    if (x === this.x && y === this.y) return;
    this.x = x;
    this.y = y;
    this.lastMoveAt = now;
  }

  scroll(now: number): void {
    this.lastScrollAt = now;
  }

  /** Should entering `target` tick? Also remembers it, so moving inside one row ticks once. */
  enter(target: unknown, now: number): boolean {
    if (target === this.lastTarget) return false;
    this.lastTarget = target;
    if (now - this.lastMoveAt > HOVER_MOVE_WINDOW_MS) return false;
    if (now - this.lastScrollAt < HOVER_SCROLL_QUIET_MS) return false;
    return true;
  }

  leave(): void {
    this.lastTarget = null;
  }
}

// ---------------------------------------------------------------------------
// The HALO packet journey (features/halo/timeline.ts WINDOWS). The rig damps
// the chapter progress at 5.5/s; following it the same way keeps each sound
// on the hop the visitor sees.

export type Hop = "espnow" | "lora" | "usb" | "handoff";

export const HOP_CUE: Record<Hop, CueId> = {
  espnow: "hop-espnow",
  lora: "hop-lora",
  usb: "hop-usb",
  handoff: "hop-screen",
};

export class JourneyTracker {
  private p = -1;

  constructor(
    private readonly starts: readonly (readonly [Hop, number])[],
    private readonly rate = 5.5,
  ) {}

  /**
   * One step. `target` is the HALO chapter progress while in the chapter, or
   * where the rig rests the hardware otherwise. Returns the furthest hop whose
   * start was crossed going forward while in the chapter.
   */
  step(inHalo: boolean, target: number, dtS: number): Hop | null {
    if (this.p < 0) {
      this.p = target;
      return null;
    }
    const before = this.p;
    this.p += (target - this.p) * (1 - Math.exp(-dtS * this.rate));
    if (!inHalo || this.p <= before) return null;
    let hit: Hop | null = null;
    for (const [hop, start] of this.starts) if (before < start && this.p >= start) hit = hop;
    return hit;
  }

  get progress(): number {
    return this.p;
  }
}

/** Is the damped HALO progress inside the journey (sim chirps keep quiet there)? */
export function inJourney(p: number, first: number, last: number): boolean {
  return p >= first - 0.02 && p <= last;
}

// ---------------------------------------------------------------------------
// Data bleeps while Chip speaks: one as the mouth opens widest, never closer
// than BLEEP_GAP_MS, so they read as packets rather than a voice. "a"
// (amplitude 1) takes the 1200 Hz mark tone, "o" (0.82) the 2200 Hz space tone.

export const BLEEP_GAP_MS = 180;

export class BleepGate {
  private prev = 0;
  private lastAt = -Infinity;

  feed(amplitude: number, now: number): "mark" | "space" | null {
    const rising = amplitude >= 0.82 && this.prev < 0.5;
    this.prev = amplitude;
    if (!rising || now - this.lastAt < BLEEP_GAP_MS) return null;
    this.lastAt = now;
    return amplitude >= 1 ? "mark" : "space";
  }

  reset(): void {
    this.prev = 0;
    this.lastAt = -Infinity;
  }
}
