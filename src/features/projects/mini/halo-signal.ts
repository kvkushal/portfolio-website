import { prng } from "./math";

/**
 * A simulated arm-strap pulse signal for the HALO mini visual, run through the
 * same filter the firmware uses: a second-order Butterworth band-pass from 0.5
 * to 4 Hz (high-pass then low-pass), at 50 samples a second
 * (docs/CONTENT-SOURCES.md, HALO additions). The loop opens with arm motion,
 * when the firmware gates beats and holds the last heart rate; then the beats
 * come through clean and a rate is published from the median beat interval
 * once 4 beats are in. The input is synthetic, so the visual is badged SIM.
 */

export const HALO_SIGNAL = {
  fs: 50,
  loopSeconds: 12,
  sweepSeconds: 6,
  /** Motion ends (fully) at this time in the loop. */
  motionEnd: 3.6,
  rateBpm: 72,
  /** Beats needed before a rate is published. */
  minBeats: 4,
  hpHz: 0.5,
  lpHz: 4,
} as const;

/** Biquad, RBJ cookbook, Q = 1/sqrt(2): one Butterworth section. */
class Biquad {
  private b0: number;
  private b1: number;
  private b2: number;
  private a1: number;
  private a2: number;
  private z1 = 0;
  private z2 = 0;

  constructor(fs: number, f0: number, highpass: boolean) {
    const w0 = (2 * Math.PI * f0) / fs;
    const c = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;
    const edge = highpass ? (1 + c) / 2 : (1 - c) / 2;
    this.b0 = edge / a0;
    this.b1 = (highpass ? -(1 + c) : 1 - c) / a0;
    this.b2 = edge / a0;
    this.a1 = (-2 * c) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  step(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** Motion level in the loop: 1 while the arm moves, easing to 0 by motionEnd. */
export function motionAt(t: number): number {
  const loopT = ((t % HALO_SIGNAL.loopSeconds) + HALO_SIGNAL.loopSeconds) % HALO_SIGNAL.loopSeconds;
  const fadeStart = HALO_SIGNAL.motionEnd - 1;
  if (loopT < fadeStart) return 1;
  if (loopT < HALO_SIGNAL.motionEnd) return 0.5 * (1 + Math.cos((Math.PI * (loopT - fadeStart)) / 1));
  return 0;
}

function pulseShape(phase: number): number {
  const systole = Math.exp(-((phase - 0.2) ** 2) / (2 * 0.06 ** 2));
  const dicrotic = 0.33 * Math.exp(-((phase - 0.47) ** 2) / (2 * 0.08 ** 2));
  return systole + dicrotic;
}

export interface HaloTrace {
  fs: number;
  /** Band-passed signal for one loop, scaled so clean beats peak near 0.8. */
  samples: Float32Array;
  /** Motion level per sample, 0..1. */
  motion: Float32Array;
  /** Sample indices of accepted beats. */
  beats: number[];
  /** Published rate at each sample; NaN until the first one is published in a loop. */
  bpm: Float32Array;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}

export function buildHaloTrace(seed = 11): HaloTrace {
  const { fs, loopSeconds, rateBpm } = HALO_SIGNAL;
  const n = fs * loopSeconds;
  const rand = prng(seed);
  const gauss = () => {
    const u = Math.max(1e-9, rand());
    const v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  // Two identical loops; the filter warms up on the first and we keep the second.
  const hp = new Biquad(fs, HALO_SIGNAL.hpHz, true);
  const lp = new Biquad(fs, HALO_SIGNAL.lpHz, false);
  const out = new Float32Array(n);
  const motion = new Float32Array(n);
  const phases = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
  let phase = 0.1;
  let rr = 60 / rateBpm;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const dt = 1 / fs;
      phase += dt / rr;
      if (phase >= 1) {
        phase -= 1;
        rr = (60 / rateBpm) * (1 + 0.025 * Math.sin(2 * Math.PI * 0.25 * t) + 0.012 * gauss());
      }
      const m = motionAt(t);
      const pulse = pulseShape(phase);
      const wander = 0.45 * Math.sin(2 * Math.PI * 0.21 * t);
      // Arm motion: a few irregular low-frequency swings plus jitter, inside the pass band.
      const swing = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.37 * t + phases[2]);
      const artefact =
        m *
        (0.75 * swing * Math.sin(2 * Math.PI * 1.25 * t + phases[0]) +
          0.45 * Math.sin(2 * Math.PI * 2.35 * t + phases[1] + 0.8 * Math.sin(2 * Math.PI * 0.5 * t)) +
          0.3 * Math.sin(2 * Math.PI * 0.9 * t + phases[2]) +
          0.22 * gauss());
      const raw = pulse + wander + 0.05 * gauss() + artefact;
      const y = lp.step(hp.step(raw));
      if (pass === 1) {
        out[i] = y;
        motion[i] = m;
      }
    }
  }

  // Scale on the clean part so beats peak near 0.8.
  let peak = 0;
  for (let i = 0; i < n; i++) if (motion[i] === 0) peak = Math.max(peak, Math.abs(out[i]));
  const scale = peak > 0 ? 0.8 / peak : 1;
  for (let i = 0; i < n; i++) out[i] *= scale;

  // Beat detection on the clean signal: local maxima above half the peak, 0.3 s apart.
  const beats: number[] = [];
  const refractory = Math.round(0.3 * fs);
  for (let i = 2; i < n - 2; i++) {
    if (motion[i] > 0.02) continue;
    const v = out[i];
    if (v < 0.4) continue;
    if (v >= out[i - 1] && v > out[i + 1] && v >= out[i - 2] && v > out[i + 2]) {
      if (beats.length && i - beats[beats.length - 1] < refractory) continue;
      beats.push(i);
    }
  }

  // Published rate: median of the last 8 intervals once minBeats beats are in.
  const bpm = new Float32Array(n).fill(Number.NaN);
  let current = Number.NaN;
  let k = 0;
  for (let i = 0; i < n; i++) {
    while (k < beats.length && beats[k] <= i) k++;
    if (k >= HALO_SIGNAL.minBeats) {
      const recent = beats.slice(Math.max(0, k - 9), k);
      const ibis = recent.slice(1).map((b, j) => (b - recent[j]) / fs);
      current = 60 / median(ibis);
    }
    bpm[i] = current;
  }

  return { fs, samples: out, motion, beats, bpm };
}
