/**
 * HALO arm strap pulse pipeline, ported from PpgPipeline in arm_strap_v2.ino
 * (IR channel only, so heart rate without SpO2). Constants and control flow
 * follow the firmware; comments name the firmware behaviour they mirror.
 *
 *   IR sample (50 Hz) -> DC by EMA (tau 1.5 s) -> AC = 2nd-order Butterworth
 *   high-pass 0.5 Hz, then low-pass 4 Hz -> inverted -> alternating peak and
 *   trough search with hysteresis -> beat checks (motion gate, amplitude,
 *   refractory period, IBI range, 30 % from the median) -> once per second:
 *   HR = 60 / median(IBI of the last 10 s), quality score, published value.
 */

export const PPG = {
  FS: 50,
  FINGER_ON_LEVEL: 80_000,
  FINGER_OFF_LEVEL: 60_000,
  CONTACT_SAMPLES: 5,
  DC_TAU_S: 1.5,
  HP_HZ: 0.5,
  LP_HZ: 4.0,
  SETTLE_S: 2.0,
  SETTLE_WIN_S: 1.25,
  THRESH_FRAC: 0.5,
  MIN_DELTA: 2.0,
  ENV_TAU_S: 3.0,
  ENV_MAX_STEP: 3.0,
  REFRACTORY_S: 0.27,
  IBI_MIN_S: 0.27,
  IBI_MAX_S: 2.0,
  IBI_TOL: 0.3,
  LEARN_IBIS: 3,
  GAP_S: 4.0,
  EARLY_RELEARN: 3,
  AMP_RATIO: 2.5,
  RESEED_S: 2.5,
  RESEED_WIN: 100,
  FID_HALF: 1,
  HIST: 8,
  WINDOW_S: 10,
  MIN_BEATS: 4,
  PI_MIN: 0.0005,
  PI_FULL: 0.001,
  PI_MAX: 0.1,
  CV_GOOD: 0.05,
  CV_BAD: 0.25,
  MOT_GOOD_MG: 50,
  MOTION_GATE_MG: 150,
  Q_MIN: 40,
  HOLD_S: 10,
  CAL_TIMEOUT_S: 15,
  OUT_MEDIAN: 5,
  HR_OUT_MIN: 30,
  HR_OUT_MAX: 220,
  RING: 128,
} as const;

/** Median of the first n values (n <= values.length); 0 for n == 0. */
export function median(values: ArrayLike<number>, n = values.length): number {
  if (n <= 0) return 0;
  const s = Array.from({ length: n }, (_, i) => values[i]).sort((a, b) => a - b);
  return n % 2 === 1 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
}

/** 0 at x <= x0, 1 at x >= x1, linear in between. */
function ramp(x: number, x0: number, x1: number): number {
  if (x <= x0) return 0;
  if (x >= x1) return 1;
  return (x - x0) / (x1 - x0);
}

