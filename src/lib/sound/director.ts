"use client";

import { CHAPTER_IDS, type ChapterId } from "@/content/types";
import { WINDOWS } from "@/features/halo/timeline";
import { onAction } from "@/lib/actions";
import { useSite, type ChipState, type SiteAlert } from "@/lib/store";
import { AirBed, RadioCarrier, RadioVoice, RoomTone } from "./beds";
import { airAmount, arcAt, CameraFollower, chapterIndex, railS } from "./camera";
import { buildCue, CUE_IDS, CUES, type CueId, type CueParams } from "./cues";
import { createMixer, duckFor, rampGain, type Mixer } from "./mixer";
import {
  AlertTracker,
  BleepGate,
  ChapterLockIn,
  COOLDOWN_MS,
  HOP_CUE,
  HoverGate,
  inJourney,
  JourneyTracker,
  LOCK_IN_MS,
  MAX_VOICES,
  MOTIF_GAP_MS,
  MOTIF_P0_GAP_MS,
  PacketTracker,
  Throttle,
  type Hop,
  type MotifRequest,
  type SimView,
} from "./rules";
import { CHIP_LAND_S } from "./timings";
import type { Voice } from "./voice";

/**
 * Listens to the site and plays the cues. Loaded only after a visitor has
 * turned sound on (runtime.ts imports it on demand), and it subscribes to
 * nothing until activate(); deactivate() undoes all of it.
 *
 * Sources, all read-only:
 * - useSite: chapter (lap beep), radioOpen (squelch), paletteOpen, alerts
 *   (Chip's FALL DETECTED), chipState (Chip lands and gets up), bootDone.
 * - chapter + chapterProgress, sampled at 30 Hz in its own animation frame:
 *   the camera's speed for the air, and the HALO packet journey's hops.
 * - radioSignal (features/radio/signal.ts): carrier while waiting, the voice
 *   bed and data bleeps while Chip speaks, the squelch tail after.
 * - the HALO sim store (features/halo-sim/store.ts): packets and alerts in its
 *   snapshots, only while its clock runs (a command center is on screen).
 * - pointer and key events on the tower rows, palette items, radio
 *   questions and HALO scenario buttons: hover ticks and press clicks.
 */

export interface DirectorStats {
  contextState: AudioContextState | "interrupted";
  active: boolean;
  hidden: boolean;
  liveVoices: number;
  voicesStarted: number;
  voicesEnded: number;
  dropped: number;
  beds: { room: boolean; air: boolean; carrier: boolean; voice: boolean };
  played: Partial<Record<CueId, number>>;
}

export interface Director {
  readonly mixer: Mixer;
  activate(reason: "toggle" | "restore"): void;
  deactivate(): Promise<void>;
  setHidden(hidden: boolean): void;
  /** Play a cue through the same gates as the site (dev tools). */
  play(id: CueId, params?: CueParams): boolean;
  stats(): DirectorStats;
}

const LOOKAHEAD_S = 0.012;
const HALO_INDEX = CHAPTER_IDS.indexOf("halo");
// Each hop's cue plays as the packet sets off, except the pit wall chime: it
// plays as the packet lands, when the HALO screen wakes (HALO_SCREEN_WAKE in
// features/scene/screens/schedule.ts is the same moment).
const HOP_STARTS: readonly (readonly [Hop, number])[] = [
  ["espnow", WINDOWS.espnow[0]],
  ["lora", WINDOWS.lora[0]],
  ["handoff", WINDOWS.handoff[1] - 0.01],
];
const NEAR_HALO: readonly ChapterId[] = ["projects", "halo", "g2p"];

/** Header links and the Projects menu, palette items and the radio's suggested questions. */
const HOVER_SELECTOR = [
  ".kv-tower li > a",
  ".kv-tower li > button",
  '[role="dialog"] [role="option"]',
  'section[aria-labelledby="radio-title"] ul.grid > li > button',
].join(", ");
/** The same, plus the HALO command center's scenario buttons. */
const PRESS_SELECTOR = `${HOVER_SELECTOR}, .hc-scenarios button`;

