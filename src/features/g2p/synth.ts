/**
 * A small formant-style synthesiser that draws a plausible speech waveform
 * for a word from its phonemes, as an illustration for the radio scope. It
 * does not come from the project's VITS models and never plays audio.
 *
 * Each written syllable becomes onset consonants, one vowel nucleus and any
 * nasal or visarga coda. The lexicon writes an inherent "a" after every
 * consonant; the synthesiser drops it before a vowel sign, inside conjuncts
 * and at the end of a word, the way the words are spoken.
 */

export interface SynthResult {
  sampleRate: number;
  samples: Float32Array;
  /** Time span of each input syllable, in seconds. */
  spans: { start: number; end: number }[];
  duration: number;
  /** RMS level per frame, scaled so the loudest frame is 1. */
  envelope: Float32Array;
  /** Seconds per envelope frame. */
  frame: number;
}

type Manner =
  | "vowel"
  | "nasal"
  | "stop"
  | "stopAsp"
  | "stopVoiced"
  | "stopVoicedAsp"
  | "affricate"
  | "fricative"
  | "voicedFricative"
  | "breath"
  | "approximant"
  | "tap";

interface Phone {
  manner: Manner;
  dur: number;
  amp: number;
  /** First two formants in Hz for voiced sounds. */
  f1?: number;
  f2?: number;
}

const VOWEL_FORMANTS: Record<string, readonly [number, number, number, number]> = {
  // symbol: F1, F2, duration (s), amplitude
  a: [650, 1250, 0.08, 0.95],
  aa: [750, 1300, 0.14, 1],
  i: [320, 2250, 0.075, 0.75],
  ii: [290, 2400, 0.13, 0.8],
  u: [340, 850, 0.075, 0.72],
  uu: [310, 780, 0.13, 0.78],
  e: [450, 2000, 0.12, 0.85],
  ee: [450, 2000, 0.12, 0.85],
  ei: [600, 1800, 0.14, 0.9],
  ae: [620, 1750, 0.13, 0.9],
  o: [480, 900, 0.13, 0.88],
  ou: [560, 960, 0.14, 0.9],
  ax: [600, 1000, 0.12, 0.9],
};

const VOWELS = new Set(Object.keys(VOWEL_FORMANTS));
const NASALS = new Set(["m", "n", "nx", "ng", "nj"]);
const NASAL_MARKS = new Set(["q", "mq"]);
const STOPS = new Set(["k", "kq", "tx", "t", "p"]);
const STOPS_ASP = new Set(["kh", "txh", "th", "ph"]);
const STOPS_VOICED = new Set(["g", "dx", "d", "b"]);
const STOPS_VOICED_ASP = new Set(["gh", "dxh", "dh", "bh", "jh"]);
const AFFRICATES = new Set(["c", "ch", "j"]);
// ख़ and फ़ are fricatives; ग़ and ज़ voiced fricatives; ड़ and ढ़ flaps.
const FRICATIVES = new Set(["s", "sh", "sx", "f", "khq"]);
const VOICED_FRICATIVES = new Set(["z", "gq"]);
const FLAPS = new Set(["r", "dxq", "dxhq"]);
const APPROXIMANTS: Record<string, readonly [number, number]> = {
  y: [290, 2200],
  l: [360, 1300],
  lx: [380, 1250],
  w: [330, 760],
};

function consonant(symbol: string): Phone {
  if (NASALS.has(symbol)) return { manner: "nasal", dur: 0.065, amp: 0.42, f1: 260, f2: 1050 };
  if (STOPS.has(symbol)) return { manner: "stop", dur: 0.07, amp: 0.62 };
  if (STOPS_ASP.has(symbol)) return { manner: "stopAsp", dur: 0.11, amp: 0.6 };
  if (STOPS_VOICED.has(symbol)) return { manner: "stopVoiced", dur: 0.065, amp: 0.5 };
  if (STOPS_VOICED_ASP.has(symbol)) return { manner: "stopVoicedAsp", dur: 0.1, amp: 0.5 };
  if (AFFRICATES.has(symbol)) return { manner: "affricate", dur: 0.095, amp: 0.45 };
  if (FRICATIVES.has(symbol)) {
    const soft = symbol === "f" || symbol === "khq";
    return { manner: "fricative", dur: soft ? 0.09 : 0.105, amp: soft ? 0.28 : 0.4 };
  }
  if (VOICED_FRICATIVES.has(symbol)) return { manner: "voicedFricative", dur: 0.09, amp: 0.34 };
  if (symbol === "h" || symbol === "hq") return { manner: "breath", dur: 0.065, amp: 0.2 };
  if (FLAPS.has(symbol)) return { manner: "tap", dur: 0.05, amp: 0.55, f1: 450, f2: 1300 };
  const ap = APPROXIMANTS[symbol];
  if (ap) return { manner: "approximant", dur: 0.055, amp: 0.55, f1: ap[0], f2: ap[1] };
  return { manner: "approximant", dur: 0.05, amp: 0.4, f1: 400, f2: 1300 };
}

