import { compareActive } from "./alerts";
import type { MinuteDoc, SessionSummary } from "./analytics";
import { Backend } from "./backend";
import { Chest, TX_INTERVAL_S } from "./chest";
import { deriveSeed } from "./rng";
import {
  RESPONDER_HOMES,
  RESPONDER_IDS,
  SCENARIOS,
  startSegment,
  type ResponderId,
  type Segment,
  type SimScenario,
} from "./scenarios";
import { Simulator } from "./simulator";
import { ALERT_TIMING, TH } from "./thresholds";
import type { ActiveAlert, AlertEvent, Hazard, HistoryPoint, LiveRecord, Severity } from "./types";

/**
 * The browser simulation: three simulated responders (HALO-01..03), each a
 * nominal simulator stream that scenarios rewrite, a chest strap model that
 * decides what goes on air, and the backend port that turns delivered
 * packets into alerts, hazards and analytics. Everything advances on a fixed
 * 1 s tick, so the result depends only on the seed and the inputs, never on
 * the frame rate or the speed factor.
 */

export interface EngineOptions {
  seed?: number;
  /** MQ heater warm-up after power-on, s (README: 3 minutes). 0 disables it. */
  mqWarmupS?: number;
  /** Run this many seconds at creation so charts start with history. */
  prerollS?: number;
  /** Wall-clock seconds at simulation time 0 (analytics minute alignment). */
  clockOffsetS?: number;
  /** Responder age for HRmax (README default 30). */
  age?: number;
  /** "scheduled": the chest's P0 1 s / P1 2 s / P2 5 s TX schedule. "every-reading": one packet per second. */
  uplink?: "scheduled" | "every-reading";
}

export interface InjectOptions {
  /** Run on this responder instead of the scenario's default. */
  responder?: ResponderId;
  /** End a running MQ warm-up (default: the scenario's skipsWarmup). */
  skipWarmup?: boolean;
}

export interface ActiveScenario {
  name: SimScenario;
  responderId: ResponderId;
  startT: number;
  endT: number;
}

export interface ResponderView {
  id: ResponderId;
  /** Latest processed packet, or null before the first one. */
  live: LiveRecord | null;
  /** No packet for 20 s, or the watchdog's LINK flag. */
  lost: boolean;
  lastPacketT: number | null;
  /** Active alerts, most severe first; a lost link adds LINK if the watchdog has not yet. */
  activeAlerts: ActiveAlert[];
  history: HistoryPoint[];
  /** The chest strap's own priority and TX interval right now. */
  chestPriority: Severity;
  txIntervalS: number;
  /** MQ warm-up seconds left on the chest, or null. */
  warmupLeftS: number | null;
  scenarios: ActiveScenario[];
  hrMax: number;
  /** Where the responder stands in nominal mode (for the map's home markers). */
  home: readonly [number, number];
}

export interface SimSnapshot {
  t: number;
  version: number;
  responders: ResponderView[];
  /** Newest first. */
  alertLog: AlertEvent[];
  hazards: Hazard[];
  scenarios: ActiveScenario[];
}

export interface AnalyticsSnapshot {
  summary: SessionSummary;
  minutes: MinuteDoc[];
}

const ALERT_LOG_LIMIT = 250;
const MAX_TICKS_PER_ADVANCE = 600;

interface Unit {
  id: ResponderId;
  sim: Simulator;
  chest: Chest;
  segments: Partial<Record<"body" | "radio" | "arm", Segment>>;
  mPerDegLon: number;
}

export class HaloSimEngine {
  /** Simulation seconds since power-on. */
  t = 0;
  private carry = 0;
  private version = 0;
  private readonly units: Unit[];
  private readonly backend: Backend;
  private alertLog: AlertEvent[] = [];
  private readonly listeners = new Set<(events: AlertEvent[]) => void>();
  readonly options: Required<EngineOptions>;

  constructor(opts: EngineOptions = {}) {
    this.options = {
      seed: opts.seed ?? 2026,
      mqWarmupS: opts.mqWarmupS ?? TH.MQ_WARMUP_S,
      prerollS: opts.prerollS ?? 0,
      clockOffsetS: opts.clockOffsetS ?? 0,
      age: opts.age ?? 30,
      uplink: opts.uplink ?? "scheduled",
    };
    this.backend = new Backend({ age: this.options.age, clockOffsetS: this.options.clockOffsetS });
    this.units = RESPONDER_IDS.map((id, i) => {
      const base = RESPONDER_HOMES[id];
      const sim = new Simulator({
        mode: "nominal",
        id,
        seed: deriveSeed(this.options.seed, i),
        base,
        mqWarmupS: this.options.mqWarmupS > 0 ? this.options.mqWarmupS : null,
      });
      return { id, sim, chest: new Chest(), segments: {}, mPerDegLon: sim.mPerDegLon };
    });
    if (this.options.prerollS > 0) this.advance(this.options.prerollS);
  }