type SignalModule = typeof import("@/features/radio/signal");
type SimModule = typeof import("@/features/halo-sim/store");
type RadioSignal = SignalModule["radioSignal"];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createDirector(ctx: AudioContext): Director {
  const mixer = createMixer(ctx);
  const room = new RoomTone(mixer);
  const air = new AirBed(mixer);
  const carrier = new RadioCarrier(mixer);
  const voiceBed = new RadioVoice(mixer);
  const throttle = new Throttle(COOLDOWN_MS);
  const live = new Set<Voice>();
  const played: Partial<Record<CueId, number>> = {};
  let started = 0;
  let ended = 0;
  let dropped = 0;

  let active = false;
  let hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
  let gentle = useSite.getState().reducedMotion;
  let generation = 0;
  let offs: (() => void)[] = [];
  let pendingBoot = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  // ---------------------------------------------------------------------
  // Playing

  function outputLatency(): number {
    const c = ctx as AudioContext & { outputLatency?: number };
    const l = c.outputLatency || c.baseLatency || 0.01;
    return Math.min(0.08, Math.max(0, l));
  }

  function fire(id: CueId, params: CueParams = {}, opts: { at?: number; force?: boolean; key?: string; gap?: number } = {}): boolean {
    if (!active || hidden) return false;
    // A context still waiting for a gesture would bank cues and play them all at once later.
    if (ctx.state !== "running" && !opts.force) return false;
    const now = performance.now();
    if (!opts.force && !throttle.take(opts.key ?? id, now, opts.gap)) return false;
    const def = CUES[id];
    if (live.size >= MAX_VOICES && (def.bus === "ui" || id === "radio-bleep")) {
      dropped += 1;
      return false;
    }
    const t = Math.max(ctx.currentTime + LOOKAHEAD_S, opts.at ?? 0);
    const p: CueParams = gentle ? { ...params, trimDb: (params.trimDb ?? 0) - 3 } : params;
    let self: Voice | null = null;
    const v = buildCue(mixer, id, t, p, () => {
      if (self) live.delete(self);
      ended += 1;
    });
    self = v;
    if (!v.isDisposed) live.add(v);
    started += 1;
    played[id] = (played[id] ?? 0) + 1;
    if (def.duck) duckFor(mixer, def.duck, Math.max(0.05, v.endTime - t), t);
    return true;
  }

  // ---------------------------------------------------------------------
  // Store events

  const lockIn = new ChapterLockIn(CHAPTER_IDS, null);
  let lockTimer: ReturnType<typeof setTimeout> | undefined;
  let landTimer: ReturnType<typeof setTimeout> | undefined;

  let homeAt = -Infinity;

  function onChapter(next: ChapterId, prev: ChapterId) {
    const now = performance.now();
    // arriving on the home page from another page is not a lap: re-lock silently
    lockIn.change(next, now - homeAt < 700 ? "boot" : prev, now);
    clearTimeout(lockTimer);
    lockTimer = setTimeout(() => {
      const cue = lockIn.poll(performance.now());
      if (cue) fire(cue);
    }, LOCK_IN_MS);
    if (NEAR_HALO.includes(next)) attachHalo();
  }

  function onAlerts(next: readonly SiteAlert[], prev: readonly SiteAlert[]) {
    if (next.length === 0) return;
    const seen = new Set(prev.map((a) => a.id));
    for (const a of next) if (!seen.has(a.id) && a.title.includes("CHIP")) fire("chip-detected");
  }

  function onChip(next: ChipState, prev: ChipState) {
    if (next === "fallen" && prev !== "fallen" && prev !== "recovering") {
      // Chip's engine sets "fallen" on the frame of the knock; its board meets
      // the desk CHIP_LAND_S later. Schedule on the audio clock so the knock
      // is heard as it lands.
      clearTimeout(landTimer);
      const at = ctx.currentTime + CHIP_LAND_S - outputLatency();
      landTimer = setTimeout(
        () => {
          if (useSite.getState().chipState === "fallen") fire("chip-land", {}, { at });
        },
        Math.max(0, CHIP_LAND_S - 0.1) * 1000,
      );
    }
    if (next === "recovering" && prev === "fallen") fire("chip-recover");
  }

  function onBootDone() {
    if (!pendingBoot) return;
    pendingBoot = false;
    fire("lights-on", {}, { force: true });
    room.fadeTo(1, 1.6, ctx.currentTime + 0.35);
  }

  // ---------------------------------------------------------------------
  // Palette: open and close, arrow keys, and the ping command's replies

  let pingObserver: MutationObserver | null = null;
  let pingTimer: ReturnType<typeof setTimeout> | undefined;

  function watchPing(tries = 0) {
    clearTimeout(pingTimer);
    const log = document.querySelector('[role="dialog"] [role="log"][aria-label="Command output"]');
    if (!log) {
      if (tries < 10) pingTimer = setTimeout(() => watchPing(tries + 1), 40);
      return;
    }
    pingObserver?.disconnect();
    pingObserver = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          // "64 bytes from kushal: icmp_seq=1 time=369.7 ms": one reply per LoRa airtime
          if (n.textContent?.startsWith("64 bytes from")) fire("lora-packet", {}, { key: "ping", gap: 200 });
        }
      }
    });
    pingObserver.observe(log, { childList: true });
  }

  function unwatchPing() {
    clearTimeout(pingTimer);
    pingObserver?.disconnect();
    pingObserver = null;
  }

  function onPalette(open: boolean) {
    fire(open ? "palette-open" : "palette-close");
    if (open) watchPing();
    else unwatchPing();
  }

  // ---------------------------------------------------------------------
  // Team radio

  let speech = 0;
  let lastDuck = 0;
  const bleeps = new BleepGate();

  function speechLoop(signal: RadioSignal) {
    cancelAnimationFrame(speech);
    let lastSample = 0;
    const frame = (now: number) => {
      speech = requestAnimationFrame(frame);
      if (now - lastSample < 15) return;
      lastSample = now;
      const a = signal.amplitude(performance.now());
      voiceBed.follow(a);
      const tone = bleeps.feed(a, now);
      if (tone) fire("radio-bleep", { tone });
      if (now - lastDuck > 400) {
        duckFor(mixer, 5, 0.6);
        lastDuck = now;
      }
    };
    speech = requestAnimationFrame(frame);
  }

  function stopSpeech() {
    cancelAnimationFrame(speech);
    speech = 0;
    bleeps.reset();
  }

  function onRadio(next: string, prev: string, signal: RadioSignal) {
    switch (next) {
      case "waiting":
        stopSpeech();
        voiceBed.stop(0.12);
        carrier.fadeTo(1, 0.3);
        break;
      case "speaking":
        carrier.stop(0.15);
        fire("radio-key");
        voiceBed.fadeTo(1, 0.06);
        speechLoop(signal);
        break;
      case "standby":
        stopSpeech();
        carrier.stop(0.2);
        if (prev === "speaking") {
          voiceBed.stop(0.1);
          // closing the panel mid-answer already played the squelch tail
          if (useSite.getState().radioOpen) fire("radio-tail");
        }
        break;
      case "down":
        stopSpeech();
        carrier.stop(0.1);
        voiceBed.stop(0.1);
        fire("radio-down");
        break;
    }
  }

  function attachRadio(gen: number) {
    void import("@/features/radio/signal").then(({ radioSignal }: SignalModule) => {
      if (gen !== generation || !active) return;
      let mode: string = radioSignal.mode;
      offs.push(
        radioSignal.subscribe(() => {
          const next = radioSignal.mode;
          if (next === mode) return;
          const prev = mode;
          mode = next;
          onRadio(next, prev, radioSignal);
        }),
      );
      if (mode === "waiting" || mode === "speaking") onRadio(mode, "standby", radioSignal);
    });
  }

  // ---------------------------------------------------------------------
  // HALO simulation

  let haloState: "off" | "loading" | "on" = "off";
  let motifAt = -Infinity;
  let motifPriority = 1;

  function chirpAllowed(): boolean {
    const s = useSite.getState();
    if (s.sceneMode === "home" || window.location.pathname === "/") {
      if (s.chapter !== "halo") return false;
      // the scroll-driven packet journey has its own sounds
      if (s.tier === "full" && inJourney(journey.progress, WINDOWS.espnow[0], WINDOWS.handoff[1])) return false;
    }
    return true;
  }

  function playMotif(req: MotifRequest) {
    const now = performance.now();
    const gap = now - motifAt;
    const cutIn = req.priority === 0 && motifPriority > 0 && gap >= MOTIF_P0_GAP_MS;
    if (gap < MOTIF_GAP_MS && !cutIn) return;
    if (fire(req.cue, { priority: req.priority })) {
      motifAt = now;
      motifPriority = req.priority;
    }
  }

  function attachHalo() {
    if (haloState !== "off" || !active) return;
    haloState = "loading";
    const gen = generation;
    void import("@/features/halo-sim/store").then((sim: SimModule) => {
      if (gen !== generation || !active) {
        haloState = "off";
        return;
      }
      haloState = "on";
      const alerts = new AlertTracker();
      const packets = new PacketTracker();
      const onSnap = (snap: unknown) => {
        if (!snap) return;
        const view = snap as SimView;
        // Always read, so nothing that happened while the clock was paused plays later.
        const req = alerts.ingest(view);
        const pk = packets.ingest(view);
        if (!sim.isClockRunning()) return;
        if (req) playMotif(req);
        if (pk.packets > 0 && chirpAllowed()) fire("lora-packet");
      };
      onSnap(sim.useHaloSim.getState().snapshot);
      offs.push(
        sim.useHaloSim.subscribe((s, p) => {
          if (s.snapshot !== p.snapshot) onSnap(s.snapshot);
        }),
      );
      offs.push(() => {
        haloState = "off";
      });
    });
  }

  // ---------------------------------------------------------------------
  // Camera air and the HALO packet journey (full tier, home rail)

  const follower = new CameraFollower();
  const journey = new JourneyTracker(HOP_STARTS);
  let raf = 0;
  let lastTick = 0;
  let wantAir = false;

  function updateTicker() {
    const s = useSite.getState();
    const home = s.tier === "full" && s.sceneMode === "home";
    wantAir = home && !s.reducedMotion;
    const need = active && !hidden && home;
    if (need && raf === 0) {
      lastTick = performance.now();
      raf = requestAnimationFrame(tick);
    } else if (!need && raf !== 0) {
      cancelAnimationFrame(raf);
      raf = 0;
      follower.reset();
      air.stop(0.2);
    }
    if (!wantAir && air.running) air.stop(0.2);
  }

  function tick(now: number) {
    raf = requestAnimationFrame(tick);
    const dt = (now - lastTick) / 1000;
    if (dt < 0.033) return;
    lastTick = now;
    const s = useSite.getState();
    const index = chapterIndex(s.chapter);
    if (wantAir) {
      const speed = follower.step(arcAt(railS(index, s.chapterProgress)), dt);
      air.set(airAmount(speed), now);
    }
    const inHalo = s.chapter === "halo";
    const hop = journey.step(inHalo, inHalo ? s.chapterProgress : index > HALO_INDEX ? 0.3 : 0, dt);
    if (hop) fire(HOP_CUE[hop]);
  }

  // ---------------------------------------------------------------------
  // Pointer and keys

  const gate = new HoverGate();
  let pressEl: Element | null = null;
  let pressAt = -Infinity;

  const closest = (t: EventTarget | null, sel: string): Element | null =>
    t instanceof Element ? t.closest(sel) : null;

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse") gate.move(e.clientX, e.clientY, e.timeStamp);
  };
  const onScroll = (e: Event) => gate.scroll(e.timeStamp);
  const onPointerOver = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    // A hover caused by content scrolling under a still pointer carries the
    // pointer's old position, so it does not count as movement.
    gate.move(e.clientX, e.clientY, e.timeStamp);
    const el = closest(e.target, HOVER_SELECTOR);
    if (!el) {
      gate.leave();
      return;
    }
    if (gate.enter(el, e.timeStamp)) fire("ui-hover");
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || e.pointerType !== "mouse") return;
    const el = closest(e.target, PRESS_SELECTOR);
    if (!el || (el as HTMLButtonElement).disabled) return;
    pressEl = el;
    pressAt = e.timeStamp;
    fire("ui-press");
  };
  const onClick = (e: MouseEvent) => {
    const el = closest(e.target, PRESS_SELECTOR);
    if (!el) return;
    // a mouse press already clicked on pointerdown; taps and keyboard activation click here
    if (el === pressEl && e.timeStamp - pressAt < 1500) return;
    fire("ui-press");
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!useSite.getState().paletteOpen || e.repeat) return;
    if (!closest(e.target, '[role="dialog"]')) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") fire("ui-hover");
    else if (e.key === "Enter") fire("ui-press");
  };

  function attachDom(): () => void {
    const passive = { passive: true, capture: true } as const;
    document.addEventListener("pointermove", onPointerMove, passive);
    document.addEventListener("pointerover", onPointerOver, passive);
    document.addEventListener("pointerdown", onPointerDown, passive);
    document.addEventListener("click", onClick, passive);
    document.addEventListener("keydown", onKeyDown, passive);
    document.addEventListener("scroll", onScroll, passive);
    document.addEventListener("wheel", onScroll, passive);
    return () => {
      document.removeEventListener("pointermove", onPointerMove, passive);
      document.removeEventListener("pointerover", onPointerOver, passive);
      document.removeEventListener("pointerdown", onPointerDown, passive);
      document.removeEventListener("click", onClick, passive);
      document.removeEventListener("keydown", onKeyDown, passive);
      document.removeEventListener("scroll", onScroll, passive);
      document.removeEventListener("wheel", onScroll, passive);
    };
  }

  // ---------------------------------------------------------------------
  // Lifecycle

  function subscribe() {
    const gen = ++generation;
    const start = useSite.getState();
    gentle = start.reducedMotion;
    lockIn.change(start.chapter, "boot", performance.now());
    offs.push(
      useSite.subscribe((s, p) => {
        if (s.sceneMode !== p.sceneMode && s.sceneMode === "home") homeAt = performance.now();
        if (s.chapter !== p.chapter) onChapter(s.chapter, p.chapter);
        if (s.radioOpen !== p.radioOpen) fire(s.radioOpen ? "squelch-open" : "squelch-close");
        if (s.paletteOpen !== p.paletteOpen) onPalette(s.paletteOpen);
        if (s.alerts !== p.alerts) onAlerts(s.alerts, p.alerts);
        if (s.chipState !== p.chipState) onChip(s.chipState, p.chipState);
        if (s.bootDone && !p.bootDone) onBootDone();
        if (s.reducedMotion !== p.reducedMotion) gentle = s.reducedMotion;
        if (s.tier !== p.tier || s.sceneMode !== p.sceneMode || s.reducedMotion !== p.reducedMotion) updateTicker();
      }),
    );
    offs.push(
      onAction((a) => {
        if (a.type === "startHaloScenario") attachHalo();
      }),
    );
    offs.push(attachDom());
    attachRadio(gen);
    if (start.paletteOpen) watchPing();
    if (NEAR_HALO.includes(start.chapter) || document.querySelector(".hc")) attachHalo();
    updateTicker();
  }

  function unsubscribe() {
    generation += 1;
    for (const off of offs) off();
    offs = [];
    clearTimeout(lockTimer);
    clearTimeout(landTimer);
    unwatchPing();
    stopSpeech();
    cancelAnimationFrame(raf);
    raf = 0;
    follower.reset();
    haloState = "off";
  }

  function releaseAll() {
    for (const v of [...live]) v.dispose();
    live.clear();
    room.kill();
    air.kill();
    carrier.kill();
    voiceBed.kill();
  }

  return {
    mixer,

    activate(reason) {
      if (active) return;
      active = true;
      hidden = document.visibilityState === "hidden";
      throttle.reset();
      rampGain(mixer.master.gain, ctx, 1, 0.3);
      subscribe();
      const boot = typeof window !== "undefined" && window.__kvBoot === "run" && !useSite.getState().bootDone;
      if (reason === "toggle") {
        fire("power-on", {}, { force: true });
        room.fadeTo(1, 1.8, ctx.currentTime + 0.25);
      } else if (boot) {
        // the first key or click of a visit with sound on skips the boot: light the garage with it
        pendingBoot = true;
      } else {
        room.fadeTo(1, 3);
      }
    },

    async deactivate() {
      if (!active) return;
      fire("power-off", {}, { force: true });
      active = false;
      pendingBoot = false;
      unsubscribe();
      room.stop(0.4);
      air.stop(0.15);
      carrier.stop(0.15);
      voiceBed.stop(0.15);
      await sleep(480);
      if (active) return;
      rampGain(mixer.master.gain, ctx, 0, 0.05);
      await sleep(90);
      if (active) return;
      releaseAll();
      try {
        await ctx.suspend();
      } catch {
        // closed
      }
    },

    setHidden(h) {
      hidden = h;
      clearTimeout(hideTimer);
      if (!active) return;
      updateTicker();
      if (h) {
        rampGain(mixer.master.gain, ctx, 0, 0.12);
        hideTimer = setTimeout(() => {
          if (!hidden || !active) return;
          for (const v of [...live]) v.dispose();
          air.kill();
          void ctx.suspend().catch(() => {});
        }, 180);
      } else {
        void ctx
          .resume()
          .catch(() => {})
          .then(() => {
            if (!hidden && active) rampGain(mixer.master.gain, ctx, 1, 0.5);
          });
      }
    },

    play(id, params) {
      return fire(id, params, { force: true });
    },

    stats() {
      return {
        contextState: ctx.state as DirectorStats["contextState"],
        active,
        hidden,
        liveVoices: live.size,
        voicesStarted: started,
        voicesEnded: ended,
        dropped,
        beds: { room: room.running, air: air.running, carrier: carrier.running, voice: voiceBed.running },
        played: { ...played },
      };
    },
  };
}

/** Every cue id, for dev tools. */
export const ALL_CUES = CUE_IDS;
