/**
 * Pure signal helpers for the site's sound: seeded noise, envelope curves,
 * the room impulse, the output ceiling curve and the harmonic recipes for the
 * room hum. No Web Audio here, so all of it is unit-tested in Node.
 */

/** A plain float buffer (what AudioBuffer and WaveShaperNode accept). */
export type F32 = Float32Array<ArrayBuffer>;

export const dbToGain = (db: number): number => 10 ** (db / 20);
export const gainToDb = (g: number): number => (g > 0 ? 20 * Math.log10(g) : -Infinity);

/** Deterministic PRNG (mulberry32), so every visit gets the same noise. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function peakOf(data: Float32Array): number {
  let p = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i]);
    if (v > p) p = v;
  }
  return p;
}

export function rmsOf(data: Float32Array, from = 0, to = data.length): number {
  let s = 0;
  const n = Math.max(1, to - from);
  for (let i = from; i < to; i++) s += data[i] * data[i];
  return Math.sqrt(s / n);
}

/** Scale in place so the RMS is `rms`. */
export function normalizeRms(data: F32, rms: number): F32 {
  const r = rmsOf(data);
  if (r > 0) {
    const k = rms / r;
    for (let i = 0; i < data.length; i++) data[i] *= k;
  }
  return data;
}

/**
 * Make a buffer loop without a seam: the last `fade` samples are crossfaded
 * (equal power) into the first ones, then dropped, so sample N-1 runs into
 * sample 0 the way the signal itself would.
 */
export function makeLoopable(data: F32, fade: number): F32 {
  const n = data.length - fade;
  if (fade <= 0 || n <= fade) return data;
  const out = new Float32Array(n);
  out.set(data.subarray(0, n));
  for (let i = 0; i < fade; i++) {
    const x = (i + 0.5) / fade;
    const a = Math.sin((x * Math.PI) / 2); // head fades in
    const b = Math.cos((x * Math.PI) / 2); // tail fades out
    out[i] = data[i] * a + data[n + i] * b;
  }
  return out;
}

export function whiteNoise(length: number, seed: number): F32 {
  const rnd = mulberry32(seed);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rnd() * 2 - 1;
  return out;
}

/** Pink noise (Paul Kellet's refined filter), -3 dB per octave. */
export function pinkNoise(length: number, seed: number): F32 {
  const rnd = mulberry32(seed);
  const out = new Float32Array(length);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const w = rnd() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
  return out;
}

/**
 * Brown (red) noise, -6 dB per octave: leaky-integrated white noise. The leak
 * keeps it from wandering; a DC blocker removes what is left.
 */
export function brownNoise(length: number, seed: number): F32 {
  const rnd = mulberry32(seed);
  const out = new Float32Array(length);
  let y = 0;
  let dcIn = 0;
  let dcOut = 0;
  for (let i = 0; i < length; i++) {
    y = 0.996 * y + (rnd() * 2 - 1) * 0.06;
    // one-pole DC blocker, corner about 3 Hz at 48 kHz
    dcOut = y - dcIn + 0.9996 * dcOut;
    dcIn = y;
    out[i] = dcOut;
  }
  return out;
}

/** Raised-cosine (Hann) window, 0 -> 1 -> 0. Used as a click-free envelope curve. */
export function hannCurve(n: number): F32 {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return out;
}

/**
 * Output ceiling for a WaveShaperNode: exactly linear up to `knee`, then a
 * tanh shoulder that approaches `ceiling` and never reaches it. Inputs past
 * +-1 clamp to the curve's ends, so the output can never exceed `ceiling`.
 */
export function ceilingCurve(n: number, knee: number, ceiling: number): F32 {
  const out = new Float32Array(n);
  const span = ceiling - knee;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const ax = Math.abs(x);
    const y = ax <= knee ? ax : knee + span * Math.tanh((ax - knee) / span);
    out[i] = Math.sign(x) * y;
  }
  return out;
}

