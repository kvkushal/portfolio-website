import { createRng, type Rng } from "../rng";

/**
 * Synthetic MAX30102 infrared signal at 50 Hz, shaped like the test signals in
 * the HALO report: a 1 % perfusion index, a small second (dicrotic) wave after
 * each beat, a slow drift in the rate, baseline wander and white noise. Motion
 * bursts add large low-frequency artefacts, shift the DC level, and raise the
 * IMU activity that the pipeline's motion gate reads.
 */

export interface PpgSynthParams {
  /** Target heart rate; the simulated heart moves toward it at SLEW_BPM_PER_S. */
  heartRateBpm: number;
  /** 0..1: white noise standard deviation, up to 60 % of the pulse amplitude. */
  noise: number;
  /** 0..1: how often motion bursts happen and how strong they are. */
  motion: number;
}

export interface PpgSample {
  /** IR counts, as the MAX30102 FIFO would give them. */
  ir: number;
  /** IMU activity (ENMO) in milli-g. */
  activityMg: number;
  /** A motion burst is under way. */
  moving: boolean;
}

export const SYNTH = {
  FS: 50,
  DC: 125_000,
  PERFUSION: 0.01,
  NOISE_MAX: 0.6,
  SLEW_BPM_PER_S: 8,
  /** Beat-to-beat jitter and respiratory modulation of the interval. */
  RR_JITTER: 0.012,
  RR_RSA: 0.012,
  RESP_HZ: 0.25,
} as const;

// Beat template over one cycle (phase 0..1): fast systolic upstroke, faster
// systolic fall plus a slower diastolic tail, and a small dicrotic wave.
const MU1 = 0.2;
const SIG_RISE = 0.06;
const SIG_FALL = 0.09;
const TAU_TAIL = 0.3;
const A_DIC = 0.28;
const MU2 = 0.47;
const SIG_DIC = 0.07;

function templateRaw(phase: number): number {
  const rise = phase < MU1 ? Math.exp(-0.5 * ((phase - MU1) / SIG_RISE) ** 2) : 1;
  const sys = phase < MU1 ? rise : Math.exp(-0.5 * ((phase - MU1) / SIG_FALL) ** 2);
  const tail = phase < MU1 ? rise : Math.exp(-(phase - MU1) / TAU_TAIL);
  const dic = A_DIC * Math.exp(-0.5 * ((phase - MU2) / SIG_DIC) ** 2);
  return 0.7 * sys + 0.3 * tail + dic;
}

const RAW0 = templateRaw(0);
const RAW1 = templateRaw(1);
/** Periodic version (equal ends) so consecutive beats join without a step. */
function templatePeriodic(phase: number): number {
  return templateRaw(phase) - (RAW0 * (1 - phase) + RAW1 * phase);
}
const TEMPLATE_PEAK = (() => {
  let m = 0;
  for (let i = 0; i <= 1000; i++) m = Math.max(m, templatePeriodic(i / 1000));
  return m;
})();

/** Normalised pulse shape: 0 at the cycle ends, 1 at the systolic peak. */
export function pulseShape(phase: number): number {
  return templatePeriodic(phase) / TEMPLATE_PEAK;
}

interface Burst {
  startS: number;
  durS: number;
  /** Artefact amplitude as a multiple of the pulse amplitude. */
  amp: number;
  freqs: [number, number, number];
  phases: [number, number, number];
  activityMg: number;
}

export class PpgSynth {
  readonly fs = SYNTH.FS;
  params: PpgSynthParams;
  private rng: Rng;
  private n = 0;
  private hr: number;
  private phase = 0.35;
  private rrS: number;
  private beatTimesS: number[] = [];
  private burst: Burst | null = null;
  private dcShift = 0;
  private wanderPhase: number;
  private driftPhase: number;

  constructor(params: PpgSynthParams, seed = 7) {
    this.params = { ...params };
    this.rng = createRng(seed);
    this.hr = params.heartRateBpm;
    this.rrS = 60 / this.hr;
    this.wanderPhase = this.rng.range(0, 2 * Math.PI);
    this.driftPhase = this.rng.range(0, 2 * Math.PI);
  }

  /** Seconds generated so far. */
  get timeS(): number {
    return this.n / this.fs;
  }

  /** The simulated heart's current rate (it slews toward the target). */
  get currentRateBpm(): number {
    return this.hr;
  }

  get inBurst(): boolean {
    return this.burst !== null;
  }