  /** Called with the alert events of each advance (after the preroll). */
  onEvents(fn: (events: AlertEvent[]) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Advance by `seconds` of simulation time. Whole 1 s ticks run; the remainder carries over. */
  advance(seconds: number): AlertEvent[] {
    if (!(seconds > 0)) return [];
    this.carry += seconds;
    let ticks = Math.floor(this.carry);
    this.carry -= ticks;
    if (ticks > MAX_TICKS_PER_ADVANCE) ticks = MAX_TICKS_PER_ADVANCE; // a long-hidden tab does not replay hours
    const events: AlertEvent[] = [];
    for (let i = 0; i < ticks; i++) events.push(...this.tick());
    if (ticks > 0) this.version += 1;
    if (events.length) {
      this.alertLog = [...[...events].reverse(), ...this.alertLog].slice(0, ALERT_LOG_LIMIT);
      for (const fn of this.listeners) fn(events);
    }
    return events;
  }

  private tick(): AlertEvent[] {
    this.t += 1;
    const now = this.t;
    const events: AlertEvent[] = [];
    for (const unit of this.units) {
      const p = unit.sim.tick(1);
      if (!p) continue;
      const geo = { home: RESPONDER_HOMES[unit.id], mPerDegLon: unit.mPerDegLon };
      const body = unit.segments.body;
      if (body) {
        body.apply(p, { u: now - body.startT, dt: 1, step: unit.sim.step, noise: unit.sim.noise, geo });
      }
      const armSilent = unit.segments.arm !== undefined;
      const reading = unit.chest.mergeArm(p, now, !armSilent);
      const tx =
        this.options.uplink === "scheduled"
          ? unit.chest.decide(reading, now)
          : { send: true, priority: unit.chest.decide(reading, now).priority };
      if (tx.send && unit.segments.radio === undefined) {
        reading.seq = unit.chest.seq;
        events.push(...this.backend.ingest(reading, now));
      }
      this.expireSegments(unit, now);
    }
    if (now % ALERT_TIMING.WATCHDOG_S === 0) events.push(...this.backend.watchdog(now));
    return events;
  }

  private expireSegments(unit: Unit, now: number): void {
    for (const channel of ["body", "radio", "arm"] as const) {
      const seg = unit.segments[channel];
      if (!seg || now - seg.startT < seg.def.durationS) continue;
      if (seg.endPosition) unit.sim.setStandPoint(seg.endPosition[0], seg.endPosition[1]);
      delete unit.segments[channel];
    }
  }

  /**
   * Start a scenario at the current time. Returns the responder it runs on,
   * or null for "calm" (which ends every running scenario). skipWarmup
   * overrides the scenario's own choice about a running MQ warm-up.
   */
  inject(name: SimScenario, opts: InjectOptions = {}): ResponderId | null {
    if (name === "calm") {
      for (const unit of this.units) {
        for (const channel of ["body", "radio", "arm"] as const) {
          const seg = unit.segments[channel];
          if (seg?.endPosition) unit.sim.setStandPoint(seg.endPosition[0], seg.endPosition[1]);
          delete unit.segments[channel];
        }
      }
      this.version += 1;
      return null;
    }
    const def = SCENARIOS[name];
    const id = opts.responder ?? def.target ?? RESPONDER_IDS[0];
    const unit = this.units.find((u) => u.id === id);
    if (!unit || !def.channel) return null;
    const prev = unit.segments[def.channel];
    if (prev?.endPosition) unit.sim.setStandPoint(prev.endPosition[0], prev.endPosition[1]);
    unit.segments[def.channel] = startSegment(name, this.t);
    if (opts.skipWarmup ?? def.skipsWarmup) unit.sim.skipWarmup();
    this.version += 1;
    return id;
  }

  /** Running scenarios, oldest first. */
  activeScenarios(): ActiveScenario[] {
    const out: ActiveScenario[] = [];
    for (const unit of this.units) {
      for (const seg of Object.values(unit.segments)) {
        if (!seg) continue;
        out.push({
          name: seg.def.name,
          responderId: unit.id,
          startT: seg.startT,
          endT: seg.startT + seg.def.durationS,
        });
      }
    }
    return out.sort((a, b) => a.startT - b.startT);
  }

  snapshot(): SimSnapshot {
    const scenarios = this.activeScenarios();
    const responders = this.units.map((unit): ResponderView => {
      const st = this.backend.responders.get(unit.id);
      const live = st?.live ?? null;
      const lastPacketT = st?.lastPacket ?? null;
      const lost = lastPacketT === null || this.t - lastPacketT > TH.LINK_LOST_S || st?.linkLost === true;
      return {
        id: unit.id,
        live,
        lost: live !== null && lost,
        lastPacketT,
        activeAlerts: live ? activeWithLink(live, lost) : [],
        history: st?.history ?? [],
        chestPriority: unit.chest.priority,
        txIntervalS: TX_INTERVAL_S[unit.chest.priority],
        warmupLeftS: unit.sim.warmupLeft(),
        scenarios: scenarios.filter((s) => s.responderId === unit.id),
        hrMax: st?.hrMax ?? 187,
        home: RESPONDER_HOMES[unit.id],
      };
    });
    return {
      t: this.t,
      version: this.version,
      responders,
      alertLog: this.alertLog,
      hazards: this.backend.hazards,
      scenarios,
    };
  }

  analytics(id: ResponderId): AnalyticsSnapshot | null {
    const st = this.backend.responders.get(id);
    if (!st) return null;
    return { summary: st.session.summary(), minutes: st.session.minuteDocs() };
  }
}

/**
 * dashboard lib/status.js activeAlertsOf(): for a lost link the stored alerts
 * are the last known ones, and LINK is added with the backend's severity rule
 * when the watchdog has not flagged it yet.
 */
function activeWithLink(live: LiveRecord, lost: boolean): ActiveAlert[] {
  const out = [...live.activeAlerts];
  if (lost && !out.some((a) => a.type === "LINK")) {
    out.push({
      type: "LINK",
      kind: "link",
      severity: live.priority === 0 || live.fall ? 0 : 1,
      reason: "LINK LOST",
      sinceT: live.t,
    });
  }
  return out.sort(compareActive);
}
