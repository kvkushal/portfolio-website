"use client";

import { useSite } from "@/lib/store";
import type { Director } from "./director";
import { readSoundPref, writeSoundPref } from "./prefs";

/**
 * The always-loaded part of the site's sound (a few hundred bytes): the
 * preference, the autoplay unlock and the AudioContext. Everything that makes
 * a sound lives in director.ts and loads only once sound is on.
 *
 * Rules:
 * - No AudioContext exists until the visitor turns sound on. The tower toggle
 *   and the palette command set useSite soundOn inside a click or key press;
 *   this module's store listener runs synchronously inside that gesture and
 *   creates the context there, which browsers allow to start.
 * - "kv-sound" in localStorage is written only by those explicit toggles.
 * - A visitor who turned sound on in an earlier visit sees "On" at once, but
 *   the context is created on their first pointerdown or keydown.
 * - Hidden tab: the director fades out and the context is suspended.
 */

interface State {
  started: number;
  ctx: AudioContext | null;
  director: Director | null;
  loading: Promise<Director | null> | null;
  /** setSoundOn() calls made by this module, which are not visitor toggles. */
  restoring: boolean;
  gestureArmed: boolean;
  activated: boolean;
  offStore: (() => void) | null;
}

const rt: State = {
  started: 0,
  ctx: null,
  director: null,
  loading: null,
  restoring: false,
  gestureArmed: false,
  activated: false,
  offStore: null,
};

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

function contextCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Create the context (call inside a user gesture) and ask it to run. */
function ensureContext(): AudioContext | null {
  if (rt.ctx) {
    if (rt.ctx.state === "suspended" && document.visibilityState !== "hidden") void rt.ctx.resume().catch(() => {});
    return rt.ctx;
  }
  const Ctor = contextCtor();
  if (!Ctor) return null;
  try {
    rt.ctx = new Ctor({ latencyHint: "interactive" });
  } catch {
    try {
      rt.ctx = new Ctor();
    } catch {
      return null;
    }
  }
  rt.ctx.addEventListener("statechange", onContextState);
  void rt.ctx.resume().catch(() => {});
  return rt.ctx;
}

function onContextState() {
  const ctx = rt.ctx;
  if (!ctx) return;
  // Still not running after a gesture (blocked autoplay, iOS interruption): try again on the next one.
  if (ctx.state !== "running" && useSite.getState().soundOn && document.visibilityState !== "hidden") armGesture();
  if (ctx.state === "running") disarmGesture();
}

function loadDirector(): Promise<Director | null> {
  if (rt.director) return Promise.resolve(rt.director);
  if (!rt.loading) {
    rt.loading = import("./director")
      .then((m) => {
        if (!rt.ctx) return null;
        rt.director = m.createDirector(rt.ctx);
        return rt.director;
      })
      .catch(() => {
        rt.loading = null;
        return null;
      });
  }
  return rt.loading;
}

function turnOn(reason: "toggle" | "restore") {
  const ctx = ensureContext();
  if (!ctx) return;
  // running already (made inside this gesture): no need to wait for another one
  if (ctx.state === "running") disarmGesture();
  else armGesture();
  void loadDirector().then((d) => {
    if (!d) return;
    // turned off again while the director was loading
    if (!useSite.getState().soundOn) {
      void rt.ctx?.suspend().catch(() => {});
      return;
    }
    if (rt.activated) return;
    rt.activated = true;
    d.activate(reason);
  });
}

function turnOff() {
  disarmGesture();
  if (!rt.activated) {
    void rt.ctx?.suspend().catch(() => {});
    return;
  }
  rt.activated = false;
  void rt.director?.deactivate();
}

// ---------------------------------------------------------------------------
// First gesture (preference restored from an earlier visit)

const GESTURES = ["pointerdown", "keydown", "pointerup", "touchend"] as const;
const NOT_ACTIVATION = new Set(["Escape", "Shift", "Meta", "Control", "Alt", "CapsLock"]);

function onGesture(e: Event) {
  if (!useSite.getState().soundOn) {
    disarmGesture();
    return;
  }
  // Escape and lone modifier keys do not count as activation in browsers
  if (e.type === "keydown" && NOT_ACTIVATION.has((e as KeyboardEvent).key)) return;
  turnOn("restore");
}

function armGesture() {
  if (rt.gestureArmed || typeof window === "undefined") return;
  rt.gestureArmed = true;
  for (const type of GESTURES) window.addEventListener(type, onGesture, { capture: true, passive: true });
}

function disarmGesture() {
  if (!rt.gestureArmed) return;
  rt.gestureArmed = false;
  for (const type of GESTURES) window.removeEventListener(type, onGesture, { capture: true });
}

// ---------------------------------------------------------------------------
// Visibility

function onVisibility() {
  const hidden = document.visibilityState === "hidden";
  const d = rt.director;
  if (!rt.ctx || !d || !rt.activated) return;
  d.setHidden(hidden);
}

// ---------------------------------------------------------------------------

/**
 * Start listening (SoundDirector calls this once from the providers). Restores
 * the saved preference. Returns a stop function.
 */
export function startSoundRuntime(): () => void {
  rt.started += 1;
  if (rt.started === 1) {
    rt.offStore = useSite.subscribe((s, p) => {
      if (s.soundOn === p.soundOn || rt.restoring) return;
      // Anything that flips soundOn other than restore() is the visitor's toggle.
      writeSoundPref(s.soundOn);
      if (s.soundOn) {
        disarmGesture();
        turnOn("toggle");
      } else {
        turnOff();
      }
    });
    document.addEventListener("visibilitychange", onVisibility);
    if (readSoundPref() === "on" && !useSite.getState().soundOn) {
      rt.restoring = true;
      try {
        useSite.getState().setSoundOn(true);
      } finally {
        rt.restoring = false;
      }
    }
    // On but not playing yet (a restored preference, or a remount): wait for a gesture.
    if (useSite.getState().soundOn && !rt.activated) armGesture();
  }
  return () => {
    rt.started -= 1;
    if (rt.started > 0) return;
    rt.offStore?.();
    rt.offStore = null;
    document.removeEventListener("visibilitychange", onVisibility);
    disarmGesture();
  };
}

/**
 * The tower's Sound button. Runs inside its click, so turning sound on can
 * create the AudioContext right there.
 */
export function toggleSound(on: boolean): void {
  if (rt.started === 0) startSoundRuntime();
  const site = useSite.getState();
  if (site.soundOn !== on) {
    site.setSoundOn(on);
    return;
  }
  // Already in that state (a preference restored a moment ago): still the visitor's choice.
  writeSoundPref(on);
  if (on) {
    disarmGesture();
    turnOn("toggle");
  } else {
    turnOff();
  }
}