  /** Start a motion burst now (strength 0..1). */
  injectBurst(strength = 0.7): void {
    this.startBurst(Math.min(1, Math.max(0.2, strength)));
  }

  /**
   * True rate over the last windowS seconds: beats / time between the first
   * and last beat start in the window. This is what the estimator should match.
   */
  trueRateBpm(windowS = 10): number {
    const now = this.timeS;
    const inWin = this.beatTimesS.filter((t) => t > now - windowS);
    if (inWin.length < 2) return this.hr;
    return (60 * (inWin.length - 1)) / (inWin[inWin.length - 1] - inWin[0]);
  }

  private nextRr(): number {
    const t = this.timeS;
    const rsa = SYNTH.RR_RSA * Math.sin(2 * Math.PI * SYNTH.RESP_HZ * t);
    const jitter = SYNTH.RR_JITTER * this.rng.gauss();
    return (60 / this.hr) * (1 + rsa + jitter);
  }

  private startBurst(strength: number): void {
    const r = this.rng;
    this.burst = {
      startS: this.timeS,
      durS: r.range(1.2, 2.8),
      amp: 1.5 + 4.5 * strength,
      freqs: [r.range(0.7, 1.4), r.range(1.4, 2.2), r.range(2.2, 3.2)],
      phases: [r.range(0, 6.28), r.range(0, 6.28), r.range(0, 6.28)],
      activityMg: 180 + 420 * strength,
    };
    // The sensor shifts on the skin: a DC step that relaxes over a few seconds.
    this.dcShift += (r.next() < 0.5 ? -1 : 1) * r.range(0.004, 0.012) * strength;
  }

  next(): PpgSample {
    const dt = 1 / this.fs;
    const p = this.params;
    const t = this.timeS;

    // Heart rate slews toward the target.
    const target = Math.min(220, Math.max(30, p.heartRateBpm));
    const maxStep = SYNTH.SLEW_BPM_PER_S * dt;
    this.hr += Math.max(-maxStep, Math.min(maxStep, target - this.hr));

    // Phase through the beat; record the exact time of each new beat.
    const dPhase = dt / this.rrS;
    if (this.phase + dPhase >= 1) {
      const frac = (1 - this.phase) / dPhase;
      this.beatTimesS.push(t + frac * dt);
      if (this.beatTimesS.length > 64) this.beatTimesS.shift();
      this.rrS = this.nextRr();
      this.phase = ((1 - frac) * dt) / this.rrS;
    } else {
      this.phase += dPhase;
    }

    // Motion bursts: a Poisson process whose rate grows with the motion setting.
    if (this.burst && t - this.burst.startS > this.burst.durS) this.burst = null;
    if (!this.burst && p.motion > 0) {
      const perMinute = 2 + 10 * p.motion;
      if (this.rng.next() < (perMinute / 60) * dt) this.startBurst(p.motion);
    }
    this.dcShift *= Math.exp(-dt / 4);

    const ac = SYNTH.DC * SYNTH.PERFUSION;
    const respMod = 1 + 0.05 * Math.sin(2 * Math.PI * SYNTH.RESP_HZ * t + this.wanderPhase);
    let ir = SYNTH.DC * (1 + this.dcShift) - ac * respMod * pulseShape(this.phase);
    // Baseline wander (respiration) and slow drift, both below the 0.5 Hz high-pass.
    ir += 0.25 * ac * Math.sin(2 * Math.PI * SYNTH.RESP_HZ * t + this.wanderPhase);
    ir += 0.4 * ac * Math.sin(2 * Math.PI * 0.04 * t + this.driftPhase);
    ir += p.noise * SYNTH.NOISE_MAX * ac * this.rng.gauss();

    let activityMg = 8 + 6 * Math.abs(this.rng.gauss());
    const b = this.burst;
    if (b) {
      const u = t - b.startS;
      const edge = 0.25;
      const env =
        u < edge ? 0.5 - 0.5 * Math.cos((Math.PI * u) / edge) : u > b.durS - edge ? 0.5 - 0.5 * Math.cos((Math.PI * (b.durS - u)) / edge) : 1;
      let s = 0;
      for (let i = 0; i < 3; i++) s += Math.sin(2 * Math.PI * b.freqs[i] * u + b.phases[i]);
      ir += (b.amp * ac * env * s) / 2;
      activityMg += b.activityMg * env * (0.85 + 0.3 * this.rng.next());
    }

    this.n++;
    return { ir: Math.round(ir), activityMg: Math.round(activityMg), moving: b !== null };
  }
}
