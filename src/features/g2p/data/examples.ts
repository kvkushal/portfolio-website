import { foldSequence, ruleFor, type FoldingRule } from "./rules";
import type { ScriptId } from "./inventory";

/**
 * Example words from the lexicons of https://github.com/kvkushal/Multilingual-g2p
 * (fetched 2026-12-01). Each `lexicon` string is copied verbatim from the
 * line given in `source`; the folded sequence is computed with rules.ts and
 * matches data/multilingual_g2p_clustered.txt for the same word.
 *
 * The lexicon writes every consonant with its inherent "a", including before
 * a vowel sign and in conjuncts: वा is "w a aa", ज्ञा is "j a nj a aa".
 *
 * Romanisation and gloss: English Wiktionary (en.wiktionary.org), fetched
 * 2026-12-01. गूँज is listed there as an alternative form of गूंज.
 */

export type LangId = "hi" | "mr" | "gu";

export interface Language {
  id: LangId;
  name: string;
  /** BCP 47 tag used in the project (hi-IN, mr-IN, gu-IN). */
  tag: string;
  script: ScriptId;
  scriptName: string;
  /** Lexicon entries for the language (CONTENT-SOURCES, G2P-PAPER Table IV). */
  entries: number;
}

export const LANGUAGES: Record<LangId, Language> = {
  hi: { id: "hi", name: "Hindi", tag: "hi-IN", script: "deva", scriptName: "Devanagari", entries: 15623 },
  mr: { id: "mr", name: "Marathi", tag: "mr-IN", script: "deva", scriptName: "Devanagari", entries: 22454 },
  gu: { id: "gu", name: "Gujarati", tag: "gu-IN", script: "gujr", scriptName: "Gujarati", entries: 16676 },
};

export interface ExampleSegment {
  /** One written syllable (akshara). */
  text: string;
  /** Its baseline phonemes. */
  phonemes: readonly string[];
  /** The same phonemes after folding. */
  folded: readonly string[];
}

export interface FoldChange {
  /** Index into the phoneme sequence. */
  index: number;
  rule: FoldingRule;
}

export interface G2PExample {
  id: string;
  lang: LangId;
  word: string;
  romanisation: string;
  gloss: string;
  segments: readonly ExampleSegment[];
  /** Baseline phonemes, exactly as in the lexicon. */
  baseline: readonly string[];
  folded: readonly string[];
  changes: readonly FoldChange[];
  source: { file: string; line: number };
}

interface RawExample {
  id: string;
  lang: LangId;
  word: string;
  romanisation: string;
  gloss: string;
  /** [akshara, its phonemes] */
  segments: readonly (readonly [string, string])[];
  /** Phoneme column of the lexicon line, verbatim. */
  lexicon: string;
  source: { file: string; line: number };
}

const RAW: readonly RawExample[] = [
  {
    id: "hi-avaz",
    lang: "hi",
    word: "आवाज़",
    romanisation: "āvāz",
    gloss: "voice",
    segments: [
      ["आ", "aa"],
      ["वा", "w a aa"],
      ["ज़", "z a"],
    ],
    lexicon: "aa w a aa z a",
    source: { file: "data/g2p_hi.txt", line: 1086 },
  },
  {
    id: "hi-gunj",
    lang: "hi",
    word: "गूँज",
    romanisation: "gūñj",
    gloss: "echo",
    segments: [
      ["गूँ", "g a uu mq"],
      ["ज", "j a"],
    ],
    lexicon: "g a uu mq j a",
    source: { file: "data/g2p_hi.txt", line: 3854 },
  },
  {
    id: "hi-xabar",
    lang: "hi",
    word: "ख़बर",
    romanisation: "xabar",
    gloss: "news",
    segments: [
      ["ख़", "khq a"],
      ["ब", "b a"],
      ["र", "r a"],
    ],
    lexicon: "khq a b a r a",
    source: { file: "data/g2p_hi.txt", line: 3209 },
  },
  {
    id: "mr-bolne",
    lang: "mr",
    word: "बोलणे",
    romanisation: "bolṇe",
    gloss: "to speak",
    segments: [
      ["बो", "b a o"],
      ["ल", "l a"],
      ["णे", "nx a ee"],
    ],
    lexicon: "b a o l a nx a ee",
    source: { file: "data/g2p_mr.txt", line: 13888 },
  },
  {
    id: "mr-rushi",
    lang: "mr",
    word: "ऋषी",
    romanisation: "ruṣī",
    gloss: "sage",
    segments: [
      ["ऋ", "rq"],
      ["षी", "sx a ii"],
    ],
    lexicon: "rq sx a ii",
    source: { file: "data/g2p_mr.txt", line: 2414 },
  },
  {
    id: "mr-vel",
    lang: "mr",
    word: "वेळ",
    romanisation: "veḷ",
    gloss: "time",
    segments: [
      ["वे", "w a ee"],
      ["ळ", "lx a"],
    ],
    lexicon: "w a ee lx a",
    source: { file: "data/g2p_mr.txt", line: 19025 },
  },
  {
    id: "gu-sambhalvu",
    lang: "gu",
    word: "સાંભળવું",
    romanisation: "sā̃bhaḷvũ",
    gloss: "to listen",
    segments: [
      ["સાં", "s a aa q"],
      ["ભ", "bh a"],
      ["ળ", "lx a"],
      ["વું", "w a u q"],
    ],
    lexicon: "s a aa q bh a lx a w a u q",
    source: { file: "data/g2p_gu.txt", line: 15291 },
  },
  {
    id: "gu-bhasha",
    lang: "gu",
    word: "ભાષા",
    romanisation: "bhāṣā",
    gloss: "language",
    segments: [
      ["ભા", "bh a aa"],
      ["ષા", "sx a aa"],
    ],
    lexicon: "bh a aa sx a aa",
    source: { file: "data/g2p_gu.txt", line: 10614 },
  },
  {
    id: "gu-gnan",
    lang: "gu",
    word: "જ્ઞાન",
    romanisation: "jñān",
    gloss: "knowledge",
    segments: [
      ["જ્ઞા", "j a nj a aa"],
      ["ન", "n a"],
    ],
    lexicon: "j a nj a aa n a",
    source: { file: "data/g2p_gu.txt", line: 5429 },
  },
];

const split = (s: string): string[] => s.split(" ").filter(Boolean);

function build(raw: RawExample): G2PExample {
  const baseline = split(raw.lexicon);
  const folded = foldSequence(baseline);
  const changes: FoldChange[] = [];
  baseline.forEach((symbol, index) => {
    const rule = ruleFor(symbol);
    if (rule) changes.push({ index, rule });
  });
  return {
    id: raw.id,
    lang: raw.lang,
    word: raw.word,
    romanisation: raw.romanisation,
    gloss: raw.gloss,
    segments: raw.segments.map(([text, phonemes]) => {
      const p = split(phonemes);
      return { text, phonemes: p, folded: foldSequence(p) };
    }),
    baseline,
    folded,
    changes,
    source: raw.source,
  };
}

export const EXAMPLES: readonly G2PExample[] = RAW.map(build);

export function exampleById(id: string): G2PExample | undefined {
  return EXAMPLES.find((e) => e.id === id);
}

/** Raw lexicon strings, exported for tests. */
export const RAW_LEXICON: Readonly<Record<string, string>> = Object.fromEntries(
  RAW.map((r) => [r.id, r.lexicon]),
);
