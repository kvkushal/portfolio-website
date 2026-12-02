"use client";

import { useSite, type ChipState } from "@/lib/store";
import {
  ALERT_FRAME,
  LED_COUNT,
  OPEN_CALM,
  composeFace,
  emptyFrame,
  rotateFrame,
  type Eyes,
  type FaceSpec,
  type Frame,
  type Viseme,
} from "./faces";
import {
  BODY_DEFAULTS,
  DEVICE_DEFAULTS,
  POINTER_G,
  createDeviceMeter,
  createFallDetector,
  createPointerMeter,
  knockBody,
  riseBody,
  stepBody,
  uprightBody,
  type BodyParams,
  type BodyState,
  type FallEvent,
  type FallSnapshot,
} from "./fall";
import {
  ANTENNA_PIVOT,
  ANTENNA_TIP,
  FACE_ANCHOR,
  PIVOT_LEFT,
  PIVOT_RIGHT,
  REST_ANGLE,
  TIP_ANGLE,
  VIEW_H,
  VIEW_W,
} from "./geometry";
import {
  IDLE_DURATION_MS,
  IDLE_KINDS,
  blinkCurve,
  bobCurve,
  createShuffleBag,
  leanCurve,
  nextBlinkDelay,
  nextIdleDelay,
  shimmerPhase,
  type IdleKind,
} from "./idle";
import { textToVisemes, visemeDuration, type VisemeCue, type VisemeOptions } from "./visemes";

/**
 * The runtime behind every live Chip. One engine per page owns the input
 * listeners, the frame loop, the fall detector and the store sync; each
 * rendered Chip registers a ChipView and gets its LEDs and body written
 * directly, so nothing here re-renders React.
 */

export type FallSide = "auto" | "left" | "right";

export interface ChipViewOptions {
  /** Detect falls and raise the site alert. The dock turns this on. */
  fall: boolean;
  /** Which way Chip falls. The dock sits at the right edge, so it falls left. */
  fallSide: FallSide;
}

export const PACKET_POOL = 3;

const SLEEP_AFTER_MS = 20_000;
const GAZE_HOLD_MS = 4500;
const PACKET_EVERY_MS = 760;
const PACKET_LIFE_MS = 900;
const NOMINAL_EVERY_MS = 5000;
const SELF_TEST_MS = 900;
const FALL_TITLE = "FALL DETECTED · CHIP";
const FALL_DETAIL = "impact, stillness, orientation change";

/** A rendered Chip. Chip.tsx passes its DOM nodes in through `refs`. */
export class ChipView {
  root: HTMLElement | null = null;
  body: HTMLElement | null = null;
  shadow: HTMLElement | null = null;
  antenna: SVGGElement | null = null;
  tx: SVGElement | null = null;
  readonly leds: (SVGElement | null)[] = Array.from({ length: LED_COUNT }, () => null);
  readonly packets: (SVGGElement | null)[] = Array.from({ length: PACKET_POOL }, () => null);
  options: ChipViewOptions = { fall: false, fallSide: "auto" };
  attention = false;

  // Written by the engine each frame.
  readonly gaze = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
  readonly frame: Frame = emptyFrame();
  readonly scratch: Frame = emptyFrame();
  readonly shown = new Float32Array(LED_COUNT).fill(-1);
  readonly box = { x: 0, y: 0, w: 0, h: 0 };
  leanSide: -1 | 1 = -1;
  lastBody = "";
  lastShadow = "";
  lastAntenna = "";
  lastTx = -1;
  readonly lastPacket: string[] = Array.from({ length: PACKET_POOL }, () => "");

  readonly refs = {
    root: (el: HTMLDivElement | null) => {
      this.root = el;
    },
    body: (el: HTMLDivElement | null) => {
      this.body = el;
      this.lastBody = "";
    },
    shadow: (el: HTMLDivElement | null) => {
      this.shadow = el;
      this.lastShadow = "";
    },
    antenna: (el: SVGGElement | null) => {
      this.antenna = el;
      this.lastAntenna = "";
    },
    tx: (el: SVGElement | null) => {
      this.tx = el;
      this.lastTx = -1;
    },
    led: Array.from({ length: LED_COUNT }, (_, i) => (el: SVGElement | null) => {
      this.leds[i] = el;
      this.shown[i] = -1;
    }),
    packet: Array.from({ length: PACKET_POOL }, (_, i) => (el: SVGGElement | null) => {
      this.packets[i] = el;
      this.lastPacket[i] = "";
    }),
  };

  configure(options: ChipViewOptions): void {
    this.options = options;
  }

  /** Hover or keyboard focus on this Chip: it looks up and pays attention. */
  setAttention(on: boolean): void {
    if (on === this.attention) return;
    this.attention = on;
    if (on) getChipEngine().noticeAttention();
  }

  /** A click on Chip while it is lying down helps it back up. */
  helpUp(): void {
    getChipEngine().helpUp();
  }
}

export type ChipCommand =
  | "sleep"
  | "wake"
  | "fall"
  | "getUp"
  | "alert"
  | "selfTest"
  | { idle: IdleKind };

export interface ChipDebug {
  mode: string;
  chipState: ChipState;
  reducedMotion: boolean;
  body: { phase: BodyState["phase"]; tilt: number };
  pointer: { speed: number; g: number; strokes: number; moving: boolean };
  detector: FallSnapshot;
  device: { on: boolean; g: number; tilt: number; detector: FallSnapshot };
  idle: IdleKind | null;
  lastIdle: IdleKind | null;
  quietMs: number;
  talkQueuedMs: number;
  log: readonly string[];
}

