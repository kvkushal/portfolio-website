import type { Viseme } from "./faces";

/**
 * Letters to mouth shapes. Chip has no audio; the mouth only has to move in
 * a believable rhythm while an answer comes in. Rough English rules are
 * enough: digraphs first, then single letters, digits by how they are said,
 * and pauses at spaces and punctuation.
 */

export interface VisemeCue {
  viseme: Viseme;
  ms: number;
}

export interface VisemeOptions {
  /** Speaking rate multiplier. 1 is about 15 characters a second. */
  rate?: number;
  /**
   * Upper bound for the whole sequence. Longer text is spoken faster (up to
   * 1.8×) and then cut, ending on a closed mouth.
   */
  maxMs?: number;
}

const VOWEL_MS = 105;
const CONSONANT_MS = 68;
const DIGIT_MS = 85;
const MIN_CUE_MS = 40;
const MAX_SOUND_MS = 240;
const MAX_REST_MS = 460;

type Unit = { visemes: readonly Viseme[]; ms: number };

const DIGRAPHS: ReadonlyArray<readonly [string, readonly Viseme[], number]> = [
  ["th", ["l"], CONSONANT_MS],
  ["sh", ["e"], CONSONANT_MS],
  ["ch", ["e"], CONSONANT_MS],
  ["ph", ["fv"], CONSONANT_MS],
  ["wh", ["u"], CONSONANT_MS],
  ["qu", ["u", "e"], CONSONANT_MS],
  ["ck", ["e"], CONSONANT_MS],
  ["ng", ["l"], CONSONANT_MS],
  ["oo", ["u"], VOWEL_MS],
  ["ee", ["e"], VOWEL_MS],
  ["ea", ["e"], VOWEL_MS],
  ["ou", ["o"], VOWEL_MS],
  ["ow", ["o"], VOWEL_MS],
  ["ai", ["a"], VOWEL_MS],
  ["ay", ["a"], VOWEL_MS],
];

const VOWELS: Readonly<Record<string, Viseme>> = { a: "a", e: "e", i: "e", o: "o", u: "u", y: "e" };

const CONSONANTS: Readonly<Record<string, Viseme>> = {
  m: "mbp",
  b: "mbp",
  p: "mbp",
  f: "fv",
  v: "fv",
  w: "u",
  q: "u",
  r: "u",
  l: "l",
  t: "l",
  d: "l",
  n: "l",
  c: "e",
  g: "e",
  k: "e",
  s: "e",
  z: "e",
  x: "e",
  j: "e",
  h: "a",
};

/** How each digit is said, roughly: "three" is l-e, "seven" e-fv. */
const DIGITS: Readonly<Record<string, readonly Viseme[]>> = {
  "0": ["e", "o"],
  "1": ["u", "l"],
  "2": ["l", "u"],
  "3": ["l", "e"],
  "4": ["fv", "o"],
  "5": ["fv", "a"],
  "6": ["e", "e"],
  "7": ["e", "fv"],
  "8": ["a", "l"],
  "9": ["l", "a"],
};

const PAUSES: Readonly<Record<string, number>> = {
  " ": 55,
  "\t": 55,
  ",": 190,
  ";": 200,
  ":": 200,
  ".": 320,
  "!": 320,
  "?": 320,
  "\n": 300,
  "-": 110,
  "–": 130,
  "—": 160,
  "·": 120,
  "/": 70,
  "(": 60,
  ")": 60,
};

const isDigit = (ch: string | undefined): boolean => ch !== undefined && ch >= "0" && ch <= "9";
const isLetter = (ch: string): boolean => /\p{L}/u.test(ch);

function tokenize(text: string): Unit[] {
  // Strip accents so "é" counts as "e"; lowercase for the tables.
  const s = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const units: Unit[] = [];
  let i = 0;
  let foreign = 0;
  while (i < s.length) {
    const ch = s[i];
    const pair = s.slice(i, i + 2);
    const digraph = DIGRAPHS.find(([d]) => d === pair);
    if (digraph) {
      units.push({ visemes: digraph[1], ms: digraph[2] });
      i += 2;
      continue;
    }
    if (VOWELS[ch]) {
      units.push({ visemes: [VOWELS[ch]], ms: VOWEL_MS });
    } else if (CONSONANTS[ch]) {
      units.push({ visemes: [CONSONANTS[ch]], ms: CONSONANT_MS });
    } else if (isDigit(ch)) {
      units.push({ visemes: DIGITS[ch], ms: DIGIT_MS });
    } else if ((ch === "." || ch === ",") && isDigit(s[i - 1]) && isDigit(s[i + 1])) {
      // "369.7" is said "three six nine point seven"; "7,950" runs on.
      if (ch === ".") units.push({ visemes: ["mbp", "o", "l"], ms: DIGIT_MS });
    } else if (ch === "%") {
      units.push({ visemes: ["mbp", "e", "l"], ms: DIGIT_MS });
    } else if (Object.hasOwn(PAUSES, ch)) {
      units.push({ visemes: ["rest"], ms: PAUSES[ch] });
    } else if (isLetter(ch)) {
      // Other scripts: alternate open and closed so the rhythm stays plausible.
      units.push({ visemes: [foreign++ % 2 === 0 ? "a" : "l"], ms: CONSONANT_MS + 12 });
    }
    // Anything else (quotes, apostrophes, symbols) is silent.
    i += 1;
  }
  return units;
}

/** Turn text into timed mouth shapes. Pure; safe to call on every streamed chunk. */
export function textToVisemes(text: string, options: VisemeOptions = {}): VisemeCue[] {
  const rate = options.rate && options.rate > 0 ? options.rate : 1;
  const cues: VisemeCue[] = [];

  for (const unit of tokenize(text)) {
    const each = unit.ms / unit.visemes.length;
    for (const viseme of unit.visemes) {
      const last = cues[cues.length - 1];
      if (last && last.viseme === viseme) {
        // Hold the shape instead of re-triggering it.
        last.ms = Math.min(last.ms + each, viseme === "rest" ? MAX_REST_MS : MAX_SOUND_MS);
      } else {
        cues.push({ viseme, ms: each });
      }
    }
  }

  // Drop a leading pause; always end on a closed mouth.
  while (cues.length && cues[0].viseme === "rest") cues.shift();
  if (!cues.length) return cues;
  const tail = cues[cues.length - 1];
  if (tail.viseme !== "rest") cues.push({ viseme: "rest", ms: 160 });

  let speed = rate;
  const natural = cues.reduce((sum, c) => sum + c.ms, 0);
  if (options.maxMs && natural / speed > options.maxMs) {
    speed = Math.min(1.8, natural / options.maxMs);
  }
  for (const cue of cues) cue.ms = Math.max(MIN_CUE_MS, Math.round(cue.ms / speed));

  if (options.maxMs) {
    let total = 0;
    for (let i = 0; i < cues.length; i++) {
      total += cues[i].ms;
      if (total > options.maxMs) {
        cues.length = i;
        if (cues.length && cues[cues.length - 1].viseme !== "rest") cues.push({ viseme: "rest", ms: 160 });
        break;
      }
    }
  }
  return cues;
}

export function visemeDuration(cues: readonly VisemeCue[]): number {
  return cues.reduce((sum, c) => sum + c.ms, 0);
}
