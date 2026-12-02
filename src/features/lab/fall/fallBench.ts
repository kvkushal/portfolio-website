"use client";

import { crisp, fitCanvas, readPalette, type Palette } from "../ui/canvas";
import { fmt } from "../ui/format";
import { FALL, FallDetector, GRAVITY, MotionTracker, type Evidence, type FallEvent, type FallSnapshot } from "./detector";
import { buildScenario, type ImuSample, type Scenario, type ScenarioId } from "./scenarios";
import { STRAP, StrapSim } from "./strap";

/**
 * Runs the fall tool outside React: the strap physics (or a replay of HALO's
 * test data, or a phone's motion sensors) feeds the ported detector at the
 * IMU rate; the canvas trace and the stage lamps are written directly.
 */

export const TRACE_MS = 8000;
/** Width of the virtual bench in metres; its height follows the element's aspect. */
export const BENCH_WIDTH_M = 0.6;
/** The Drop button lifts the strap this high (lowest point above the bench). */
export const DROP_HEIGHT_M = 0.25;
const Y_MAX_G = 6;
/** How long a reject or cancel stays on the lamps before they reset. */
const VERDICT_HOLD_MS = 5000;

export type Source = "strap" | "phone";

export interface FallUi {
  strap: HTMLElement | null;
  shadow: HTMLElement | null;
  lamps: (HTMLElement | null)[];
  values: (HTMLElement | null)[];
  stillBar: HTMLElement | null;
  verdict: HTMLElement | null;
  detail: HTMLElement | null;
  latch: HTMLElement | null;
  latchHold: HTMLElement | null;
  latchMove: HTMLElement | null;
  live: HTMLElement | null;
  peak: HTMLElement | null;
  replay: HTMLElement | null;
}

type Verdict =
  | { kind: "watching" }
  | { kind: "triggered" }
  | { kind: "confirmed"; at: number; evidence: Evidence[] }
  | { kind: "rejected"; at: number }
  | { kind: "cancelled"; at: number }
  | { kind: "cleared"; at: number };

interface Frozen {
  snap: FallSnapshot;
  until: number;
}

export class FallBench {
  readonly sim: StrapSim;
  private detector = new FallDetector();
  private tracker = new MotionTracker();
  source: Source = "strap";
  private times = new Float64Array(1200);
  private mags = new Float32Array(1200);
  private head = 0;
  private count = 0;
  /** Clock of the latest sample (ms), in the current source's time base. */
  private now = 0;
  private verdict: Verdict = { kind: "watching" };
  private frozen: Frozen | null = null;
  private marks: { t: number; kind: "trigger" | "confirm" | "reject" | "cancel" }[] = [];
  private stillFrom: number | null = null;
  private replay: { s: Scenario; startMs: number; next: number; t0: number } | null = null;
  private scripted: { phase: "lift" | "hold"; until: number; from: [number, number]; to: [number, number]; startMs: number } | null = null;
  private pal: Palette | null = null;
  private lastText = new Map<HTMLElement, string>();
  private lastTriggeredSnap: FallSnapshot | null = null;
  private clockOffset = 0;
  scale = 600;
  ui: FallUi;
  onReplayEnd: (() => void) | null = null;

  constructor(ui: FallUi, widthM = BENCH_WIDTH_M, heightM = 0.4) {
    this.ui = ui;
    this.sim = new StrapSim(widthM, heightM);
  }

  /** Bench size in CSS px; the bench is always BENCH_WIDTH_M wide. */
  resizeBench(wPx: number, hPx: number): void {
    this.scale = wPx / BENCH_WIDTH_M;
    this.sim.resize(BENCH_WIDTH_M, hPx / this.scale);
  }

  setSource(source: Source): void {
    this.source = source;
    this.replay = null;
    this.resetDetector();
    this.count = 0;
    this.sim.place();
  }

  resetDetector(): void {
    this.detector.reset();
    this.tracker.reset(this.now);
    this.verdict = { kind: "watching" };
    this.frozen = null;
    this.marks = [];
    this.stillFrom = null;
  }

