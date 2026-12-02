import type { FamilyId } from "./rules";

/**
 * The 57-symbol phoneme inventory of the baseline G2P model.
 *
 * Source: g2p/phoneme_vocab.json in https://github.com/kvkushal/Multilingual-g2p
 * (fetched 2026-12-01). `id` is phoneme_to_id and `count` is phoneme_counts
 * from that file; the counts equal the token counts of
 * data/multilingual_g2p_dataset.txt (54,753 entries, 541,757 tokens).
 *
 * `letter` is the letter or sign the lexicon writes for the symbol, read off
 * data/g2p_hi.txt, g2p_mr.txt and g2p_gu.txt: every code point maps to one
 * symbol across the lexicon (a consonant always comes with an inherent "a").
 * Devanagari is shown unless the symbol occurs only in Gujarati (ae). Signs
 * that attach to a letter are shown on a dotted circle.
 */

export type PhonemeKind = "vowel" | "consonant" | "mark";
export type ScriptId = "deva" | "gujr";

export interface InventorySymbol {
  /** Label used in the lexicon, e.g. "kq". */
  symbol: string;
  /** Index in phoneme_vocab.json. */
  id: number;
  /** Occurrences in the 54,753-entry lexicon. */
  count: number;
  kind: PhonemeKind;
  letter: string;
  script: ScriptId;
  /**
   * Folding family the symbol belongs to: the family of the rule that folds it
   * away, or of the rules that fold other symbols into it. Undefined for the
   * 21 symbols no rule touches.
   */
  family?: FamilyId;
}

