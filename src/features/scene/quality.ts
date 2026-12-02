/**
 * Frame pacing and quality tiers for the scene. Pure, so it is unit-tested;
 * FrameDriver feeds it the interval between ticks and applies its decisions.
 *
 * What it does, in order of preference:
 * 1. On a high-refresh display (ProMotion runs Chrome at 120 Hz) whose frames
 *    keep missing the refresh, render the 3D on every other refresh. A steady
 *    60 fps scene looks smoother than one that alternates 8 ms and 16 ms
 *    frames, and it costs no shader compiles.
 * 2. If frames still miss at that cadence for two windows in a row, step the
 *    tier down once.
 * 3. With GPU timing, step back up after a long run of frames with clear
 *    headroom (another app had the GPU for a while), at most once more per
 *    tier, so a GPU that cannot hold a tier does not flip back and forth. The
 *    old PerformanceMonitor setup counted every check as a flip and fell back
 *    to the lowest tier on machines that were running fine.
 *
 * The signal is the GPU's own time per frame where the browser reports it
 * (EXT_disjoint_timer_query_webgl2, on in Chrome): a frame whose GPU work
 * takes longer than the refresh period drops frames even when most ticks
 * still arrive on time, because the GPU pipelines its work (measured at
 * DPR 2: 20 ms of GPU per frame, yet only 13% of ticks late). Without it,
 * the share of late ticks decides.
 *
 * Loading, shader compiles and the boot sequence are not measured (warm-up),
 * and very long gaps (a hidden tab, a debugger) reset the window.
 */

export type Quality = "high" | "medium" | "low";

/**
 * Upper bound of the device pixel ratio per tier (the lower bound is 1).
 * High and medium differ only by ambient occlusion (about 5 ms a frame at
 * DPR 1.5 on an M4 Pro, measured): most of a frame's cost is the
 * post-processing chain, not pixels (DPR 1.25 instead of 1.5 saved 0.5 ms),
 * so dropping AO keeps the image sharp. Low renders at DPR 1 with the same
 * finish. No step changes the scene's fog or effects' shaders, so moving
 * between tiers never recompiles a material.
 */
export const DPR_CAP: Readonly<Record<Quality, number>> = { high: 1.5, medium: 1.5, low: 1 };

const NEXT_DOWN: Readonly<Record<Quality, Quality>> = { high: "medium", medium: "low", low: "low" };
const NEXT_UP: Readonly<Record<Quality, Quality>> = { high: "high", medium: "high", low: "medium" };
/**
 * How much more GPU time a frame takes one tier up, measured on an M4 Pro at
 * DPR 2: low to medium is DPR 1 to 1.5 (about 1.25x, the cost is mostly the
 * fixed post chain), medium to high adds AO (about 1.45x). A step up happens
 * only when the predicted frame still fits.
 */
const STEP_UP_COST: Readonly<Record<Quality, number>> = { high: 1.45, medium: 1.3, low: 1 };

export interface PacingState {
  tier: Quality;
  /** Render the 3D on every other refresh. */
  halfRate: boolean;
}

export interface GovernorOptions {
  /** Not measured after start, in ms. */
  warmupMs?: number;
  /** Length of one measurement window, in ms of ticks. */
  windowMs?: number;
  /** A tick counts as late when it is longer than this many refresh periods. */
  lateFactor?: number;
  /** Share of late ticks that makes a window bad (when there is no GPU timing). */
  badShare?: number;
  /** Bad windows in a row before the tier steps down (when there is no GPU timing). */
  badWindows?: number;
  /** GPU time per frame, as a share of the time one frame may take, that makes a window bad. */
  gpuBudget?: number;
  /** GPU samples a window needs before they are trusted over tick intervals. */
  gpuSamples?: number;
  /** Share of the GPU budget a predicted frame may use for a step up to be taken. */
  headroom?: number;
  /** Windows in a row with headroom before stepping back up. */
  headroomWindows?: number;
  /** GPU time this many times the frame time is another app's load, not ours: ignored. */
  outlier?: number;
  /** Ticks longer than this are pauses, not slow frames; they reset the window. */
  gapMs?: number;
}

const DEFAULTS: Required<GovernorOptions> = {
  warmupMs: 2000,
  windowMs: 1500,
  lateFactor: 1.5,
  badShare: 0.08,
  badWindows: 2,
  gpuBudget: 0.85,
  gpuSamples: 8,
  headroom: 0.9,
  headroomWindows: 8,
  outlier: 5,
  gapMs: 250,
};

/** Refresh periods at or below this are high-refresh displays (above 90 Hz). */
const HIGH_REFRESH_MS = 1000 / 90;
/** Ticks this short mean frames are not locked to a display (vsync off): judge as 60 Hz. */
const UNLOCKED_MS = 2.5;
/** The scene never aims above about 144 fps; faster displays get every other refresh. */
const SHORTEST_FRAME_MS = 6.9;

/**
 * The time one rendered frame may take at full rate, from the refresh
 * period: the period itself up to 144 Hz, two periods on faster displays,
 * and 60 Hz when ticks are not tied to a display at all.
 */
export function baseFrameMs(period: number): number {
  if (period < UNLOCKED_MS) return 1000 / 60;
  return period * Math.max(1, Math.ceil(SHORTEST_FRAME_MS / period - 1e-6));
}

/**
 * The display's refresh period from tick intervals: a low percentile, so
 * late frames (which are multiples of the period) do not pull it up.
 */
export function estimatePeriod(intervals: readonly number[]): number | null {
  const usable = intervals.filter((v) => v > 2 && v < 100);
  if (usable.length < 20) return null;
  const sorted = [...usable].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * 0.2)];
}