  get replaying(): ScenarioId | null {
    return this.replay?.s.id ?? null;
  }

  startReplay(id: ScenarioId): void {
    const s = buildScenario(id);
    this.resetDetector();
    this.scripted = null;
    this.sim.release();
    this.replay = { s, startMs: performance.now(), next: 0, t0: this.now + 10 };
  }

  /** Lift the strap to DROP_HEIGHT_M at a slant, hold it still, then let go. */
  drop(): void {
    if (this.source !== "strap" || this.replay) return;
    const sim = this.sim;
    sim.place(sim.x);
    sim.startGrab(sim.x, sim.y, (sim.x > sim.widthM / 2 ? -1 : 1) * 0.8);
    // Centre height that puts the strap's lowest corner DROP_HEIGHT_M above the bench.
    const lowest = Math.sin(0.8) * (STRAP.LENGTH / 2) + Math.cos(0.8) * (STRAP.THICKNESS / 2);
    const top = Math.min(DROP_HEIGHT_M + lowest, sim.heightM - STRAP.LENGTH / 2 - 0.01);
    this.scripted = { phase: "lift", until: 0, from: [sim.x, sim.y], to: [sim.widthM * 0.5, top], startMs: performance.now() };
  }

  /** One sample from any source. a in m/s^2, gyro in rad/s, t in ms. */
  feed(s: ImuSample): void {
    this.now = s.t;
    this.tracker.update(s.ax, s.ay, s.az, s.gx, s.gy, s.gz, s.t);
    const events = this.detector.update(s.ax, s.ay, s.az, this.tracker.gyroMag, this.tracker.activityMg, s.t);
    for (const e of events) this.onEvent(e, s.t);
    const k = this.head;
    this.times[k] = s.t;
    this.mags[k] = Math.hypot(s.ax, s.ay, s.az) / GRAVITY;
    this.head = (k + 1) % this.times.length;
    this.count = Math.min(this.count + 1, this.times.length);
  }

  private onEvent(e: FallEvent, t: number): void {
    const snap = this.detector.snapshot();
    switch (e) {
      case "trigger":
        this.verdict = { kind: "triggered" };
        this.frozen = null;
        this.marks.push({ t, kind: "trigger" });
        this.say(snap.triggerKind === "impact" ? `Impact, ${fmt(snap.triggerG, 1)} g. Waiting for stillness.` : "Free fall. Waiting for stillness.");
        break;
      case "confirm":
        this.verdict = { kind: "confirmed", at: t, evidence: snap.evidence };
        this.marks.push({ t, kind: "confirm" });
        this.say("Fall confirmed. Priority P0.");
        break;
      case "reject":
        this.verdict = { kind: "rejected", at: t };
        this.frozen = { snap: this.lastTriggeredSnap ?? snap, until: t + VERDICT_HOLD_MS };
        this.marks.push({ t, kind: "reject" });
        this.say("Rejected: no turn, hard impact or long free fall.");
        break;
      case "cancel":
        this.verdict = { kind: "cancelled", at: t };
        this.frozen = { snap: this.lastTriggeredSnap ?? snap, until: t + VERDICT_HOLD_MS };
        this.marks.push({ t, kind: "cancel" });
        this.say("Cancelled: still moving after 5 seconds.");
        break;
      case "clear":
        this.verdict = { kind: "cleared", at: t };
        this.frozen = null;
        this.say("Fall cleared after movement.");
        break;
    }
    while (this.marks.length > 0 && this.marks[0].t < t - TRACE_MS) this.marks.shift();
  }

  private say(text: string): void {
    if (this.ui.live) this.ui.live.textContent = text;
  }