type PermissionCapable = { requestPermission?: () => Promise<"granted" | "denied" | "default"> };

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

/** Thinking: look up at the antenna while the scanner sweeps. */
const THINK_GAZE = { x: 1, y: -1 } as const;
/** Mouth cycle when the radio says "talking" without giving text. */
const GENERIC_TALK: readonly Viseme[] = ["a", "l", "e", "mbp", "o", "e", "l", "u", "a", "fv", "e", "rest"];

class ChipEngine {
  private views = new Set<ChipView>();
  private running = false;
  private raf = 0;
  private lastT = 0;
  private off: (() => void)[] = [];

  // Store mirrors
  private chipState: ChipState = "idle";
  private radioOpen = false;
  private reduced = false;

  // Input
  private pointer = { x: 0, y: 0, at: -Infinity, has: false, touch: false };
  private lastInputAt = 0;
  private scroll = { y: 0, at: -Infinity, dir: 0 as -1 | 0 | 1 };
  private meter = createPointerMeter();
  private device = createDeviceMeter();
  private deviceOn = false;
  private deviceGranted = false;
  private pointerDetector = createFallDetector();
  private deviceDetector = createFallDetector({ impactG: DEVICE_DEFAULTS.impactG });

  // Body
  private body: BodyState = uprightBody();
  private bodyParams: BodyParams = { ...BODY_DEFAULTS, alpha: TIP_ANGLE, rest: REST_ANGLE };
  private prevOmega = 0;
  private shakeGain = 0;
  private tippedAt = -Infinity;
  private landedAt = -Infinity;
  private faceTurn = 0;
  private fallAlertId: string | null = null;
  private raisingAlert = false;
  private fallSide: -1 | 1 = -1;

  // Expression
  private asleep = false;
  private sleepAt = 0;
  private wakeAt = -Infinity;
  private blinkAt = -Infinity;
  private blink2At = -Infinity;
  private nextBlinkAt = 0;
  private idle: { kind: IdleKind; at: number } | null = null;
  private nextIdleAt = 0;
  private bag = createShuffleBag(IDLE_KINDS);
  private flashAt = -Infinity;
  private flashes = 0;
  private wideUntil = -Infinity;
  private selfTestAt = -Infinity;
  private antenna = { a: 0, v: 0 };
  private packets: { at: number; angle: number }[] = [];
  private nextPacketAt = 0;
  private txUntil = -Infinity;
  private nominalAt = 0;
  private talk = { cues: [] as VisemeCue[], i: 0, at: 0, active: false, owned: false, endedAt: -Infinity };
  private attentionAt = -Infinity;
  private mode = "idle";
  private log: string[] = [];

  // Per-frame shared expression
  private spec: FaceSpec = {};
  private eyes: Eyes = { shape: "pill", x: 0, y: 0, open: OPEN_CALM };
  /** Eyes may follow the pointer, scroll and idle glances. */
  private follow = true;
  /** A fixed place to look (thinking: up at the antenna). Wins over `follow`. */
  private gazeLock: { x: number; y: number } | null = null;
  private motion = true;
  private shimmer: number | null = null;
  private bobY = 0;
  private lean = 0;

  attach(view: ChipView): () => void {
    this.views.add(view);
    if (!this.running) this.start();
    return () => {
      this.views.delete(view);
      if (this.views.size === 0) this.stop();
    };
  }

  // -------------------------------------------------------------------------
  // Public actions

  speak(text: string, options?: VisemeOptions): number {
    const cues = textToVisemes(text, options);
    if (!cues.length) return 0;
    const now = performance.now();
    if (this.talk.active) {
      this.talk.cues.push(...cues);
    } else {
      this.talk.cues = cues;
      this.talk.i = 0;
      this.talk.at = now;
      this.talk.active = true;
    }
    this.talk.owned = true;
    this.wake(now);
    if (useSite.getState().chipState !== "talking") useSite.getState().setChipState("talking");
    return visemeDuration(cues);
  }

  stopSpeaking(): void {
    this.talk.cues = [];
    this.talk.active = false;
    const owned = this.talk.owned;
    this.talk.owned = false;
    if (owned && useSite.getState().chipState === "talking") {
      useSite.getState().setChipState(this.radioOpen ? "attentive" : "idle");
    }
  }

  command(cmd: ChipCommand): void {
    const t = performance.now();
    if (typeof cmd === "object") {
      this.wakeQuietly(t);
      this.startIdle(cmd.idle, t);
      return;
    }
    switch (cmd) {
      case "sleep":
        this.asleep = true;
        this.sleepAt = t;
        this.lastInputAt = t - SLEEP_AFTER_MS;
        this.idle = null;
        break;
      case "wake":
        this.wake(t);
        break;
      case "fall":
        if (this.reduced) return;
        this.wakeQuietly(t);
        // Same path as a hard shake: knock it over and let the detector
        // watch for stillness and the orientation change.
        this.pointerDetector.step({ t, impact: 2, moving: false, shaking: false, tilt: 0 });
        this.note("impact (forced)");
        this.knock(this.pickSide(1), t);
        break;
      case "getUp":
        this.rise();
        break;
      case "alert":
        this.wakeQuietly(t);
        this.flash(t, 3);
        break;
      case "selfTest":
        if (!this.reduced) this.selfTestAt = t;
        break;
    }
  }

  noticeAttention(): void {
    const t = performance.now();
    this.input(t);
    if (t - this.attentionAt > 3000 && !this.reduced) {
      this.antenna.v += 120;
      this.blinkAt = t + 120;
    }
    this.attentionAt = t;
  }