export class PacingGovernor {
  readonly options: Required<GovernorOptions>;
  private state: PacingState;
  private warmLeft: number;
  private period: number | null = null;
  private learn: number[] = [];
  private windowTime = 0;
  private ticks = 0;
  private late = 0;
  private gpu: number[] = [];
  private bad = 0;
  private roomy = 0;
  /** Times each tier has been stepped down from; a tier left twice is not tried again. */
  private failures: Record<Quality, number> = { high: 0, medium: 0, low: 0 };

  constructor(initial: PacingState, options: GovernorOptions = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.state = { ...initial };
    this.warmLeft = this.options.warmupMs;
  }

  get current(): PacingState {
    return { ...this.state };
  }

  /** The refresh period learned so far, in ms (null until enough ticks). */
  get refreshPeriod(): number | null {
    return this.period;
  }

  /** Start measuring again after a pause (tab hidden, scene off, tier change). */
  rewarm(ms = this.options.warmupMs): void {
    this.warmLeft = ms;
    this.resetWindow();
    this.bad = 0;
    this.roomy = 0;
  }

  /** Feed the GPU time of one rendered frame, in ms (scene and post-processing). */
  observeGpu(ms: number): void {
    if (this.warmLeft > 0 || !(ms > 0) || ms > this.options.gapMs) return;
    this.gpu.push(ms);
  }

  /**
   * Feed one tick interval (ms between consecutive ticks of the shared
   * ticker, rendered or not). Returns the new state when it changes.
   */
  observe(interval: number): PacingState | null {
    const o = this.options;
    if (!(interval > 0)) return null;
    if (interval > o.gapMs) {
      this.resetWindow();
      return null;
    }
    // Keep learning: loading frames can make the first estimate too long, and
    // the shortest estimate seen is the closest to the real refresh.
    this.learn.push(interval);
    if (this.learn.length >= 60) {
      const p = estimatePeriod(this.learn);
      if (p !== null) this.period = this.period === null ? p : Math.min(this.period, p);
      this.learn = [];
    }
    if (this.warmLeft > 0) {
      this.warmLeft -= interval;
      return null;
    }
    if (this.period === null) return null;

    this.windowTime += interval;
    this.ticks++;
    if (interval > baseFrameMs(this.period) * o.lateFactor) this.late++;
    if (this.windowTime < o.windowMs) return null;

    const share = this.late / Math.max(1, this.ticks);
    const gpu = this.gpu.length >= o.gpuSamples ? median(this.gpu) : null;
    this.resetWindow();
    // The time one frame may take: one refresh (see baseFrameMs), or two at half rate.
    const base = baseFrameMs(this.period);
    const frameMs = base * (this.state.halfRate ? 2 : 1);
    if (gpu !== null && gpu > frameMs * o.outlier) return null;
    const bad = gpu !== null ? gpu > frameMs * o.gpuBudget : share >= o.badShare;
    if (!bad) {
      this.bad = 0;
      return gpu !== null ? this.headroomWindow(gpu) : null;
    }
    this.roomy = 0;
    // A bad window. Halving the render rate is free, so it goes first.
    if (!this.state.halfRate && base <= HIGH_REFRESH_MS) {
      this.state = { ...this.state, halfRate: true };
      this.bad = 0;
      return this.current;
    }
    this.bad++;
    if (this.bad < o.badWindows || this.state.tier === "low") return null;
    this.bad = 0;
    this.failures[this.state.tier]++;
    return this.change({ ...this.state, tier: NEXT_DOWN[this.state.tier] });
  }

  /**
   * A window that kept up. Enough of them in a row where the next step up
   * would still fit (every refresh again, or the next tier) earn that step.
   */
  private headroomWindow(gpu: number): PacingState | null {
    const o = this.options;
    const base = baseFrameMs(this.period ?? 1000 / 60);
    const frameMs = base * (this.state.halfRate ? 2 : 1);
    const fits = (cost: number, ms: number) => cost < ms * o.gpuBudget * o.headroom;
    const up = NEXT_UP[this.state.tier];
    const canUp = up !== this.state.tier && this.failures[up] < 2 && fits(gpu * STEP_UP_COST[up], frameMs);
    const canFull = this.state.halfRate && fits(gpu, base);
    if (!canUp && !canFull) {
      this.roomy = 0;
      return null;
    }
    if (++this.roomy < o.headroomWindows) return null;
    // Back to every refresh first: smoother motion before a sharper image.
    if (canFull) return this.change({ ...this.state, halfRate: false });
    return this.change({ ...this.state, tier: up });
  }

  private change(next: PacingState): PacingState {
    this.state = next;
    // Do not judge the new state by its first frames (resized targets, a cold pass).
    this.warmLeft = this.options.warmupMs;
    this.bad = 0;
    this.roomy = 0;
    return this.current;
  }

  private resetWindow(): void {
    this.windowTime = 0;
    this.ticks = 0;
    this.late = 0;
    this.gpu = [];
  }
}

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Whether to render on this tick: once the frame time (baseFrameMs, doubled
 * at half rate) has nearly passed since the last render, so the scene
 * settles on its cadence and catches up at once after a late frame.
 */
export function dueForRender(sinceLastRender: number, period: number | null, halfRate: boolean): boolean {
  if (period === null) return true;
  const frame = baseFrameMs(period) * (halfRate ? 2 : 1);
  return sinceLastRender >= frame - period * 0.5;
}

/** `?quality=high|medium|low` pins the tier and turns pacing off (QA and measurements). */
export function pinnedQuality(search: string): Quality | null {
  const v = new URLSearchParams(search).get("quality");
  return v === "high" || v === "medium" || v === "low" ? v : null;
}
