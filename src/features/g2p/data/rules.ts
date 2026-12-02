/**
 * The 19 phoneme folding rules in their four families.
 *
 * Facts: docs/CONTENT-SOURCES.md, "P2 G2P" (G2P-PAPER Table II). The same
 * mapping is FOLDING_RULES in g2p/task1b_phonetic_folding.py of
 * https://github.com/kvkushal/Multilingual-g2p, which wrote
 * g2p/phoneme_cluster_mapping.json and, through it, the folded lexicon
 * data/multilingual_g2p_clustered.txt. Applying these rules to every line of
 * data/multilingual_g2p_dataset.txt reproduces that file exactly (checked
 * 2026-12-01, 54,753 of 54,753 lines).
 *
 * Rules are single-step: no target is itself the source of another rule.
 */

export const FAMILY_IDS = ["vowels", "nukta", "regional", "nasals"] as const;
export type FamilyId = (typeof FAMILY_IDS)[number];

export interface RuleFamily {
  id: FamilyId;
  /** Name as written in CONTENT-SOURCES. */
  label: string;
  /** Short name for tight readouts. */
  short: string;
}

export const FAMILIES: readonly RuleFamily[] = [
  { id: "vowels", label: "Long and short vowels", short: "Vowels" },
  { id: "nukta", label: "Nukta variants", short: "Nukta" },
  { id: "regional", label: "Regional or rare", short: "Regional" },
  { id: "nasals", label: "Nasals", short: "Nasals" },
];

export interface FoldingRule {
  from: string;
  to: string;
  family: FamilyId;
}

/** In the order of CONTENT-SOURCES and task1b_phonetic_folding.py. */
export const RULES: readonly FoldingRule[] = [
  { from: "ii", to: "i", family: "vowels" },
  { from: "uu", to: "u", family: "vowels" },
  { from: "ee", to: "e", family: "vowels" },
  { from: "ae", to: "ei", family: "vowels" },
  { from: "ax", to: "a", family: "vowels" },

  { from: "kq", to: "k", family: "nukta" },
  { from: "khq", to: "kh", family: "nukta" },
  { from: "gq", to: "g", family: "nukta" },
  { from: "dxq", to: "dx", family: "nukta" },
  { from: "dxhq", to: "dxh", family: "nukta" },
  { from: "f", to: "ph", family: "nukta" },
  { from: "z", to: "j", family: "nukta" },

  { from: "sx", to: "sh", family: "regional" },
  { from: "hq", to: "h", family: "regional" },
  { from: "rq", to: "r", family: "regional" },
  { from: "lx", to: "l", family: "regional" },

  { from: "ng", to: "n", family: "nasals" },
  { from: "nj", to: "n", family: "nasals" },
  { from: "mq", to: "q", family: "nasals" },
];

const ruleBySource = new Map(RULES.map((r) => [r.from, r]));
const familyById = new Map(FAMILIES.map((f) => [f.id, f]));

export function family(id: FamilyId): RuleFamily {
  const f = familyById.get(id);
  if (!f) throw new Error(`unknown family ${id}`);
  return f;
}

export function rulesIn(id: FamilyId): FoldingRule[] {
  return RULES.filter((r) => r.family === id);
}

/** The rule that folds `symbol` away, if any. */
export function ruleFor(symbol: string): FoldingRule | undefined {
  return ruleBySource.get(symbol);
}

/** Class label of `symbol` after folding. */
export function foldSymbol(symbol: string): string {
  return ruleBySource.get(symbol)?.to ?? symbol;
}

export function foldSequence(phonemes: readonly string[]): string[] {
  return phonemes.map(foldSymbol);
}

export interface PhonemeClass {
  /** Class label after folding (the rule target, or the symbol itself). */
  label: string;
  /** Inventory symbols in this class, in inventory order. */
  members: string[];
  /** Family of the rules that formed this class, if any rule did. */
  family?: FamilyId;
}

/**
 * Fold an inventory into classes. Classes come out in order of first
 * appearance, which for the 57-symbol inventory in vocabulary order matches
 * the cluster ids in g2p/phoneme_cluster_mapping.json.
 */
export function foldInventory(symbols: readonly string[]): PhonemeClass[] {
  const classes = new Map<string, PhonemeClass>();
  for (const symbol of symbols) {
    const rule = ruleBySource.get(symbol);
    const label = rule?.to ?? symbol;
    let cls = classes.get(label);
    if (!cls) {
      cls = { label, members: [] };
      classes.set(label, cls);
    }
    cls.members.push(symbol);
    if (rule) cls.family = rule.family;
  }
  return [...classes.values()];
}

/**
 * Whether a rule removes a class from `symbols` (a merge) or only renames a
 * singleton (ee -> e is the one relabel: 19 rules, 18 merges).
 */
export function isMerge(rule: FoldingRule, symbols: readonly string[]): boolean {
  const cls = foldInventory(symbols).find((c) => c.label === rule.to);
  return (cls?.members.length ?? 0) > 1;
}