  helpUp(): void {
    if (this.body.phase === "down" || this.body.phase === "tipping") this.rise();
  }

  async requestMotion(): Promise<"granted" | "denied" | "unsupported"> {
    if (typeof window === "undefined" || typeof DeviceMotionEvent === "undefined") return "unsupported";
    const motion = DeviceMotionEvent as unknown as PermissionCapable;
    try {
      if (typeof motion.requestPermission === "function") {
        // iOS: must run inside the click handler, before any other await.
        const result = await motion.requestPermission();
        if (result !== "granted") return "denied";
        const orientation =
          typeof DeviceOrientationEvent === "undefined"
            ? undefined
            : (DeviceOrientationEvent as unknown as PermissionCapable);
        if (orientation && typeof orientation.requestPermission === "function") {
          await orientation.requestPermission().catch(() => "denied");
        }
      }
    } catch {
      return "denied";
    }
    this.deviceGranted = true;
    this.enableDevice();
    return "granted";
  }

  debug(): ChipDebug {
    const t = performance.now();
    const r = this.meter.reading;
    return {
      mode: this.mode,
      chipState: this.chipState,
      reducedMotion: this.reduced,
      body: { phase: this.body.phase, tilt: (Math.abs(this.body.theta) * 180) / Math.PI },
      pointer: { speed: r.speed, g: r.g, strokes: r.strokes, moving: r.moving },
      detector: this.pointerDetector.snapshot,
      device: { on: this.deviceOn, g: this.device.reading.g, tilt: this.device.reading.tilt, detector: this.deviceDetector.snapshot },
      idle: this.idle?.kind ?? null,
      lastIdle: this.bag.last ?? null,
      quietMs: t - this.lastInputAt,
      talkQueuedMs: this.talk.active
        ? this.talk.cues.slice(this.talk.i).reduce((s, c) => s + c.ms, 0) - (t - this.talk.at)
        : 0,
      log: this.log,
    };
  }

  // -------------------------------------------------------------------------
  // Lifecycle