export interface RoomOptions {
  seconds: number;
  /** Time for the diffuse tail to fall 60 dB. */
  rt60: number;
  predelay: number;
  /** Early reflections: [delay in s, gain]. */
  early: readonly (readonly [number, number])[];
  /** 0..1: how quickly the highs die away compared with the lows. */
  damping: number;
  seed: number;
}

/**
 * A small concrete room (the garage) as a stereo impulse: a handful of early
 * reflections off the bench, floor and walls, then a short decorrelated tail
 * that loses its top end as it decays. Normalised to unit energy per channel,
 * so the send level alone sets how much room there is.
 */
export function roomImpulse(sampleRate: number, o: RoomOptions): [F32, F32] {
  const length = Math.max(1, Math.round(o.seconds * sampleRate));
  const channels: [F32, F32] = [new Float32Array(length), new Float32Array(length)];
  channels.forEach((ch, c) => {
    const rnd = mulberry32(o.seed + c * 7919);
    const pre = Math.round(o.predelay * sampleRate);
    let lp = 0;
    for (let i = pre; i < length; i++) {
      const t = (i - pre) / sampleRate;
      const decay = Math.exp((-6.91 * t) / o.rt60);
      // the tail gets darker over time: a one-pole lowpass whose corner falls
      const a = Math.min(0.97, 0.15 + o.damping * (t / o.seconds) * 1.6);
      lp = lp * a + (rnd() * 2 - 1) * (1 - a);
      // fade the first 3 ms in so the tail does not start with a step
      const onset = Math.min(1, t / 0.003);
      ch[i] = lp * decay * onset;
    }
    for (const [delay, gain] of o.early) {
      const at = Math.round((delay + (c === 0 ? 0 : 0.0007)) * sampleRate);
      // each reflection is a short smoothed pulse, not a single-sample spike
      for (let k = -3; k <= 3; k++) {
        const idx = at + k;
        if (idx >= 0 && idx < length) ch[idx] += gain * (0.5 + 0.5 * Math.cos((Math.PI * k) / 4)) * (c === 0 ? 1 : 0.9);
      }
    }
    let energy = 0;
    for (let i = 0; i < length; i++) energy += ch[i] * ch[i];
    const k = energy > 0 ? 1 / Math.sqrt(energy) : 0;
    for (let i = 0; i < length; i++) ch[i] *= k;
    // last 20 ms fade to zero so the impulse ends cleanly
    const tail = Math.min(length, Math.round(0.02 * sampleRate));
    for (let i = 0; i < tail; i++) ch[length - 1 - i] *= i / tail;
  });
  return channels;
}

/**
 * Harmonic amplitudes (index 1 = fundamental) for a PeriodicWave.
 * - mains: 50 Hz hum as a transformer and a ground loop make it, strongest at
 *   twice the line frequency (magnetostriction), with a few upper harmonics
 *   that small speakers can actually reproduce.
 * - buzz: a magnetic-ballast tube at 100 Hz, many harmonics, odd ones louder.
 */
export function harmonics(kind: "mains" | "buzz"): F32 {
  if (kind === "mains") {
    const a = new Float32Array(9);
    a[1] = 0.42; // 50 Hz
    a[2] = 1; // 100 Hz
    a[3] = 0.34; // 150 Hz
    a[4] = 0.26; // 200 Hz
    a[5] = 0.08;
    a[6] = 0.12; // 300 Hz
    a[8] = 0.05;
    return a;
  }
  const n = 40;
  const a = new Float32Array(n + 1);
  for (let k = 1; k <= n; k++) a[k] = (k % 2 === 1 ? 1.25 : 0.8) / k ** 0.75;
  return a;
}

/** Equal-tempered pitch from the site's tuning: A = 433 Hz, for the 433 MHz LoRa band. */
export const TUNING_A = 433;
export const pitch = (semitones: number): number => TUNING_A * 2 ** (semitones / 12);
