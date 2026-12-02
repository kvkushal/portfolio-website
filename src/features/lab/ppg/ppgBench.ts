"use client";

import { crisp, fitCanvas, readPalette, type Palette } from "../ui/canvas";
import { PPG, PpgPipeline, beatCounts, type BeatEvent, type BeatVerdict, type SecondReport } from "./pipeline";
import { PpgSynth, type PpgSynthParams } from "./synth";

/**
 * Simulation and drawing for the PPG playground, kept outside React so the
 * 50 Hz signal and the canvas never cause a re-render. The display is a
 * sweep, like a patient monitor: a write head moves left to right over a
 * 10 s window (the estimator's window) and overwrites the oldest data.
 */

export const WINDOW_S = 10;
const N = WINDOW_S * PPG.FS;
const GAP = Math.round(0.28 * PPG.FS);
const PREROLL_S = 12;

export interface BeatMark {
  /** Global sample number. */
  g: number;
  value: number;
  verdict: BeatVerdict;
  ibiS?: number;
}

export interface Readout {
  report: SecondReport | null;
  trueBpm: number;
  counted: number;
  rejected: number;
  byReason: Partial<Record<BeatVerdict, number>>;
}

export interface Layout {
  raw: { top: number; height: number };
  filt: { top: number; height: number };
  motion: { top: number; height: number };
}

export function layoutFor(h: number): Layout {
  const motionH = Math.max(34, Math.round(h * 0.13));
  const gap = 26;
  const usable = h - motionH - 2 * gap - 22;
  const rawH = Math.round(usable * 0.36);
  const filtH = usable - rawH;
  const rawTop = 22;
  const filtTop = rawTop + rawH + gap;
  return { raw: { top: rawTop, height: rawH }, filt: { top: filtTop, height: filtH }, motion: { top: filtTop + filtH + gap, height: motionH } };
}

export class PpgBench {
  readonly synth: PpgSynth;
  readonly pipe: PpgPipeline;
  /** Global sample counter (samples generated). */
  g = 0;
  private carry = 0;
  private raw = new Float64Array(N);
  private filt = new Float64Array(N);
  private act = new Float64Array(N);
  private gated = new Uint8Array(N);
  private has = new Uint8Array(N);
  beats: BeatMark[] = [];
  private offset = 0;
  private pal: Palette | null = null;
  private scaleRaw = { lo: 0, hi: 1, init: false };
  private scaleFilt = { half: 1, init: false };
  private byReason: Partial<Record<BeatVerdict, number>> = {};
  onSecond: ((r: Readout) => void) | null = null;
  layout: Layout = layoutFor(400);
  width = 0;

  constructor(params: PpgSynthParams, seed = 11) {
    this.synth = new PpgSynth(params, seed);
    this.pipe = new PpgPipeline({
      listener: {
        onBeat: (b) => this.onBeat(b),
        onSecond: () => this.onSecond?.(this.readout()),
      },
    });
    for (let i = 0; i < PREROLL_S * PPG.FS; i++) this.sample();
  }

  readout(): Readout {
    return {
      report: this.pipe.lastReport,
      trueBpm: this.synth.trueRateBpm(WINDOW_S),
      counted: this.pipe.counts.accepted,
      rejected: this.pipe.counts.rejected,
      byReason: { ...this.byReason },
    };
  }

  private onBeat(b: BeatEvent): void {
    if (!beatCounts(b.verdict)) this.byReason[b.verdict] = (this.byReason[b.verdict] ?? 0) + 1;
    this.beats.push({ g: b.index + this.offset, value: b.value, verdict: b.verdict, ibiS: b.ibiS });
    while (this.beats.length > 0 && this.beats[0].g < this.g - N) this.beats.shift();
  }