export const INVENTORY: readonly InventorySymbol[] = [
  { symbol: "a", id: 0, count: 209515, kind: "vowel", letter: "अ", script: "deva", family: "vowels" }, // अ
  { symbol: "aa", id: 1, count: 44658, kind: "vowel", letter: "आ", script: "deva" }, // आ
  { symbol: "ae", id: 2, count: 25, kind: "vowel", letter: "ઍ", script: "gujr", family: "vowels" }, // ઍ
  { symbol: "ax", id: 3, count: 110, kind: "vowel", letter: "ऑ", script: "deva", family: "vowels" }, // ऑ
  { symbol: "b", id: 4, count: 5082, kind: "consonant", letter: "ब", script: "deva" }, // ब
  { symbol: "bh", id: 5, count: 2331, kind: "consonant", letter: "भ", script: "deva" }, // भ
  { symbol: "c", id: 6, count: 8008, kind: "consonant", letter: "च", script: "deva" }, // च
  { symbol: "ch", id: 7, count: 658, kind: "consonant", letter: "छ", script: "deva" }, // छ
  { symbol: "d", id: 8, count: 6149, kind: "consonant", letter: "द", script: "deva" }, // द
  { symbol: "dh", id: 9, count: 2766, kind: "consonant", letter: "ध", script: "deva" }, // ध
  { symbol: "dx", id: 10, count: 4232, kind: "consonant", letter: "ड", script: "deva", family: "nukta" }, // ड
  { symbol: "dxh", id: 11, count: 726, kind: "consonant", letter: "ढ", script: "deva", family: "nukta" }, // ढ
  { symbol: "dxhq", id: 12, count: 189, kind: "consonant", letter: "ढ़", script: "deva", family: "nukta" }, // ढ़
  { symbol: "dxq", id: 13, count: 430, kind: "consonant", letter: "ड़", script: "deva", family: "nukta" }, // ड़
  { symbol: "ee", id: 14, count: 15391, kind: "vowel", letter: "ए", script: "deva", family: "vowels" }, // ए
  { symbol: "ei", id: 15, count: 939, kind: "vowel", letter: "ऐ", script: "deva", family: "vowels" }, // ऐ
  { symbol: "f", id: 16, count: 235, kind: "consonant", letter: "फ़", script: "deva", family: "nukta" }, // फ़
  { symbol: "g", id: 17, count: 5706, kind: "consonant", letter: "ग", script: "deva", family: "nukta" }, // ग
  { symbol: "gh", id: 18, count: 1153, kind: "consonant", letter: "घ", script: "deva" }, // घ
  { symbol: "gq", id: 19, count: 59, kind: "consonant", letter: "ग़", script: "deva", family: "nukta" }, // ग़
  { symbol: "h", id: 20, count: 5192, kind: "consonant", letter: "ह", script: "deva", family: "regional" }, // ह
  { symbol: "hq", id: 21, count: 238, kind: "mark", letter: "◌ः", script: "deva", family: "regional" }, // ◌ः
  { symbol: "i", id: 22, count: 11814, kind: "vowel", letter: "इ", script: "deva", family: "vowels" }, // इ
  { symbol: "ii", id: 23, count: 16290, kind: "vowel", letter: "ई", script: "deva", family: "vowels" }, // ई
  { symbol: "j", id: 24, count: 5167, kind: "consonant", letter: "ज", script: "deva", family: "nukta" }, // ज
  { symbol: "jh", id: 25, count: 892, kind: "consonant", letter: "झ", script: "deva" }, // झ
  { symbol: "k", id: 26, count: 13148, kind: "consonant", letter: "क", script: "deva", family: "nukta" }, // क
  { symbol: "kh", id: 27, count: 2449, kind: "consonant", letter: "ख", script: "deva", family: "nukta" }, // ख
  { symbol: "khq", id: 28, count: 126, kind: "consonant", letter: "ख़", script: "deva", family: "nukta" }, // ख़
  { symbol: "kq", id: 29, count: 142, kind: "consonant", letter: "क़", script: "deva", family: "nukta" }, // क़
  { symbol: "l", id: 30, count: 11631, kind: "consonant", letter: "ल", script: "deva", family: "regional" }, // ल
  { symbol: "lx", id: 31, count: 2073, kind: "consonant", letter: "ळ", script: "deva", family: "regional" }, // ळ
  { symbol: "m", id: 32, count: 11009, kind: "consonant", letter: "म", script: "deva" }, // म
  { symbol: "mq", id: 33, count: 477, kind: "mark", letter: "◌ँ", script: "deva", family: "nasals" }, // ◌ँ
  { symbol: "n", id: 34, count: 16697, kind: "consonant", letter: "न", script: "deva", family: "nasals" }, // न
  { symbol: "ng", id: 35, count: 87, kind: "consonant", letter: "ङ", script: "deva", family: "nasals" }, // ङ
  { symbol: "nj", id: 36, count: 299, kind: "consonant", letter: "ञ", script: "deva", family: "nasals" }, // ञ
  { symbol: "nx", id: 37, count: 3815, kind: "consonant", letter: "ण", script: "deva" }, // ण
  { symbol: "o", id: 38, count: 9499, kind: "vowel", letter: "ओ", script: "deva" }, // ओ
  { symbol: "ou", id: 39, count: 576, kind: "vowel", letter: "औ", script: "deva" }, // औ
  { symbol: "p", id: 40, count: 8886, kind: "consonant", letter: "प", script: "deva" }, // प
  { symbol: "ph", id: 41, count: 1501, kind: "consonant", letter: "फ", script: "deva", family: "nukta" }, // फ
  { symbol: "q", id: 42, count: 13115, kind: "mark", letter: "◌ं", script: "deva", family: "nasals" }, // ◌ं
  { symbol: "r", id: 43, count: 21980, kind: "consonant", letter: "र", script: "deva", family: "regional" }, // र
  { symbol: "rq", id: 44, count: 533, kind: "vowel", letter: "ऋ", script: "deva", family: "regional" }, // ऋ
  { symbol: "s", id: 45, count: 12075, kind: "consonant", letter: "स", script: "deva" }, // स
  { symbol: "sh", id: 46, count: 4202, kind: "consonant", letter: "श", script: "deva", family: "regional" }, // श
  { symbol: "sx", id: 47, count: 2094, kind: "consonant", letter: "ष", script: "deva", family: "regional" }, // ष
  { symbol: "t", id: 48, count: 14454, kind: "consonant", letter: "त", script: "deva" }, // त
  { symbol: "th", id: 49, count: 1860, kind: "consonant", letter: "थ", script: "deva" }, // थ
  { symbol: "tx", id: 50, count: 4925, kind: "consonant", letter: "ट", script: "deva" }, // ट
  { symbol: "txh", id: 51, count: 1337, kind: "consonant", letter: "ठ", script: "deva" }, // ठ
  { symbol: "u", id: 52, count: 7759, kind: "vowel", letter: "उ", script: "deva", family: "vowels" }, // उ
  { symbol: "uu", id: 53, count: 3775, kind: "vowel", letter: "ऊ", script: "deva", family: "vowels" }, // ऊ
  { symbol: "w", id: 54, count: 11857, kind: "consonant", letter: "व", script: "deva" }, // व
  { symbol: "y", id: 55, count: 11121, kind: "consonant", letter: "य", script: "deva" }, // य
  { symbol: "z", id: 56, count: 300, kind: "consonant", letter: "ज़", script: "deva", family: "nukta" }, // ज़
];

export const INVENTORY_SYMBOLS: readonly string[] = INVENTORY.map((s) => s.symbol);

const bySymbol = new Map(INVENTORY.map((s) => [s.symbol, s]));

export function inventorySymbol(symbol: string): InventorySymbol | undefined {
  return bySymbol.get(symbol);
}

/** Letter shown for a folded class label (e is the one label outside the inventory). */
export function letterFor(label: string): { letter: string; script: ScriptId } | undefined {
  const s = bySymbol.get(label) ?? (label === "e" ? bySymbol.get("ee") : undefined);
  return s ? { letter: s.letter, script: s.script } : undefined;
}