  private start() {
    if (typeof window === "undefined") return;
    this.running = true;
    const t = performance.now();
    this.lastT = t;
    this.lastInputAt = t;
    this.nextBlinkAt = t + 1800;
    this.nextIdleAt = t + 6000;
    this.nominalAt = t;

    const s = useSite.getState();
    this.chipState = s.chipState;
    this.radioOpen = s.radioOpen;
    this.reduced = s.reducedMotion;
    this.off.push(useSite.subscribe((state, prev) => this.onStore(state, prev)));

    const opts: AddEventListenerOptions = { passive: true };
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, fn, opts);
      this.off.push(() => window.removeEventListener(type, fn, opts));
    };
    on("pointermove", this.onPointerMove);
    on("pointerdown", this.onPointerDown);
    on("pointerout", this.onPointerOut);
    on("keydown", this.onKey);
    on("wheel", this.onWheel);
    on("scroll", this.onScroll);
    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      } else if (this.running && !this.raf) {
        this.lastT = performance.now();
        this.input(this.lastT);
        this.raf = requestAnimationFrame(this.tick);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.off.push(() => document.removeEventListener("visibilitychange", onVisibility));

    // Phones: listen to motion straight away where no permission is needed.
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const needsPermission =
      typeof DeviceMotionEvent !== "undefined" &&
      typeof (DeviceMotionEvent as unknown as PermissionCapable).requestPermission === "function";
    if ((coarse && typeof DeviceMotionEvent !== "undefined" && !needsPermission) || this.deviceGranted) this.enableDevice();

    this.raf = requestAnimationFrame(this.tick);
  }

  private stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const fn of this.off.splice(0)) fn();
    this.deviceOn = false;
  }

  private enableDevice() {
    if (this.deviceOn || typeof window === "undefined") return;
    this.deviceOn = true;
    const opts: AddEventListenerOptions = { passive: true };
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null || a.y == null || a.z == null) return;
      const r = e.rotationRate;
      const rate = r ? Math.hypot(r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0) : 0;
      this.device.pushMotion(a.x, a.y, a.z, e.timeStamp, rate);
    };
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      this.device.pushOrientation(e.beta, e.gamma, e.timeStamp);
    };
    window.addEventListener("devicemotion", onMotion, opts);
    window.addEventListener("deviceorientation", onOrientation, opts);
    this.off.push(() => {
      window.removeEventListener("devicemotion", onMotion, opts);
      window.removeEventListener("deviceorientation", onOrientation, opts);
    });
    this.note("motion sensors on");
  }

  // -------------------------------------------------------------------------
  // Input

  private input(t: number) {
    this.lastInputAt = t;
    if (this.asleep) this.wake(t);
  }

  private onPointerMove = (e: PointerEvent) => {
    const t = e.timeStamp;
    this.input(t);
    this.pointer.x = e.clientX;
    this.pointer.y = e.clientY;
    this.pointer.at = t;
    this.pointer.has = true;
    this.pointer.touch = e.pointerType === "touch";
    if (e.pointerType === "touch") return;
    const samples = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
    if (samples.length) for (const c of samples) this.meter.push(c.clientX, c.clientY, c.timeStamp);
    else this.meter.push(e.clientX, e.clientY, t);
  };

  private onPointerDown = (e: PointerEvent) => {
    this.input(e.timeStamp);
    this.pointer.x = e.clientX;
    this.pointer.y = e.clientY;
    this.pointer.at = e.timeStamp;
    this.pointer.has = true;
    this.pointer.touch = e.pointerType === "touch";
  };

  private onPointerOut = (e: PointerEvent) => {
    // Left the window: let the eyes come back to the middle.
    if (e.relatedTarget === null && e.pointerType !== "touch") this.pointer.at = Math.min(this.pointer.at, e.timeStamp - GAZE_HOLD_MS + 600);
  };

  private onKey = (e: KeyboardEvent) => this.input(e.timeStamp);
  private onWheel = (e: WheelEvent) => this.input(e.timeStamp);

  private onScroll = (e: Event) => {
    const y = window.scrollY;
    const dy = y - this.scroll.y;
    this.scroll.y = y;
    if (Math.abs(dy) < 2) return;
    this.input(e.timeStamp);
    this.scroll.at = e.timeStamp;
    this.scroll.dir = dy > 0 ? 1 : -1;
  };

  private onStore(
    s: ReturnType<typeof useSite.getState>,
    prev: ReturnType<typeof useSite.getState>,
  ) {
    const t = performance.now();
    this.chipState = s.chipState;
    if (s.chipState !== prev.chipState) {
      if (s.chipState === "thinking" || s.chipState === "talking") this.wake(t);
      if (prev.chipState === "talking" && s.chipState !== "talking") {
        // Someone else ended the answer: stop the mouth with it.
        this.talk.active = false;
        this.talk.owned = false;
      }
    }
    if (s.radioOpen !== prev.radioOpen) {
      this.radioOpen = s.radioOpen;
      this.input(t);
      if (s.radioOpen) {
        this.idle = null;
        this.blinkAt = t + 80;
        this.helpUp();
      }
    }
    if (s.reducedMotion !== prev.reducedMotion) {
      this.reduced = s.reducedMotion;
      if (this.reduced) {
        this.body = uprightBody();
        this.packets = [];
        this.idle = null;
        this.faceTurn = 0;
        this.pointerDetector.reset();
        this.deviceDetector.reset();
        if (this.fallAlertId) {
          useSite.getState().dismissAlert(this.fallAlertId);
          this.fallAlertId = null;
        }
      }
    }
    if (s.alerts !== prev.alerts) {
      const before = new Set(prev.alerts.map((a) => a.id));
      for (const a of s.alerts) {
        if (before.has(a.id)) continue;
        if (this.raisingAlert || a.id === this.fallAlertId) continue;
        // Another part of the site raised an alert: Chip notices.
        if (a.level === "P0") this.flash(t, 2);
        else if (a.level === "P1") this.wideUntil = t + 1100;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Behaviour

  private note(msg: string) {
    const stamp = new Date().toLocaleTimeString("en-GB", { hour12: false });
    this.log = [`${stamp}  ${msg}`, ...this.log].slice(0, 8);
  }

  private wake(t: number) {
    if (!this.asleep) return;
    this.asleep = false;
    this.wakeAt = t;
    this.nextIdleAt = Math.max(this.nextIdleAt, t + 4000);
  }

  /** Wake without the slow eye-opening, for forced commands. */
  private wakeQuietly(t: number) {
    this.lastInputAt = t;
    this.asleep = false;
  }

  private flash(t: number, times: number) {
    this.flashAt = t;
    this.flashes = times;
  }

  private startIdle(kind: IdleKind, t: number) {
    this.idle = { kind, at: t };
    if (kind === "doubleBlink") {
      this.blinkAt = t;
      this.blink2At = t + 260;
    }
    if (kind === "antennaTwitch" && !this.reduced) {
      this.antenna.v += 190;
      this.txUntil = t + 70;
    }
    if (kind === "lookAround") this.blink2At = t + 1950;
  }

  private fallEnabled(): boolean {
    for (const v of this.views) if (v.options.fall) return true;
    return false;
  }

  private pickSide(direction: -1 | 1): -1 | 1 {
    for (const v of this.views) {
      if (v.options.fallSide === "left") return -1;
      if (v.options.fallSide === "right") return 1;
    }
    // Inertia: the table moved one way, Chip goes the other.
    return direction === 1 ? -1 : 1;
  }

  private knock(side: -1 | 1, t: number) {
    if (this.body.phase !== "upright") return;
    this.body = knockBody(this.body, side, this.bodyParams);
    this.fallSide = side;
    this.tippedAt = t;
    this.idle = null;
    this.antenna.v += side * -160;
    this.note(`knocked over (${side < 0 ? "left" : "right"})`);
  }

  private rise() {
    if (this.body.phase !== "down" && this.body.phase !== "tipping") return;
    this.body = riseBody(this.body);
    this.faceTurn = 0;
    this.device.clearReference();
    // Back on its feet for whatever reason: both detectors start over.
    this.pointerDetector.reset();
    this.deviceDetector.reset();
    if (this.fallAlertId) {
      useSite.getState().dismissAlert(this.fallAlertId);
      this.fallAlertId = null;
    }
    this.note("getting up");
  }

  private onFallEvent(e: FallEvent, source: "pointer" | "device", t: number) {
    switch (e.type) {
      case "impact":
        this.note(`${source}: impact ${e.g.toFixed(1)} g`);
        break;
      case "stillness":
        this.note(`${source}: still for 1 s`);
        break;
      case "orientation":
        this.note(`${source}: orientation changed ${Math.round(e.tilt)}°`);
        if (source === "pointer") this.faceTurn = this.body.theta < 0 ? 1 : -1;
        break;
      case "confirmed": {
        if (source === "device") this.knock(this.pickSide(1), t);
        this.note(`${source}: fall confirmed`);
        this.flash(t, 3);
        if (!this.fallAlertId) {
          this.raisingAlert = true;
          try {
            this.fallAlertId = useSite.getState().raiseAlert({ level: "P0", title: FALL_TITLE, detail: FALL_DETAIL });
          } finally {
            this.raisingAlert = false;
          }
        }
        break;
      }
      case "rejected":
        this.note(`${source}: rejected (${e.reason === "orientation" ? "still upright, an ordinary knock" : "kept moving"})`);
        break;
      case "cleared":
        this.note(`${source}: moving again for 2 s`);
        this.rise();
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Frame loop

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    // Asleep and still, nothing moves faster than the zZ scroll: run at
    // about 15 fps so a page left open costs next to nothing.
    if (this.asleep && this.body.phase === "upright" && now - this.lastT < 66) return;
    const dt = clamp(now - this.lastT, 0, 50) / 1000;
    this.lastT = now;
    this.update(now, dt);
    // Read every layout box first, then write, so the frame lays out once.
    for (const view of this.views) this.measure(view);
    for (const view of this.views) this.render(view, now, dt);
  };

  private update(t: number, dt: number) {
    const motion = !this.reduced;
    const fallOn = motion && this.fallEnabled() && !this.radioOpen;

    // Physics and detection.
    const r = this.meter.tick(t);
    if (motion) {
      if (fallOn && r.hardShake && this.body.phase === "upright") this.knock(this.pickSide(r.direction), t);
      // Only a shake rocks Chip; ordinary movement, however fast, does not.
      this.shakeGain += (r.shake - this.shakeGain) * (1 - Math.exp(-dt / 0.15));
      const groundG = fallOn && !this.pointer.touch ? clamp(r.ax / POINTER_G, -3, 3) * this.shakeGain : 0;
      const step = stepBody(this.body, dt, groundG, this.bodyParams);
      this.body = step.state;
      if (step.landed && this.landedAt < this.tippedAt) {
        this.landedAt = t;
        this.antenna.v += this.fallSide * 220;
      }
      if (step.settled && this.faceTurn === 0 && this.fallAlertId) this.faceTurn = this.body.theta < 0 ? 1 : -1;
      if (step.stood) this.blinkAt = t + 150;
    }
    if (fallOn) {
      const tilt = (Math.abs(this.body.theta) * 180) / Math.PI;
      for (const e of this.pointerDetector.step({ t, impact: r.impact, moving: r.moving, shaking: r.shaking, tilt })) {
        this.onFallEvent(e, "pointer", t);
      }
      if (this.deviceOn) {
        const d = this.device.tick(t);
        for (const e of this.deviceDetector.step({ t, impact: d.impact, moving: d.moving, shaking: d.shaking, tilt: d.tilt })) {
          this.onFallEvent(e, "device", t);
        }
      }
    }

    // Antenna: a stiff spring that lags behind the body's rocking.
    const bodyAccel = dt > 0 ? (this.body.omega - this.prevOmega) / dt : 0;
    this.prevOmega = this.body.omega;
    if (motion) {
      const k = 300;
      const c = 4.6;
      const acc = -k * this.antenna.a - c * this.antenna.v - clamp(bodyAccel, -400, 400) * 3;
      this.antenna.v += acc * dt;
      this.antenna.a = clamp(this.antenna.a + this.antenna.v * dt, -24, 24);
    } else {
      this.antenna.a = 0;
      this.antenna.v = 0;
    }

    // Sleep.
    const busy = this.chipState === "thinking" || this.chipState === "talking";
    const attending = this.anyAttention() || this.radioOpen;
    if (!this.asleep && !busy && !attending && this.body.phase === "upright" && t - this.lastInputAt > SLEEP_AFTER_MS) {
      this.asleep = true;
      this.sleepAt = t;
      this.idle = null;
      this.note("asleep after 20 s without input");
    }
    if (this.asleep && (busy || attending)) this.wake(t);

    // Blinks.
    if (t >= this.nextBlinkAt) {
      if (!this.asleep) {
        this.blinkAt = t;
        if (Math.random() < 0.12) this.blink2At = t + 250;
      }
      this.nextBlinkAt = t + nextBlinkDelay();
    }
    if (this.blink2At <= t && this.blink2At > this.blinkAt) this.blinkAt = this.blink2At;

    // Idles.
    if (this.idle && t - this.idle.at > IDLE_DURATION_MS[this.idle.kind]) this.idle = null;
    const settled =
      motion &&
      !this.asleep &&
      !busy &&
      !attending &&
      this.body.phase === "upright" &&
      t - this.pointer.at > 1500 &&
      t - this.wakeAt > 2500;
    if (!this.idle && settled && t >= this.nextIdleAt) {
      const kind = this.bag.next();
      if (kind) {
        this.startIdle(kind, t);
        this.nextIdleAt = t + IDLE_DURATION_MS[kind] + nextIdleDelay();
      }
    } else if (!settled && !this.idle) {
      this.nextIdleAt = Math.max(this.nextIdleAt, t + 3500);
    }

    // Packets while thinking; a nominal blink of the TX LED while asleep,
    // like the arm strap waking its radio for a send every 5 s.
    if (this.chipState === "thinking" && motion) {
      if (t >= this.nextPacketAt) {
        this.packets.push({ at: t, angle: -96 - Math.random() * 22 });
        this.nextPacketAt = t + PACKET_EVERY_MS;
        this.txUntil = t + 70;
      }
    } else {
      this.nextPacketAt = Math.max(this.nextPacketAt, t + 120);
    }
    if (this.packets.length && t - this.packets[0].at >= PACKET_LIFE_MS) {
      this.packets = this.packets.filter((p) => t - p.at < PACKET_LIFE_MS);
    }
    if (this.asleep && t - this.nominalAt >= NOMINAL_EVERY_MS) {
      this.nominalAt = t;
      this.txUntil = t + 60;
    }

    // Talking.
    let viseme: Viseme = "rest";
    if (this.chipState === "talking") {
      if (this.talk.active) {
        let cue = this.talk.cues[this.talk.i];
        while (cue && t - this.talk.at >= cue.ms) {
          this.talk.at += cue.ms;
          this.talk.i += 1;
          cue = this.talk.cues[this.talk.i];
        }
        if (cue) viseme = cue.viseme;
        else {
          this.talk.active = false;
          this.talk.endedAt = t;
        }
      } else if (this.talk.owned) {
        if (t - this.talk.endedAt > 350) {
          this.talk.owned = false;
          useSite.getState().setChipState(this.radioOpen ? "attentive" : "idle");
        }
      } else {
        viseme = GENERIC_TALK[Math.floor(t / 115) % GENERIC_TALK.length];
      }
      if (!motion) viseme = "e";
    }

    this.compose(t, viseme, motion);
    this.syncStore();
  }

  private anyAttention(): boolean {
    for (const v of this.views) if (v.attention) return true;
    return false;
  }

  private blinkOpen(t: number): number {
    return blinkCurve(t - this.blinkAt);
  }

  /** Decide the shared face for this frame. Gaze is added per view in render(). */
  private compose(t: number, viseme: Viseme, motion: boolean) {
    const spec: FaceSpec = {};
    const eyes = this.eyes;
    eyes.shape = "pill";
    eyes.x = 0;
    eyes.y = 0;
    eyes.open = OPEN_CALM * this.blinkOpen(t);
    eyes.phase = 0;
    eyes.skew = 0;
    eyes.level = 1;
    spec.eyes = eyes;
    spec.mouth = "rest";
    this.motion = motion;
    this.follow = motion;
    this.gazeLock = null;
    this.shimmer = null;
    this.bobY = 0;
    this.lean = 0;

    const flashing = this.flashes > 0 && t - this.flashAt < this.flashes * 380;
    const flashOn = flashing && (t - this.flashAt) % 380 < 230;
    const phase = this.body.phase;

    if (t - this.selfTestAt < SELF_TEST_MS) {
      // Power-on test: rows light top to bottom, all on, then the face.
      this.mode = "self-test";
      const k = t - this.selfTestAt;
      const rows = k < 420 ? Math.floor(k / 52) + 1 : k < 600 ? 8 : 0;
      const frame = emptyFrame();
      for (let i = 0; i < rows * 8 && i < LED_COUNT; i++) frame[i] = 1;
      if (k >= 600) {
        spec.level = easeOut((k - 600) / 300);
      } else {
        spec.eyes = null;
        spec.mouth = null;
        spec.overlay = frame;
      }
      this.follow = false;
    } else if (phase === "tipping") {
      this.mode = "falling";
      eyes.open = 1;
      spec.mouth = "o";
      this.follow = false;
    } else if (phase === "down") {
      this.mode = "down";
      const since = t - this.landedAt;
      if (flashing) {
        spec.eyes = null;
        spec.mouth = null;
        spec.overlay = flashOn ? ALERT_FRAME : null;
      } else if (since < 1700 && motion) {
        eyes.shape = "ring";
        eyes.phase = since / 520;
        spec.mouth = "wavy";
      } else {
        eyes.shape = "line";
        eyes.skew = -1;
        eyes.level = 0.8;
        spec.mouth = "flat";
      }
      this.follow = false;
    } else if (phase === "rising") {
      this.mode = "getting up";
      eyes.open = 1;
      this.follow = false;
    } else if (flashing) {
      this.mode = "alert";
      spec.eyes = null;
      spec.mouth = null;
      spec.overlay = flashOn ? ALERT_FRAME : null;
      this.follow = false;
    } else if (this.asleep) {
      this.mode = "sleeping";
      const k = t - this.sleepAt;
      const droop = motion ? easeOut(k / 1300) : 1;
      eyes.open = lerp(OPEN_CALM, 0, droop);
      eyes.y = lerp(0, 2, droop);
      eyes.level = lerp(1, 0.85, droop);
      spec.mouth = droop < 0.6 ? "rest" : null;
      spec.mouthLevel = 1 - droop;
      spec.level = lerp(1, 0.55, droop);
      if (k > 1400 || !motion) {
        spec.sleep = motion ? Math.floor((k - 1400) / 230) : 0;
        spec.sleepLevel = motion ? Math.min(0.9, (k - 1400) / 600) : 0.9;
      }
      this.follow = false;
    } else if (this.chipState === "thinking") {
      this.mode = "thinking";
      this.gazeLock = THINK_GAZE;
      spec.mouth = null;
      const period = 1200;
      const p = (t % period) / period;
      const x = motion ? (p < 0.5 ? p * 2 : 2 - p * 2) : 0.5;
      spec.scan = { x: 0.5 - 0.5 * Math.cos(Math.PI * x), dir: p < 0.5 ? 1 : -1 };
      this.follow = false;
    } else if (this.chipState === "talking") {
      this.mode = "talking";
      spec.mouth = viseme;
    } else {
      this.mode = this.radioOpen || this.anyAttention() ? "attentive" : "idle";
      if (t - this.wakeAt < 900) {
        // Waking: eyes open slowly, a little wide, then settle.
        const k = t - this.wakeAt;
        this.mode = "waking";
        const open = k < 260 ? lerp(0, 1, k / 260) : k < 600 ? 1 : lerp(1, OPEN_CALM, (k - 600) / 300);
        eyes.open = open * this.blinkOpen(t);
        spec.level = lerp(0.55, 1, k / 300);
      } else if (this.mode === "attentive" || t < this.wideUntil) {
        eyes.open = 1 * this.blinkOpen(t);
      }
      const idle = this.idle;
      if (idle) {
        const k = t - idle.at;
        this.mode = `idle: ${idle.kind}`;
        switch (idle.kind) {
          case "content":
            eyes.shape = "soft";
            spec.mouth = "smile";
            break;
          case "shimmer":
            this.shimmer = shimmerPhase(k);
            break;
          case "bob":
            this.bobY = bobCurve(k);
            break;
          case "lean":
            this.lean = leanCurve(k);
            break;
          default:
            break;
        }
      }
    }
    if (this.mode === "talking" || this.mode === "idle" || this.mode === "attentive" || this.mode.startsWith("idle:")) {
      // Settle any leftover display rotation.
      this.faceTurn = 0;
    }
    this.spec = spec;
  }

  private syncStore() {
    if (this.chipState === "thinking" || this.chipState === "talking") return;
    let next: ChipState = "idle";
    const phase = this.body.phase;
    if (phase === "tipping" || phase === "down") next = "fallen";
    else if (phase === "rising") next = "recovering";
    else if (this.asleep) next = "sleeping";
    else if (this.radioOpen || this.anyAttention()) next = "attentive";
    if (next !== this.chipState) useSite.getState().setChipState(next);
  }

  // -------------------------------------------------------------------------
  // Per-view rendering

  private gazeTarget(view: ChipView, t: number): { x: number; y: number } {
    if (this.gazeLock) return this.gazeLock;
    if (!this.follow) return { x: 0, y: 0 };
    const idle = this.idle;
    if (idle) {
      const k = t - idle.at;
      if (idle.kind === "lookAround") {
        if (k < 820) return { x: -1, y: 0 };
        if (k < 1700) return { x: 1, y: 0 };
        return { x: 0, y: 0 };
      }
      if (idle.kind === "antennaTwitch" && k < 760) return THINK_GAZE;
      if (idle.kind === "glancePage" && k > 120 && k < 1500) {
        return this.quantize(view, window.innerWidth / 2, window.innerHeight * 0.4);
      }
    }
    const pointerFresh = this.pointer.has && t - this.pointer.at < GAZE_HOLD_MS;
    if (t - this.scroll.at < 450 && t - this.pointer.at > 300) return { x: 0, y: this.scroll.dir };
    if (pointerFresh) return this.quantize(view, this.pointer.x, this.pointer.y);
    return { x: 0, y: 0 };
  }

  /** 8-way gaze towards a screen point, with hysteresis so it does not flicker. */
  private quantize(view: ChipView, px: number, py: number): { x: number; y: number } {
    const b = view.box;
    const cx = b.x + b.w * FACE_ANCHOR.x;
    const cy = b.y + b.h * FACE_ANCHOR.y;
    const dx = px - cx;
    const dy = py - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < b.w * 0.45) return { x: 0, y: 0 };
    const nx = dx / dist;
    const ny = dy / dist;
    const pick = (n: number, prev: number) => {
      const enter = 0.42;
      const stay = 0.3;
      if (prev !== 0 && Math.sign(n) === prev && Math.abs(n) > stay) return prev;
      return n > enter ? 1 : n < -enter ? -1 : 0;
    };
    return { x: pick(nx, view.gaze.tx), y: pick(ny, view.gaze.ty) };
  }

  private measure(view: ChipView) {
    const rect = view.root?.getBoundingClientRect();
    view.box.x = rect?.left ?? 0;
    view.box.y = rect?.top ?? 0;
    view.box.w = rect?.width ?? 0;
    view.box.h = rect?.height ?? 0;
  }

  private render(view: ChipView, t: number, dt: number) {
    if (!view.root || view.box.w === 0) return;

    // Gaze: a quick critically damped spring towards a whole-LED target.
    const target = this.gazeTarget(view, t);
    if (target.x !== view.gaze.tx || target.y !== view.gaze.ty) {
      const jump = Math.abs(target.x - view.gaze.tx) + Math.abs(target.y - view.gaze.ty);
      // Big eye movements often come with a blink.
      if (jump >= 2 && Math.random() < 0.35 && t - this.blinkAt > 600) this.blinkAt = t + 30;
      view.gaze.tx = target.x;
      view.gaze.ty = target.y;
    }
    if (this.motion) {
      // Eyes slide between whole LEDs; the in-between frames light two
      // neighbouring LEDs partly, which reads as movement on a matrix.
      const w = 32;
      const h = Math.min(dt, 1 / 30);
      for (const axis of ["x", "y"] as const) {
        const v = axis === "x" ? "vx" : "vy";
        const tgt = axis === "x" ? view.gaze.tx : view.gaze.ty;
        const acc = w * w * (tgt - view.gaze[axis]) - 2 * w * view.gaze[v];
        view.gaze[v] += acc * h;
        view.gaze[axis] += view.gaze[v] * h;
        if (Math.abs(tgt - view.gaze[axis]) < 0.02 && Math.abs(view.gaze[v]) < 0.05) {
          view.gaze[axis] = tgt;
          view.gaze[v] = 0;
        }
      }
    } else {
      view.gaze.x = view.gaze.tx;
      view.gaze.y = view.gaze.ty;
      view.gaze.vx = view.gaze.vy = 0;
    }
    if (this.pointer.has) {
      const cx = view.box.x + view.box.w / 2;
      view.leanSide = this.pointer.x < cx ? -1 : 1;
    }

    // Face.
    const spec = this.spec;
    if (spec.eyes) {
      const base = spec.eyes;
      const eyes: Eyes = {
        ...base,
        x: base.x + view.gaze.x,
        y: base.y + view.gaze.y,
      };
      composeFace({ ...spec, eyes }, view.scratch);
    } else {
      composeFace(spec, view.scratch);
    }
    if (this.shimmer !== null) applyShimmer(view.scratch, this.shimmer);
    const frame = this.faceTurn ? rotateFrame(view.scratch, this.faceTurn, view.frame) : view.frame;
    if (!this.faceTurn) frame.set(view.scratch);
    for (let i = 0; i < LED_COUNT; i++) {
      const v = Math.round(frame[i] * 100) / 100;
      if (v !== view.shown[i]) {
        view.shown[i] = v;
        const el = view.leds[i];
        if (el) el.style.opacity = String(v);
      }
    }

    // Body: rock about the foot on the side it leans to, lean about the
    // middle of the feet, then the bob.
    const scale = view.box.h / VIEW_H;
    const theta = this.body.theta;
    const pivot = theta < 0 ? PIVOT_LEFT : PIVOT_RIGHT;
    const leanRad = ((this.lean * 2.6 * Math.PI) / 180) * view.leanSide;
    const bob = this.bobY;
    let css = "none";
    if (theta !== 0 || leanRad !== 0 || bob !== 0) {
      const m = multiply(rotateAbout(theta, pivot.x, pivot.y), rotateAbout(leanRad, VIEW_W / 2, VIEW_H));
      css = `matrix(${f4(m[0])},${f4(m[1])},${f4(m[2])},${f4(m[3])},${f2((m[4] + m[2] * bob) * scale)},${f2((m[5] + m[3] * bob) * scale)})`;
    }
    if (view.body && css !== view.lastBody) {
      view.lastBody = css;
      view.body.style.transform = css;
    }

    // Floor shadow follows the footprint when Chip lies down.
    if (view.shadow) {
      const lying = clamp(Math.abs(theta) / REST_ANGLE, 0, 1);
      const side = theta < 0 ? -1 : 1;
      const shift = side * lying * 0.55 * VIEW_H * scale;
      const css2 = `translateX(${f2(shift)}px) scaleX(${f4(1 + lying * 0.65)})`;
      const opacity = f2(1 + bob * 0.12);
      const key = css2 + opacity;
      if (key !== view.lastShadow) {
        view.lastShadow = key;
        view.shadow.style.transform = css2;
        view.shadow.style.opacity = opacity;
      }
    }

    // Antenna wobble.
    if (view.antenna) {
      const a = `rotate(${f2(this.antenna.a)} ${ANTENNA_PIVOT.x} ${ANTENNA_PIVOT.y})`;
      if (a !== view.lastAntenna) {
        view.lastAntenna = a;
        view.antenna.setAttribute("transform", a);
      }
    }

    // TX LED.
    const tx = t < this.txUntil || (this.chipState === "thinking" && this.reduced) ? 1 : 0;
    if (view.tx && tx !== view.lastTx) {
      view.lastTx = tx;
      view.tx.style.opacity = String(tx);
    }

    // Packets leaving the antenna.
    for (let i = 0; i < PACKET_POOL; i++) {
      const el = view.packets[i];
      if (!el) continue;
      const p = this.packets[i];
      let key = "";
      let transform = "";
      let opacity = "0";
      if (p) {
        const k = (t - p.at) / PACKET_LIFE_MS;
        const d = 3 + 19 * easeOut(k);
        const rad = (p.angle * Math.PI) / 180;
        const x = ANTENNA_TIP.x + Math.cos(rad) * d;
        const y = ANTENNA_TIP.y + Math.sin(rad) * d;
        const s = 1 - 0.3 * k;
        transform = `translate(${f2(x)} ${f2(y)}) rotate(${f2(p.angle + 90)}) scale(${f2(s)})`;
        opacity = f2(k < 0.12 ? k / 0.12 : k > 0.6 ? (1 - k) / 0.4 : 1);
        key = transform + opacity;
      }
      if (key !== view.lastPacket[i]) {
        view.lastPacket[i] = key;
        if (transform) el.setAttribute("transform", transform);
        el.style.opacity = opacity;
      }
    }
  }
}

/** A glint passing diagonally over the LEDs: lit ones brighten, dark ones catch a little light. */
function applyShimmer(frame: Frame, phase: number) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const s = (c + r * 0.6) / 11.2;
      const d = (s - phase) / 0.11;
      const boost = Math.exp(-d * d);
      const i = r * 8 + c;
      const v = frame[i];
      frame[i] = Math.min(1, v + boost * (v > 0.05 ? 0.35 : 0.07));
    }
  }
}

type Mat = [number, number, number, number, number, number];

function rotateAbout(rad: number, px: number, py: number): Mat {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [c, s, -s, c, px - c * px + s * py, py - s * px - c * py];
}

function multiply(a: Mat, b: Mat): Mat {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

const f2 = (x: number) => (Math.round(x * 100) / 100).toString();
const f4 = (x: number) => (Math.round(x * 10000) / 10000).toString();

let engine: ChipEngine | null = null;

export function getChipEngine(): ChipEngine {
  engine ??= new ChipEngine();
  return engine;
}

/** Register a rendered Chip; returns the cleanup. */
export function attachChipView(view: ChipView): () => void {
  return getChipEngine().attach(view);
}