/** 2nd-order Butterworth section (RBJ cookbook, Q = 1/sqrt(2)), transposed direct form II. */
export class Biquad {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  constructor(
    readonly fs: number,
    readonly f0: number,
    readonly highpass: boolean,
  ) {
    const w0 = (2 * Math.PI * f0) / fs;
    const c = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;
    const bEdge = highpass ? (1 + c) / 2 : (1 - c) / 2;
    const bMid = highpass ? -(1 + c) : 1 - c;
    this.b0 = bEdge / a0;
    this.b1 = bMid / a0;
    this.b2 = bEdge / a0;
    this.a1 = (-2 * c) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  clear(): void {
    this.z1 = 0;
    this.z2 = 0;
  }

  step(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  /** Magnitude of the frequency response at f Hz. */
  gain(f: number): number {
    const w = (2 * Math.PI * f) / this.fs;
    const c1 = Math.cos(w);
    const s1 = Math.sin(w);
    const c2 = Math.cos(2 * w);
    const s2 = Math.sin(2 * w);
    const nRe = this.b0 + this.b1 * c1 + this.b2 * c2;
    const nIm = -(this.b1 * s1 + this.b2 * s2);
    const dRe = 1 + this.a1 * c1 + this.a2 * c2;
    const dIm = -(this.a1 * s1 + this.a2 * s2);
    return Math.hypot(nRe, nIm) / Math.hypot(dRe, dIm);
  }
}

/** The band-pass as the firmware cascades it: high-pass, then low-pass. */
export function bandPassGain(f: number, fs: number = PPG.FS): number {
  return new Biquad(fs, PPG.HP_HZ, true).gain(f) * new Biquad(fs, PPG.LP_HZ, false).gain(f);
}

/** What happened to a candidate beat. */
export type BeatVerdict =
  | "accepted" // IBI stored
  | "reference" // first beat after a restart, no IBI yet
  | "restart" // too slow, or probably after a missed beat: becomes the new reference
  | "motion" // motion gate open
  | "artifact" // amplitude 2.5x above or below the recent median
  | "refractory" // within 0.27 s of the reference beat
  | "early"; // more than 30 % shorter than the median IBI

export function beatCounts(verdict: BeatVerdict): boolean {
  return verdict === "accepted" || verdict === "reference" || verdict === "restart";
}

export interface BeatEvent {
  /** Sample index since contact, with the parabolic sub-sample part. */
  t: number;
  /** Integer sample index of the peak, for drawing. */
  index: number;
  /** Filtered (inverted AC) value at the peak. */
  value: number;
  verdict: BeatVerdict;
  /** Interval to the reference beat, when the check got that far. */
  ibiS?: number;
}

export interface SecondReport {
  /** Seconds since contact. */
  timeS: number;
  hrValid: boolean;
  /** 60 / median IBI of the accepted beats in the window, 0 when not valid. */
  hrEstimate: number;
  quality: number;
  published: boolean;
  /** Value the arm strap would send: -1 calibrating, 0 no value, else bpm. */
  heartRate: number;
  /** HR held or suppressed because of motion (ARM_FLAG_PPG_MOTION). */
  motionFlag: boolean;
  /** IBIs inside the 10 s window that passed the 30 % rule. */
  beatsInWindow: number;
}

export interface PpgListener {
  onBeat?(event: BeatEvent): void;
  onSecond?(report: SecondReport): void;
}

/** Output stage: -1 until the first valid value (max 15 s), then the median of the last 5, 0 after 10 s without one. */
class PpgOutput {
  private hist: number[] = [];
  private everValid = false;
  private lastValidS = 0;
  value = 0;

  reset(): void {
    this.hist = [];
    this.everValid = false;
    this.lastValidS = 0;
    this.value = 0;
  }

  start(): void {
    this.reset();
    this.value = -1;
  }

  step(valid: boolean, v: number, nowS: number, lo: number, hi: number): void {
    if (valid) {
      this.hist.push(v);
      if (this.hist.length > PPG.OUT_MEDIAN) this.hist.shift();
      this.everValid = true;
      this.lastValidS = nowS;
    }
    if (!this.everValid) {
      this.value = nowS < PPG.CAL_TIMEOUT_S ? -1 : 0;
      return;
    }
    if (nowS - this.lastValidS >= PPG.HOLD_S) {
      this.hist = [];
      this.value = 0;
      return;
    }
    this.value = Math.min(hi, Math.max(lo, Math.round(median(this.hist))));
  }
}

const RING = PPG.RING;
const ring = (i: number) => ((i % RING) + RING) % RING;

export interface PpgPipelineOptions {
  /** Turn the motion gate off to see what motion does to the beat detector. */
  motionGating?: boolean;
  listener?: PpgListener;
}

export class PpgPipeline {
  readonly tbase = 1 / PPG.FS;
  motionGating: boolean;
  listener: PpgListener | undefined;

  private readonly dcAlpha = 1 - Math.exp(-1 / (PPG.FS * PPG.DC_TAU_S));
  private readonly envDecay = Math.exp(-1 / (PPG.FS * PPG.ENV_TAU_S));
  private readonly settleN = Math.round(PPG.SETTLE_S * PPG.FS);
  private readonly settleWinN = Math.round((PPG.SETTLE_S - PPG.SETTLE_WIN_S) * PPG.FS);

  private dc = 0;
  private hp = new Biquad(PPG.FS, PPG.HP_HZ, true);
  private lp = new Biquad(PPG.FS, PPG.LP_HZ, false);

  private contact = false;
  private contactRun = 0;
  /** Samples since contact. */
  private n = 0;
  private secN = 0;
  private pIr = new Float64Array(RING);

  private detecting = false;
  private lookPeak = false;
  private haveValley = false;
  private env = 0;
  private setMax = -Infinity;
  private setMin = Infinity;
  private mx = 0;
  private mn = 0;
  private valleyVal = 0;
  private mxIdx = 0;
  private mnIdx = 0;
  private valleyIdx = 0;
  private lastPeakN = 0;

  private haveRef = false;
  private haveAccept = false;
  private refT = 0;
  private lastAcceptT = 0;

  // Accepted beats (cleared when re-learning).
  private ibi: number[] = [];
  private ibiT: number[] = [];
  private beatPi: number[] = [];
  // Amplitudes of accepted beats, kept across re-learning.
  private ampVal: number[] = [];
  private ampT: number[] = [];
  /** Last 8 candidate beats; bit set = ignored as too early. */
  private early = 0;
  private earlyN = 0;

  private act = 0;
  private gatedNow = false;
  private gatedSec = false;
  private motionHold = false;
  private gateEndS = 0;
  private hrOut = new PpgOutput();
  private qLast = 0;

  /** Filtered (inverted AC) value of the latest sample, NaN without contact. */
  lastFiltered = Number.NaN;
  /** The latest sample was inside the motion gate. */
  lastGated = false;
  /** Latest once-per-second report. */
  lastReport: SecondReport | null = null;
  counts = { seen: 0, accepted: 0, rejected: 0 };

  constructor(options: PpgPipelineOptions = {}) {
    this.motionGating = options.motionGating ?? true;
    this.listener = options.listener;
  }

  get hasContact(): boolean {
    return this.contact;
  }

  /** Samples since contact; the index the next sample will get. */
  get sampleIndex(): number {
    return this.n;
  }

  /** One FIFO sample: IR counts and the IMU activity level in milli-g. */
  push(irRaw: number, activityMg: number): void {
    this.act = activityMg;
    const want = this.contact ? irRaw >= PPG.FINGER_OFF_LEVEL : irRaw >= PPG.FINGER_ON_LEVEL;
    if (want !== this.contact) {
      if (++this.contactRun >= PPG.CONTACT_SAMPLES) {
        this.contactRun = 0;
        if (want) this.startContact(irRaw);
        else this.stopContact();
      }
    } else {
      this.contactRun = 0;
    }
    if (this.contact) {
      this.sample(irRaw);
    } else {
      this.lastFiltered = Number.NaN;
      this.lastGated = false;
    }
  }

  private stopContact(): void {
    this.contact = false;
    this.n = 0;
    this.secN = 0;
    this.detecting = false;
    this.lookPeak = false;
    this.haveValley = false;
    this.lastPeakN = 0;
    this.haveRef = false;
    this.haveAccept = false;
    this.refT = 0;
    this.lastAcceptT = 0;
    this.ibi = [];
    this.ibiT = [];
    this.beatPi = [];
    this.ampVal = [];
    this.ampT = [];
    this.early = 0;
    this.earlyN = 0;
    this.gatedNow = false;
    this.gatedSec = false;
    this.motionHold = false;
    this.gateEndS = 0;
    this.hrOut.reset();
    this.qLast = 0;
    this.lastReport = null;
  }

  private startContact(irv: number): void {
    this.stopContact();
    this.contact = true;
    this.dc = irv;
    this.hp.clear();
    this.lp.clear();
    this.env = 0;
    this.setMax = -Infinity;
    this.setMin = Infinity;
    this.hrOut.start();
  }

  private at(i: number): number {
    return this.pIr[ring(i)];
  }

  /** Mean of 2 * FID_HALF + 1 samples around i. */
  private level(i: number): number {
    let s = 0;
    for (let d = -PPG.FID_HALF; d <= PPG.FID_HALF; d++) s += this.at(i + d);
    return s / (2 * PPG.FID_HALF + 1);
  }

  private ageS(t: number): number {
    return (this.n - t) * this.tbase;
  }

  /** Median amplitude of the beats accepted in the last 10 s; 0 if fewer than 3. */
  private ampReference(): number {
    const a: number[] = [];
    for (let i = this.ampVal.length - 1; i >= 0; i--) {
      if (this.ageS(this.ampT[i]) > PPG.WINDOW_S) break;
      a.push(this.ampVal[i]);
    }
    return a.length >= 3 ? median(a) : 0;
  }

  /** No peak for RESEED_S: the envelope is too high, so re-seed it from the last 2 s. */
  private reseed(p: number): void {
    let lo = p;
    let hi = p;
    for (let d = 1; d < PPG.RESEED_WIN; d++) {
      const v = this.at(this.n - d);
      if (v > hi) hi = v;
      if (v < lo) lo = v;
    }
    this.env = hi - lo;
    this.lookPeak = false;
    this.haveValley = false;
    this.mn = p;
    this.mnIdx = this.n;
    this.lastPeakN = this.n;
  }

  private sample(irv: number): void {
    this.dc += this.dcAlpha * (irv - this.dc);
    // IR falls when blood volume rises, so the pulse signal is -AC.
    const p = -this.lp.step(this.hp.step(irv - this.dc));
    this.pIr[ring(this.n)] = p;
    const gated = this.motionGating && this.act > PPG.MOTION_GATE_MG;
    this.gatedNow = gated;
    this.lastFiltered = p;
    this.lastGated = gated;
    if (gated) this.gatedSec = true;
    else this.env *= this.envDecay; // frozen while motion blocks the beats

    if (this.n < this.settleN) {
      if (this.n >= this.settleWinN) {
        if (p > this.setMax) this.setMax = p;
        if (p < this.setMin) this.setMin = p;
      }
    } else {
      if (!this.detecting) {
        this.detecting = true;
        this.env = this.setMax > this.setMin ? this.setMax - this.setMin : 0;
        this.lookPeak = false;
        this.haveValley = false;
        this.mn = p;
        this.mnIdx = this.n;
        this.lastPeakN = this.n;
      }
      this.detect(p, gated);
      if (gated) this.lastPeakN = this.n; // re-seed only after RESEED_S without motion
      else if ((this.n - this.lastPeakN) * this.tbase > PPG.RESEED_S) this.reseed(p);
    }
    this.n++;
    if (++this.secN >= PPG.FS) {
      this.secN = 0;
      this.secondStep();
    }
  }

  /**
   * Alternating trough/peak search with hysteresis: a peak is the maximum since
   * the last trough, confirmed once the signal falls THRESH_FRAC x envelope
   * below it (and the reverse for troughs). A smaller dicrotic wave is not a beat.
   */
  private detect(p: number, gated: boolean): void {
    const delta = Math.max(PPG.THRESH_FRAC * this.env, PPG.MIN_DELTA);
    if (this.lookPeak) {
      if (p > this.mx) {
        this.mx = p;
        this.mxIdx = this.n;
      } else if (p < this.mx - delta) {
        this.onPeak(gated);
        this.lookPeak = false;
        this.mn = p;
        this.mnIdx = this.n;
      }
    } else if (p < this.mn) {
      this.mn = p;
      this.mnIdx = this.n;
    } else if (p > this.mn + delta) {
      this.haveValley = true;
      this.valleyIdx = this.mnIdx;
      this.valleyVal = this.mn;
      this.lookPeak = true;
      this.mx = p;
      this.mxIdx = this.n;
    }
  }

  private onPeak(gated: boolean): void {
    const k = this.mxIdx;
    const ym = this.at(k - 1);
    const y0 = this.at(k);
    const yp = this.at(k + 1);
    const den = ym - 2 * y0 + yp;
    let frac = 0;
    if (den < 0) {
      // parabolic interpolation of the peak time
      frac = Math.min(0.5, Math.max(-0.5, (0.5 * (ym - yp)) / den));
    }
    this.lastPeakN = this.n;
    let ampOk =
      this.haveValley &&
      this.valleyIdx < k &&
      k + PPG.FID_HALF <= this.n &&
      this.n - this.valleyIdx + PPG.FID_HALF < RING;
    let amp = 0;
    let acIr = 0;
    if (ampOk) {
      amp = this.mx - this.valleyVal;
      acIr = this.level(k) - this.level(this.valleyIdx);
      ampOk = amp > 0 && acIr > 0;
    }
    this.haveValley = false;
    this.onBeat(k + frac, k, y0, gated, ampOk, amp, acIr);
  }

  private relearn(): void {
    this.ibi = [];
    this.ibiT = [];
    this.beatPi = [];
    this.early = 0;
    this.earlyN = 0;
  }

  private noteCandidate(isEarly: boolean): void {
    this.early = ((this.early << 1) | (isEarly ? 1 : 0)) & 0xff;
    if (this.earlyN < 8) this.earlyN++;
  }

  private earlyCount(): number {
    const mask = this.earlyN >= 8 ? 0xff : (1 << this.earlyN) - 1;
    let b = this.early & mask;
    let c = 0;
    while (b) {
      c += b & 1;
      b >>= 1;
    }
    return c;
  }

  private emit(t: number, index: number, value: number, verdict: BeatVerdict, ibiS?: number): void {
    this.counts.seen++;
    if (beatCounts(verdict)) this.counts.accepted++;
    else this.counts.rejected++;
    this.listener?.onBeat?.({ t, index, value, verdict, ibiS });
  }

  private onBeat(t: number, index: number, value: number, gated: boolean, ampOk: boolean, amp: number, acIr: number): void {
    if (gated) {
      // motion: no beats, and no IBI across the burst
      this.haveRef = false;
      this.emit(t, index, value, "motion");
      return;
    }
    if (ampOk) {
      const ref = this.ampReference();
      if (ref > 0 && (amp > PPG.AMP_RATIO * ref || amp * PPG.AMP_RATIO < ref)) {
        this.emit(t, index, value, "artifact"); // ignore it, keep the reference beat
        return;
      }
      const cap = this.env * PPG.ENV_MAX_STEP; // envelope = decaying max of beat amplitudes
      const a = this.env > 0 && amp > cap ? cap : amp;
      if (a > this.env) this.env = a;
    }
    if (!this.haveRef) {
      this.haveRef = true;
      this.refT = t;
      this.emit(t, index, value, "reference");
      return;
    }
    const ibiS = (t - this.refT) * this.tbase;
    if (ibiS < PPG.REFRACTORY_S) {
      this.emit(t, index, value, "refractory", ibiS);
      return;
    }
    if (this.haveAccept && (t - this.lastAcceptT) * this.tbase > PPG.GAP_S) this.relearn();
    if (ibiS > PPG.IBI_MAX_S) {
      this.refT = t; // too slow to be one beat: restart from here
      this.emit(t, index, value, "restart", ibiS);
      return;
    }
    if (this.ibi.length >= PPG.LEARN_IBIS) {
      const med = median(this.ibi);
      if (ibiS < med * (1 - PPG.IBI_TOL)) {
        // extra peak (noise, dicrotic wave): keep the reference
        this.noteCandidate(true);
        if (this.earlyCount() >= PPG.EARLY_RELEARN) this.relearn();
        this.emit(t, index, value, "early", ibiS);
        return;
      }
      if (ibiS > med * (1 + PPG.IBI_TOL)) {
        // probably a missed beat: restart from this one
        this.noteCandidate(false);
        this.refT = t;
        this.emit(t, index, value, "restart", ibiS);
        return;
      }
    }
    this.noteCandidate(false);
    this.ibi.push(ibiS);
    this.ibiT.push(t);
    this.beatPi.push(ampOk && this.dc > 0 ? acIr / this.dc : 0);
    if (this.ibi.length > PPG.HIST) {
      this.ibi.shift();
      this.ibiT.shift();
      this.beatPi.shift();
    }
    if (ampOk) {
      this.ampVal.push(amp);
      this.ampT.push(t);
      if (this.ampVal.length > PPG.HIST) {
        this.ampVal.shift();
        this.ampT.shift();
      }
    }
    this.refT = t;
    this.lastAcceptT = t;
    this.haveAccept = true;
    this.emit(t, index, value, "accepted", ibiS);
  }

  /** Once per second: estimate, score, publish. */
  private secondStep(): void {
    const nowS = this.n * this.tbase;
    const w: number[] = [];
    const wPi: number[] = [];
    for (let i = this.ibi.length - 1; i >= 0; i--) {
      if (this.ageS(this.ibiT[i]) > PPG.WINDOW_S) break;
      w.push(this.ibi[i]);
      wPi.push(this.beatPi[i]);
    }
    // Same 30 % rule as beat acceptance, applied to the window.
    const med0 = median(w);
    const sel: number[] = [];
    const piSel: number[] = [];
    for (let i = 0; i < w.length; i++) {
      if (Math.abs(w[i] - med0) > PPG.IBI_TOL * med0) continue;
      sel.push(w[i]);
      if (wPi[i] > 0) piSel.push(wPi[i]);
    }
    const fresh = this.haveAccept && this.ageS(this.lastAcceptT) <= PPG.GAP_S;
    const hrValid = fresh && sel.length >= PPG.MIN_BEATS;
    let q = 0;
    let hrEst = 0;
    if (hrValid) {
      hrEst = 60 / median(sel);
      const mean = sel.reduce((s, v) => s + v, 0) / sel.length;
      const variance = sel.reduce((s, v) => s + (v - mean) * (v - mean), 0) / sel.length;
      const cv = Math.sqrt(variance) / mean;
      const pi = median(piSel);
      const qCv = 1 - ramp(cv, PPG.CV_GOOD, PPG.CV_BAD);
      const qPi = pi > PPG.PI_MAX ? 0 : ramp(pi, PPG.PI_MIN, PPG.PI_FULL);
      let qMot = 1 - 0.5 * ramp(this.act, PPG.MOT_GOOD_MG, PPG.MOTION_GATE_MG);
      if (this.motionGating && this.act > PPG.MOTION_GATE_MG) qMot = 0;
      q = 100 * qCv * qPi * qMot;
    }
    const published = !this.gatedSec && q >= PPG.Q_MIN;
    this.hrOut.step(published && hrValid, hrEst, nowS, PPG.HR_OUT_MIN, PPG.HR_OUT_MAX);
    if (published && hrValid) this.qLast = Math.round(q);
    if (this.gatedSec) {
      this.motionHold = true;
      this.gateEndS = nowS;
    } else if (this.motionHold && ((published && hrValid) || nowS - this.gateEndS >= PPG.HOLD_S)) {
      this.motionHold = false;
    }
    this.gatedSec = false;

    const report: SecondReport = {
      timeS: nowS,
      hrValid,
      hrEstimate: hrEst,
      quality: hrValid ? q : 0,
      published: published && hrValid,
      heartRate: this.hrOut.value,
      motionFlag: this.gatedNow || this.motionHold,
      beatsInWindow: sel.length,
    };
    this.lastReport = report;
    this.listener?.onSecond?.(report);
  }

  /** Quality of the value being sent (0 when none), like ppgQuality in the arm packet. */
  get publishedQuality(): number {
    return this.hrOut.value > 0 ? this.qLast : 0;
  }
}
