"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";
import { onAction, type PageAction } from "@/lib/actions";
import { useSite } from "@/lib/store";
import {
  ALERT_LABEL,
  HaloSimEngine,
  RESPONDER_IDS,
  type AlertEvent,
  type AnalyticsSnapshot,
  type InjectOptions,
  type ResponderId,
  type SimScenario,
  type SimSnapshot,
} from "./engine";

/**
 * One simulation for the whole page, shared by every mounted CommandCenter.
 * The clock runs while the simulation is started, at least one mounted
 * instance is active and the tab is visible. React sees a new snapshot at
 * most four times a second, whatever the speed.
 */

export const SPEEDS = [1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];

/** Seconds simulated at creation and on reset, so charts start with history. */
export const PREROLL_S = 240;
const LOOP_MS = 250;
const SEED = 2026;

export interface HaloSimState {
  snapshot: SimSnapshot | null;
  analytics: Partial<Record<ResponderId, AnalyticsSnapshot>>;
  /** Started (true) or paused by the visitor (false). */
  running: boolean;
  speed: Speed;
  /** Wall-clock ms at simulation time 0, for clock labels. */
  clockBaseMs: number | null;
  /** Responder picked by the visitor or by the last scenario; null follows the most severe. */
  selectedId: ResponderId | null;
  /** Counts selections, so picking the same responder again still re-centres the map. */
  selectSeq: number;
  start: () => void;
  stop: () => void;
  reset: () => void;
  inject: (scenario: SimScenario, opts?: InjectOptions) => void;
  setSpeed: (speed: Speed) => void;
  select: (id: ResponderId | null) => void;
  /** Jump the simulation ahead by this many seconds at once (at most an hour). */
  skip: (seconds: number) => void;
}

let engine: HaloSimEngine | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let lastWall = 0;
let lastVersion = -1;
let activeCount = 0;
let siteAlertCount = 0;
let pausedByVisitor = false;
let detachEvents: (() => void) | null = null;

function createEngine(): HaloSimEngine {
  const now = Date.now();
  const e = new HaloSimEngine({ seed: SEED, prerollS: PREROLL_S, clockOffsetS: Math.floor(now / 1000) - PREROLL_S });
  detachEvents?.();
  detachEvents = e.onEvents(raiseSiteAlerts);
  useHaloSim.setState({ clockBaseMs: (Math.floor(now / 1000) - PREROLL_S) * 1000 });
  lastVersion = -1;
  return e;
}

function ensureEngine(): HaloSimEngine {
  if (!engine) engine = createEngine();
  return engine;
}

function publish(force = false): void {
  if (!engine) return;
  const snap = engine.snapshot();
  if (!force && snap.version === lastVersion) return;
  lastVersion = snap.version;
  const analytics: Partial<Record<ResponderId, AnalyticsSnapshot>> = {};
  for (const id of RESPONDER_IDS) {
    const a = engine.analytics(id);
    if (a) analytics[id] = a;
  }
  useHaloSim.setState({ snapshot: snap, analytics });
}

function loop(): void {
  if (!engine) return;
  const now = performance.now();
  const dt = Math.min(1, (now - lastWall) / 1000);
  lastWall = now;
  engine.advance(dt * useHaloSim.getState().speed);
  publish();
}