  /** Advance the strap physics or the replay. */
  tick(dtS: number): void {
    if (this.replay) {
      const r = this.replay;
      const elapsed = performance.now() - r.startMs;
      while (r.next < r.s.samples.length && r.s.samples[r.next].t <= elapsed) {
        const s = r.s.samples[r.next++];
        this.feed({ ...s, t: r.t0 + s.t });
      }
      if (r.next >= r.s.samples.length) {
        this.replay = null;
        this.sim.place();
        this.onReplayEnd?.();
      }
      return;
    }
    if (this.source !== "strap") return;
    if (this.scripted) {
      const sc = this.scripted;
      const t = performance.now() - sc.startMs;
      if (sc.phase === "lift") {
        const u = Math.min(1, t / 900);
        const e = u * u * (3 - 2 * u);
        this.sim.moveGrab(sc.from[0] + (sc.to[0] - sc.from[0]) * e, sc.from[1] + (sc.to[1] - sc.from[1]) * e);
        if (u >= 1) Object.assign(sc, { phase: "hold", startMs: performance.now() });
      } else if (t > 1300) {
        this.sim.release();
        this.scripted = null;
      }
    }
    // Physics time plus an offset that only grows, so sample times never go backwards
    // after a replay or a source switch moved the clock ahead.
    if (this.sim.timeMs + this.clockOffset < this.now) this.clockOffset = this.now - this.sim.timeMs;
    this.sim.step(dtS, (s) => this.feed({ ...s, t: s.t + this.clockOffset }));
  }

  /** Is a scripted drop running? */
  get busy(): boolean {
    return this.scripted !== null || this.replay !== null;
  }