function vowel(symbol: string, scale = 1): Phone {
  const v = VOWEL_FORMANTS[symbol] ?? VOWEL_FORMANTS.a;
  return { manner: "vowel", f1: v[0], f2: v[1], dur: v[2] * scale, amp: v[3] };
}

/** Phones for one written syllable. */
function syllable(phonemes: readonly string[], wordFinal: boolean): Phone[] {
  const onset: Phone[] = [];
  const coda: Phone[] = [];
  let nucleus: Phone | null = null;
  let inherent = false;

  for (let i = 0; i < phonemes.length; i++) {
    const s = phonemes[i];
    if (s === "rq") {
      // Vocalic r: a tap and a short vowel.
      onset.push({ manner: "tap", dur: 0.045, amp: 0.5, f1: 450, f2: 1300 });
      nucleus = vowel("u", 0.9);
      continue;
    }
    if (NASAL_MARKS.has(s)) {
      coda.push({ manner: "nasal", dur: 0.06, amp: 0.34, f1: 250, f2: 1000 });
      continue;
    }
    if (s === "hq") {
      coda.push({ manner: "breath", dur: 0.07, amp: 0.18 });
      continue;
    }
    if (VOWELS.has(s)) {
      nucleus = vowel(s);
      inherent = false;
      continue;
    }
    onset.push(consonant(s));
    if (phonemes[i + 1] === "a") {
      inherent = true;
      i++;
    }
  }

  if (!nucleus && inherent && !wordFinal) nucleus = vowel("a", 0.8);
  return [...onset, ...(nucleus ? [nucleus] : []), ...coda];
}

/** Deterministic PRNG so a word always draws the same way. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Harmonic amplitudes shaped by two formant peaks. */
function harmonicWeights(f0: number, f1: number, f2: number, count: number): Float32Array {
  const w = new Float32Array(count);
  for (let h = 1; h <= count; h++) {
    const f = h * f0;
    const p1 = 1 / (1 + ((f - f1) / 90) ** 2);
    const p2 = 0.55 / (1 + ((f - f2) / 130) ** 2);
    const tilt = 1 / Math.sqrt(h);
    w[h - 1] = (p1 + p2 + 0.03) * tilt;
  }
  return w;
}