  private sample(): void {
    const s = this.synth.next();
    // Pipeline sample index -> global sample number (constant while in contact).
    this.offset = this.g - this.pipe.sampleIndex;
    this.pipe.push(s.ir, s.activityMg);
    const k = this.g % N;
    this.raw[k] = s.ir;
    this.filt[k] = this.pipe.lastFiltered;
    this.act[k] = s.activityMg;
    this.gated[k] = this.pipe.lastGated ? 1 : 0;
    this.has[k] = 1;
    this.g++;
  }

  /** Advance in real time. */
  advance(dtS: number): void {
    this.carry += dtS * PPG.FS;
    let n = Math.floor(this.carry);
    this.carry -= n;
    n = Math.min(n, 25);
    for (let i = 0; i < n; i++) this.sample();
  }

  private inGap(slot: number, head: number): boolean {
    return (slot - head + N) % N < GAP;
  }

  /** Beat nearest to x (CSS px) within maxPx, for the hover readout. */
  beatNear(x: number, maxPx = 12): BeatMark | null {
    if (this.width <= 0) return null;
    const head = this.g % N;
    let best: BeatMark | null = null;
    let bestD = maxPx;
    for (const b of this.beats) {
      const slot = b.g % N;
      if (b.g < this.g - N + GAP || this.inGap(slot, head)) continue;
      const d = Math.abs((slot / N) * this.width - x);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  /** x and y (CSS px) of a beat marker. */
  beatPosition(b: BeatMark): { x: number; y: number } {
    const slot = b.g % N;
    const L = this.layout.filt;
    const mid = L.top + L.height / 2;
    const half = this.scaleFilt.half;
    return { x: (slot / N) * this.width, y: mid - (b.value / half) * (L.height / 2) };
  }

  /** Lane scale labels for the DOM overlay. */
  scales(): { rawLo: number; rawHi: number } {
    return { rawLo: this.scaleRaw.lo, rawHi: this.scaleRaw.hi };
  }

  draw(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
    const pal = (this.pal ??= readPalette());
    const { w, h, dpr } = fitCanvas(canvas, ctx);
    this.width = w;
    this.layout = layoutFor(h);
    const L = this.layout;
    ctx.clearRect(0, 0, w, h);
    const head = this.g % N;
    const xAt = (slot: number) => (slot / N) * w;

    // Robust autoscale: the 2nd to 98th percentile, eased so it does not jump.
    const rawVals: number[] = [];
    const filtAbs: number[] = [];
    for (let i = 0; i < N; i++) {
      if (!this.has[i] || this.inGap(i, head)) continue;
      rawVals.push(this.raw[i]);
      if (Number.isFinite(this.filt[i])) filtAbs.push(Math.abs(this.filt[i]));
    }
    if (rawVals.length > 10) {
      rawVals.sort((a, b) => a - b);
      const lo = rawVals[Math.floor(rawVals.length * 0.02)];
      const hi = rawVals[Math.floor(rawVals.length * 0.98)];
      const pad = Math.max(50, (hi - lo) * 0.12);
      const tLo = lo - pad;
      const tHi = hi + pad;
      const sr = this.scaleRaw;
      if (!sr.init) Object.assign(sr, { lo: tLo, hi: tHi, init: true });
      else {
        sr.lo += (tLo - sr.lo) * 0.08;
        sr.hi += (tHi - sr.hi) * 0.08;
      }
    }
    if (filtAbs.length > 10) {
      filtAbs.sort((a, b) => a - b);
      const t = Math.max(8, filtAbs[Math.floor(filtAbs.length * 0.97)] * 1.25);
      const sf = this.scaleFilt;
      if (!sf.init) Object.assign(sf, { half: t, init: true });
      else sf.half += (t - sf.half) * 0.08;
    }

    // Grid: one vertical line per second, lane baselines.
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.rule;
    ctx.beginPath();
    for (let s = 1; s < WINDOW_S; s++) {
      const x = crisp(xAt(s * PPG.FS), dpr);
      for (const lane of [L.raw, L.filt, L.motion]) {
        ctx.moveTo(x, lane.top);
        ctx.lineTo(x, lane.top + lane.height);
      }
    }
    const fm = crisp(L.filt.top + L.filt.height / 2, dpr);
    ctx.moveTo(0, fm);
    ctx.lineTo(w, fm);
    const mb = crisp(L.motion.top + L.motion.height, dpr);
    ctx.moveTo(0, mb);
    ctx.lineTo(w, mb);
    ctx.stroke();

    // Motion gate spans, behind the traces.
    ctx.fillStyle = withAlpha(pal.p1, 0.08);
    let runStart = -1;
    for (let i = 0; i <= N; i++) {
      const on = i < N && this.has[i] === 1 && this.gated[i] === 1 && !this.inGap(i, head);
      if (on && runStart < 0) runStart = i;
      if (!on && runStart >= 0) {
        const x0 = xAt(runStart);
        const x1 = xAt(i);
        ctx.fillRect(x0, L.raw.top, x1 - x0, L.motion.top + L.motion.height - L.raw.top);
        runStart = -1;
      }
    }

    // Raw IR.
    const sr = this.scaleRaw;
    const yRaw = (v: number) => L.raw.top + (1 - (v - sr.lo) / (sr.hi - sr.lo || 1)) * L.raw.height;
    this.trace(ctx, head, xAt, (i) => this.raw[i], yRaw, pal.mist, 1.25, L.raw);

    // Band-pass.
    const half = this.scaleFilt.half;
    const yF = (v: number) => L.filt.top + L.filt.height / 2 - (v / half) * (L.filt.height / 2);
    this.trace(ctx, head, xAt, (i) => this.filt[i], yF, pal.signal, 2, L.filt);

    // Motion, with the 150 mg gate.
    const maxMg = 600;
    const yM = (v: number) => L.motion.top + L.motion.height - (Math.min(v, maxMg) / maxMg) * L.motion.height;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = pal.p1;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    const yg = crisp(yM(PPG.MOTION_GATE_MG), dpr);
    ctx.moveTo(0, yg);
    ctx.lineTo(w, yg);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    this.trace(ctx, head, xAt, (i) => this.act[i], yM, pal.ash, 1.25, L.motion);

    // Beat markers.
    for (const b of this.beats) {
      if (b.g < this.g - N + GAP) continue;
      const slot = b.g % N;
      if (this.inGap(slot, head)) continue;
      const x = xAt(slot);
      const y = Math.min(L.filt.top + L.filt.height - 4, Math.max(L.filt.top + 4, yF(b.value)));
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      if (beatCounts(b.verdict)) {
        ctx.fillStyle = pal.paper;
        ctx.strokeStyle = pal.panel;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fill();
      } else {
        ctx.fillStyle = pal.panel;
        ctx.fill();
        ctx.strokeStyle = b.verdict === "motion" ? pal.p1 : pal.mist;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Erase gap and write head.
    const gx0 = xAt(head);
    const gx1 = xAt(head + GAP);
    ctx.fillStyle = pal.panel;
    ctx.fillRect(gx0, 0, Math.min(w, gx1) - gx0, h);
    if (gx1 > w) ctx.fillRect(0, 0, gx1 - w, h);
    ctx.strokeStyle = pal.paper;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const hx = crisp(gx0, dpr);
    ctx.moveTo(hx, L.raw.top - 6);
    ctx.lineTo(hx, L.motion.top + L.motion.height);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private trace(
    ctx: CanvasRenderingContext2D,
    head: number,
    xAt: (slot: number) => number,
    val: (slot: number) => number,
    y: (v: number) => number,
    color: string,
    width: number,
    lane: { top: number; height: number },
  ): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, lane.top - 2, this.width, lane.height + 4);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < N; i++) {
      const v = val(i);
      if (!this.has[i] || this.inGap(i, head) || !Number.isFinite(v)) {
        pen = false;
        continue;
      }
      const X = xAt(i);
      const Y = y(v);
      if (!pen) {
        ctx.moveTo(X, Y);
        pen = true;
      } else ctx.lineTo(X, Y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