  draw(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
    const pal = (this.pal ??= readPalette());
    const { w, h, dpr } = fitCanvas(canvas, ctx);
    ctx.clearRect(0, 0, w, h);
    const top = 8;
    const bottom = h - 18;
    const yOf = (g: number) => bottom - (Math.min(g, Y_MAX_G) / Y_MAX_G) * (bottom - top);
    const xOf = (t: number) => w - ((this.now - t) / TRACE_MS) * w;

    // Still band (1 g +/- 0.25 g).
    ctx.fillStyle = withAlpha(pal.paper, 0.05);
    const yb0 = yOf(1 + FALL.STILL_ACCEL_TOL_G);
    const yb1 = yOf(1 - FALL.STILL_ACCEL_TOL_G);
    ctx.fillRect(0, yb0, w, yb1 - yb0);

    // Grid: whole g and seconds.
    ctx.strokeStyle = pal.rule;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let g = 0; g <= Y_MAX_G; g++) {
      const y = crisp(yOf(g), dpr);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    // Seconds before now, at fixed positions: a resting strap draws a still picture.
    for (let k = 1; k < TRACE_MS / 1000; k++) {
      const x = crisp(w - (k * 1000 * w) / TRACE_MS, dpr);
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    ctx.stroke();

    // Thresholds.
    ctx.setLineDash([4, 4]);
    for (const [g, color] of [
      [FALL.IMPACT_G, pal.mist],
      [FALL.STRONG_G, pal.ash],
      [FALL.FREEFALL_G, pal.mist],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      const y = crisp(yOf(g), dpr);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Event marks.
    for (const m of this.marks) {
      const x = crisp(xOf(m.t), dpr, 2);
      if (x < -2 || x > w + 2) continue;
      ctx.strokeStyle = m.kind === "confirm" ? pal.p0 : m.kind === "trigger" ? pal.signal : pal.mist;
      ctx.lineWidth = m.kind === "confirm" || m.kind === "trigger" ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
    }

    // Stillness run after a trigger.
    const snap = this.detector.snapshot();
    if (snap.triggered && snap.stillMs > 0) {
      const x0 = xOf(this.now - snap.stillMs);
      ctx.fillStyle = withAlpha(pal.signal, 0.1);
      ctx.fillRect(x0, top, w - x0, bottom - top);
    }

    // |a| trace.
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top - 2, w, bottom - top + 4);
    ctx.clip();
    ctx.strokeStyle = pal.paper;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.beginPath();
    let pen = false;
    let peak = 0;
    let peakT = 0;
    const n = this.count;
    const len = this.times.length;
    for (let i = n - 1; i >= 0; i--) {
      const k = (this.head - 1 - i + len) % len;
      const t = this.times[k];
      if (this.now - t > TRACE_MS + 100) continue;
      const g = this.mags[k];
      if (g > peak) {
        peak = g;
        peakT = t;
      }
      const x = xOf(t);
      const y = yOf(g);
      if (!pen) {
        ctx.moveTo(x, y);
        pen = true;
      } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    // Peak label for values above the axis.
    if (this.ui.peak) {
      if (peak > Y_MAX_G) {
        const x = Math.min(w - 40, Math.max(4, xOf(peakT)));
        this.ui.peak.style.transform = `translateX(${x}px)`;
        this.setText(this.ui.peak, `peak ${fmt(peak, 1)} g`);
        this.ui.peak.hidden = false;
      } else this.ui.peak.hidden = true;
    }

    this.updateStrap();
    this.updateLamps(snap);
  }

  private updateStrap(): void {
    const el = this.ui.strap;
    if (!el) return;
    const s = this.scale;
    let x = this.sim.x;
    let y = this.sim.y;
    let angle = this.sim.angle;
    if (this.replay) {
      const r = this.replay;
      const t = performance.now() - r.startMs;
      x = this.sim.widthM / 2;
      y = this.sim.heightM * 0.5;
      angle = (r.s.poseDegAt(t) * Math.PI) / 180;
      const impact = t >= 2000 && t < 2050;
      if (impact) x += 0.004;
    }
    // The soft contact model can sink a few mm into the bench; draw it on the surface.
    const minY = Math.abs(Math.sin(angle)) * (STRAP.LENGTH / 2) + Math.abs(Math.cos(angle)) * (STRAP.THICKNESS / 2);
    y = Math.max(y, minY);
    const px = x * s;
    const py = (this.sim.heightM - y) * s;
    el.style.transform = `translate(${px}px, ${py}px) translate(-50%, -50%) rotate(${-angle}rad)`;
    if (this.ui.shadow) {
      const lift = Math.max(0, y - minY);
      const k = Math.max(0.25, 1 - lift / 0.5);
      const width = (Math.abs(Math.cos(angle)) * STRAP.LENGTH + Math.abs(Math.sin(angle)) * STRAP.THICKNESS) * s;
      this.ui.shadow.style.transform = `translate(${px}px, 0) translateX(-50%) scaleX(${k})`;
      this.ui.shadow.style.width = `${width}px`;
      this.ui.shadow.style.opacity = String(0.55 * k);
    }
  }

  private setText(el: HTMLElement | null, text: string): void {
    if (!el) return;
    if (this.lastText.get(el) === text) return;
    this.lastText.set(el, text);
    el.textContent = text;
  }

  private setState(el: HTMLElement | null, state: string): void {
    if (el && el.dataset.state !== state) el.dataset.state = state;
  }

  private updateLamps(live: FallSnapshot): void {
    const ui = this.ui;
    const now = this.now;
    if (live.triggered) this.lastTriggeredSnap = live;
    if (this.frozen && now > this.frozen.until) {
      this.frozen = null;
      if (this.verdict.kind === "rejected" || this.verdict.kind === "cancelled") this.verdict = { kind: "watching" };
    }
    const snap = this.frozen?.snap ?? live;
    const v = this.verdict;
    const active = snap.triggered || snap.latched || this.frozen !== null;

    // Stage 1: trigger.
    this.setState(ui.lamps[0], active ? "met" : "off");
    this.setText(
      ui.values[0],
      active ? (snap.triggerKind === "freefall" ? `free fall ${fmt(Math.max(snap.freefallMs, FALL.FREEFALL_MIN_MS), 0)} ms` : `${fmt(snap.triggerG, 1)} g`) : "--",
    );

    // Stage 2: stillness.
    const stillMet = snap.latched || snap.stillNoEvidence || snap.stillMs >= FALL.STILL_MS;
    const stillState = !active ? "off" : stillMet ? "met" : v.kind === "cancelled" ? "fail" : "wait";
    this.setState(ui.lamps[1], stillState);
    const stillMs = snap.latched || snap.stillNoEvidence ? FALL.STILL_MS : Math.min(FALL.STILL_MS, snap.stillMs);
    if (ui.stillBar) ui.stillBar.style.transform = `scaleX(${active ? stillMs / FALL.STILL_MS : 0})`;
    this.setText(ui.values[1], active ? `${fmt(stillMs / 1000, 1)} s` : "--");

    // Stage 3: evidence.
    const ev = snap.latched ? snap.evidence : [];
    const evState = snap.latched ? "met" : v.kind === "rejected" ? "fail" : active && stillMet ? "wait" : "off";
    this.setState(ui.lamps[2], evState);
    if (active) {
      const parts: string[] = [];
      parts.push(`turn ${snap.angleDeg === null ? "--" : `${fmt(snap.angleDeg, 0)}°`}${ev.includes("orientation") ? " ✓" : ""}`);
      parts.push(`peak ${fmt(snap.peakG, 1)} g${ev.includes("impact") ? " ✓" : ""}`);
      parts.push(`free fall ${fmt(snap.freefallMs, 0)} ms${ev.includes("freefall") ? " ✓" : ""}`);
      this.setText(ui.values[2], parts.join("\n"));
    } else this.setText(ui.values[2], "--");

    // Verdict and latch.
    let verdictState: string;
    let verdict: string;
    let detail: string;
    if (live.latched) {
      verdictState = "fall";
      verdict = "Fall confirmed · P0";
      const names = live.evidence.map((e) => (e === "orientation" ? "the turn" : e === "impact" ? "the hard impact" : "the long free fall"));
      const evText = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
      detail = `Confirmed by ${evText}. The arm strap sends this at once and keeps the flag up while the wearer lies still.`;
    } else if (live.triggered) {
      verdictState = "wait";
      verdict = "Triggered";
      detail = `Waiting up to ${FALL.CONFIRM_TIMEOUT_MS / 1000} s for ${FALL.STILL_MS / 1000} s of stillness.`;
    } else if (v.kind === "rejected") {
      verdictState = "no";
      verdict = "Not a fall";
      detail = "Still afterwards, but no turn of 35° or more, no 3.5 g impact and no 150 ms free fall. A knock looks like this.";
    } else if (v.kind === "cancelled") {
      verdictState = "no";
      verdict = "Not a fall";
      detail = "Kept moving for the whole 5 s window, so no stillness.";
    } else if (v.kind === "cleared" && now - v.at < VERDICT_HOLD_MS) {
      verdictState = "ok";
      verdict = "Cleared";
      detail = "Moving again after the 15 s hold.";
    } else {
      verdictState = "idle";
      verdict = "Watching";
      detail = `Waiting for an impact above ${FALL.IMPACT_G} g or a free fall below ${FALL.FREEFALL_G} g.`;
    }
    this.setState(ui.verdict, verdictState);
    this.setText(ui.verdict, verdict);
    this.setText(ui.detail, detail);

    if (ui.latch) ui.latch.hidden = !live.latched;
    if (live.latched && live.confirmAtMs !== null) {
      const hold = Math.min(FALL.HOLD_MS, now - live.confirmAtMs);
      if (ui.latchHold) ui.latchHold.style.transform = `scaleX(${hold / FALL.HOLD_MS})`;
      if (ui.latchMove) ui.latchMove.style.transform = `scaleX(${Math.min(1, live.clearMoveMs / FALL.CLEAR_MS)})`;
    }
    if (ui.replay) {
      const r = this.replay;
      ui.replay.hidden = r === null;
      if (r) this.setText(ui.replay, `Replaying HALO test data: ${r.s.id === "turn" ? "impact with a turn" : `${r.s.impactG} g knock, then still`}`);
    }
  }
}

function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