export function synthesize(
  syllables: readonly { phonemes: readonly string[] }[],
  seed: string,
  sampleRate = 8000,
): SynthResult {
  const rand = mulberry32(hash(seed));
  const lead = 0.05;
  const tail = 0.07;

  const groups = syllables.map((s, i) => syllable(s.phonemes, i === syllables.length - 1));
  const total = lead + tail + groups.flat().reduce((t, p) => t + p.dur, 0);
  const n = Math.ceil(total * sampleRate);
  const out = new Float32Array(n);
  const spans: { start: number; end: number }[] = [];

  let t = lead;
  let phase = 0;
  let lowpass = 0;
  let prevNoise = 0;

  const noise = (kind: "hi" | "lo") => {
    const w = rand() * 2 - 1;
    if (kind === "hi") {
      const v = w - 0.92 * prevNoise;
      prevNoise = w;
      return v * 0.6;
    }
    lowpass += 0.25 * (w - lowpass);
    return lowpass * 1.8;
  };

  for (const group of groups) {
    const spanStart = t;
    for (const ph of group) {
      const i0 = Math.round(t * sampleRate);
      const len = Math.max(1, Math.round(ph.dur * sampleRate));
      const ramp = Math.min(len / 3, 0.012 * sampleRate);
      const f1 = ph.f1 ?? 500;
      const f2 = ph.f2 ?? 1500;
      let weights: Float32Array | null = null;
      let weightsF0 = 0;

      for (let k = 0; k < len && i0 + k < n; k++) {
        const time = (i0 + k) / sampleRate;
        // Pitch falls across the word, with a little jitter.
        const f0 = 138 - 34 * (time / total) + (rand() - 0.5) * 1.2;
        if (!weights || Math.abs(f0 - weightsF0) > 3) {
          weights = harmonicWeights(f0, f1, f2, Math.floor(3800 / f0));
          weightsF0 = f0;
        }
        phase += (2 * Math.PI * f0) / sampleRate;
        if (phase > 2 * Math.PI * 1000) phase -= 2 * Math.PI * 1000;

        let voiced = 0;
        if (
          ph.manner === "vowel" ||
          ph.manner === "nasal" ||
          ph.manner === "approximant" ||
          ph.manner === "tap" ||
          ph.manner === "voicedFricative" ||
          ph.manner === "stopVoiced" ||
          ph.manner === "stopVoicedAsp"
        ) {
          for (let h = 0; h < weights.length; h++) voiced += weights[h] * Math.sin((h + 1) * phase);
          voiced *= 0.55;
        }

        const u = k / len;
        const edge = Math.min(1, k / ramp, (len - k) / ramp);
        let v = 0;
        switch (ph.manner) {
          case "vowel":
            v = voiced * (0.88 + 0.12 * Math.sin(u * Math.PI));
            break;
          case "nasal":
          case "approximant":
            v = voiced;
            break;
          case "tap":
            v = voiced * (u > 0.35 && u < 0.6 ? 0.25 : 1);
            break;
          case "stop":
            v = u < 0.8 ? 0 : noise("hi") * Math.exp(-(u - 0.8) * 40);
            break;
          case "stopAsp":
            v = u < 0.5 ? 0 : u < 0.58 ? noise("hi") : noise("lo") * 0.45 * (1 - u);
            break;
          case "stopVoiced":
            v = u < 0.8 ? voiced * 0.12 : noise("hi") * 0.8 * Math.exp(-(u - 0.8) * 35);
            break;
          case "stopVoicedAsp":
            v = u < 0.5 ? voiced * 0.12 : u < 0.56 ? noise("hi") * 0.8 : voiced * 0.5 + noise("lo") * 0.25;
            break;
          case "affricate":
            v = u < 0.4 ? 0 : noise("hi") * (0.5 + 0.5 * Math.sin(((u - 0.4) / 0.6) * Math.PI));
            break;
          case "fricative":
            v = noise("hi") * Math.sin(u * Math.PI);
            break;
          case "voicedFricative":
            v = (noise("hi") * 0.8 + voiced * 0.3) * Math.sin(u * Math.PI);
            break;
          case "breath":
            v = noise("lo") * Math.sin(u * Math.PI);
            break;
        }
        out[i0 + k] += v * ph.amp * edge;
      }
      t += ph.dur;
    }
    spans.push({ start: spanStart, end: t });
  }

  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < n; i++) out[i] = (out[i] / peak) * 0.94;

  const frame = 0.01;
  const per = Math.round(frame * sampleRate);
  const frames = Math.ceil(n / per);
  const envelope = new Float32Array(frames);
  let maxRms = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    let count = 0;
    for (let i = f * per; i < Math.min(n, (f + 1) * per); i++) {
      sum += out[i] * out[i];
      count++;
    }
    envelope[f] = Math.sqrt(sum / Math.max(1, count));
    maxRms = Math.max(maxRms, envelope[f]);
  }
  if (maxRms > 0) for (let f = 0; f < frames; f++) envelope[f] /= maxRms;

  return { sampleRate, samples: out, spans, duration: n / sampleRate, envelope, frame };
}

/** Level at time t (seconds), 0..1. */
export function levelAt(s: SynthResult, t: number): number {
  const i = Math.floor(t / s.frame);
  return i >= 0 && i < s.envelope.length ? s.envelope[i] : 0;
}

/** Min and max per column for drawing `columns` bars. */
export function peaks(s: SynthResult, columns: number): { min: Float32Array; max: Float32Array } {
  const min = new Float32Array(columns);
  const max = new Float32Array(columns);
  const per = s.samples.length / columns;
  for (let c = 0; c < columns; c++) {
    let lo = 0;
    let hi = 0;
    const a = Math.floor(c * per);
    const b = Math.max(a + 1, Math.floor((c + 1) * per));
    for (let i = a; i < b && i < s.samples.length; i++) {
      const v = s.samples[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[c] = lo;
    max[c] = hi;
  }
  return { min, max };
}