function syncTimer(): void {
  const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
  const run = engine !== null && useHaloSim.getState().running && activeCount > 0 && visible;
  if (run && timer === null) {
    lastWall = performance.now();
    timer = setInterval(loop, LOOP_MS);
  } else if (!run && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

function raiseSiteAlerts(events: AlertEvent[]): void {
  if (siteAlertCount === 0) return;
  for (const e of events) {
    const newP0 = e.priority === 0 && (e.event === "raised" || e.event === "changed");
    if (!newP0) continue;
    useSite.getState().raiseAlert({
      level: "P0",
      title: `${e.responderId} MAYDAY: ${ALERT_LABEL[e.type]}`,
      detail: `${e.reason}. Simulated in your browser.`,
    });
  }
}

export const useHaloSim = create<HaloSimState>((set, get) => ({
  snapshot: null,
  analytics: {},
  running: false,
  speed: 4,
  clockBaseMs: null,
  selectedId: null,
  selectSeq: 0,

  start: () => {
    pausedByVisitor = false;
    ensureEngine();
    set({ running: true });
    publish(true);
    syncTimer();
  },
  stop: () => {
    pausedByVisitor = true;
    set({ running: false });
    syncTimer();
  },
  reset: () => {
    engine = createEngine();
    set({ selectedId: null, selectSeq: get().selectSeq + 1 });
    publish(true);
    syncTimer();
  },
  inject: (scenario, opts) => {
    const target = ensureEngine().inject(scenario, opts);
    set((s) => ({ selectedId: target ?? s.selectedId, selectSeq: s.selectSeq + 1 }));
    publish(true);
  },
  setSpeed: (speed) => set({ speed }),
  select: (id) => set((s) => ({ selectedId: id, selectSeq: s.selectSeq + 1 })),
  skip: (seconds) => {
    const e = ensureEngine();
    let left = Math.min(Math.max(0, Math.floor(seconds)), 3600);
    while (left > 0) {
      const step = Math.min(left, 600);
      e.advance(step);
      left -= step;
    }
    publish(true);
  },
}));

/**
 * Register a mounted CommandCenter. The simulation starts with the first
 * active instance (unless the visitor paused it) and pauses when none is
 * active; site toasts are raised while any instance asks for them. Returns
 * the detach function.
 */
export function attachInstance(active: boolean, emitSiteAlerts: boolean): () => void {
  ensureEngine();
  if (active) activeCount += 1;
  if (emitSiteAlerts) siteAlertCount += 1;
  if (active && !pausedByVisitor && !useHaloSim.getState().running) useHaloSim.setState({ running: true });
  publish(true);
  syncTimer();
  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    if (active) activeCount -= 1;
    if (emitSiteAlerts) siteAlertCount -= 1;
    syncTimer();
  };
}

/** attachInstance() for the lifetime of a component. */
export function useSimAttachment(active: boolean, emitSiteAlerts: boolean): void {
  useEffect(() => attachInstance(active, emitSiteAlerts), [active, emitSiteAlerts]);
}

const handled = new WeakSet<PageAction>();

/**
 * Page-action handler: startHaloScenario runs that scenario. Each action
 * object runs once, so a caller that loads this module late can pass the same
 * action again without starting the scenario twice.
 */
export function handlePageAction(action: PageAction): void {
  if (action.type !== "startHaloScenario" || handled.has(action)) return;
  handled.add(action);
  useHaloSim.getState().inject(action.scenario);
}

/** Whether the simulation clock is running right now (started, an active instance, tab visible). */
export function isClockRunning(): boolean {
  return timer !== null;
}

const noop = () => {};

/**
 * The store state for one CommandCenter: live while the instance is active,
 * frozen (no re-renders from the simulation) while it is not. Null during
 * server rendering and before the simulation exists.
 */
export function useSimView(active: boolean): HaloSimState | null {
  const subscribe = useCallback((cb: () => void) => (active ? useHaloSim.subscribe(cb) : noop), [active]);
  return useSyncExternalStore(subscribe, getView, getServerView);
}

const getView = (): HaloSimState => useHaloSim.getState();
const getServerView = (): null => null;

// Page actions (radio, command palette): startHaloScenario injects the scenario
// even before a CommandCenter mounts; the clock starts when one does. One
// subscription per page, replaced on hot reload.
type ActionGlobal = typeof globalThis & { __haloSimOff?: () => void };

if (typeof window !== "undefined") {
  const g = globalThis as ActionGlobal;
  g.__haloSimOff?.();
  const offAction = onAction(handlePageAction);
  document.addEventListener("visibilitychange", syncTimer);
  g.__haloSimOff = () => {
    offAction();
    document.removeEventListener("visibilitychange", syncTimer);
  };
}
