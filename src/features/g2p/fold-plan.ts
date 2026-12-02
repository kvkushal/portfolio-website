import { INVENTORY_SYMBOLS } from "./data/inventory";
import { FAMILIES, isMerge, ruleFor, RULES, type FamilyId, type FoldingRule } from "./data/rules";

/**
 * Geometry and timeline for the 57 -> 39 folding animation. Pure functions of
 * progress (0..1) so a scroll scrub, an autoplay loop and a static frame all
 * land on the same picture.
 *
 * Tokens sit in rows by place or manner of articulation. A class's members
 * sit next to each other, target first, so folding is a short slide: the
 * source tucks under its target and leaves a stacked edge, and the rest of
 * the row closes up.
 */

/** Rows of classes; each class lists its members, target first. */
export const FOLD_ROWS: readonly { id: string; label: string; classes: readonly (readonly string[])[] }[] = [
  {
    id: "vowels",
    label: "Vowels",
    classes: [["a", "ax"], ["aa"], ["i", "ii"], ["u", "uu"], ["ee"], ["ei", "ae"], ["o"], ["ou"]],
  },
  { id: "velar", label: "Velar", classes: [["k", "kq"], ["kh", "khq"], ["g", "gq"], ["gh"]] },
  { id: "palatal", label: "Palatal", classes: [["c"], ["ch"], ["j", "z"], ["jh"]] },
  { id: "retroflex", label: "Retroflex", classes: [["tx"], ["txh"], ["dx", "dxq"], ["dxh", "dxhq"]] },
  { id: "dental", label: "Dental", classes: [["t"], ["th"], ["d"], ["dh"]] },
  { id: "labial", label: "Labial", classes: [["p"], ["ph", "f"], ["b"], ["bh"]] },
  { id: "nasals", label: "Nasals", classes: [["n", "ng", "nj"], ["nx"], ["m"], ["q", "mq"]] },
  { id: "semivowels", label: "Semivowels", classes: [["y"], ["r", "rq"], ["l", "lx"], ["w"]] },
  { id: "fricatives", label: "Fricatives", classes: [["sh", "sx"], ["s"], ["h", "hq"]] },
];

export type LayoutKind = "wide" | "narrow";

interface LayoutSpec {
  chipW: number;
  chipH: number;
  /** Gap between members of one class. */
  intra: number;
  /** Gap between classes. */
  inter: number;
  rowGap: number;
  /** Wide: row labels in a column on the left. Narrow: labels above rows. */
  labelColumn: number;
  labelAbove: number;
  /** Narrow layout splits the vowel row after this many classes. */
  splitVowelsAt?: number;
  /** Offset per depth for a folded member's stacked edge. */
  stack: number;
}

const SPECS: Record<LayoutKind, LayoutSpec> = {
  wide: { chipW: 44, chipH: 46, intra: 4, inter: 12, rowGap: 10, labelColumn: 100, labelAbove: 0, splitVowelsAt: 4, stack: 3 },
  narrow: { chipW: 38, chipH: 42, intra: 3, inter: 8, rowGap: 10, labelColumn: 0, labelAbove: 17, splitVowelsAt: 4, stack: 3 },
};

export interface TokenSlot {
  symbol: string;
  /** Class label after folding. */
  classLabel: string;
  /** 0 for the class target, 1.. for folded members in order. */
  depth: number;
  line: number;
  /** Position in the line, counting every token. */
  slot: number;
  x: number;
  y: number;
}

export interface LineLabel {
  row: string;
  text: string;
  x: number;
  y: number;
  /** Families with a rule in this row. */
  families: readonly FamilyId[];
}

export interface FoldLayout {
  kind: LayoutKind;
  spec: LayoutSpec;
  width: number;
  height: number;
  tokens: readonly TokenSlot[];
  labels: readonly LineLabel[];
}

function buildLayout(kind: LayoutKind): FoldLayout {
  const spec = SPECS[kind];
  const tokens: TokenSlot[] = [];
  const labels: LineLabel[] = [];
  let y = 0;
  let line = 0;
  let maxRight = 0;

  for (const row of FOLD_ROWS) {
    const lines =
      spec.splitVowelsAt && row.id === "vowels"
        ? [row.classes.slice(0, spec.splitVowelsAt), row.classes.slice(spec.splitVowelsAt)]
        : [row.classes];

    const families = [
      ...new Set(row.classes.flat().flatMap((sym) => RULES.filter((r) => r.from === sym).map((r) => r.family))),
    ];
    if (spec.labelAbove) {
      labels.push({ row: row.id, text: row.label, x: 0, y: y + 10, families });
      y += spec.labelAbove;
    } else {
      labels.push({ row: row.id, text: row.label, x: 0, y: y + spec.chipH / 2, families });
    }

    lines.forEach((classes, li) => {
      let x = spec.labelColumn;
      let slot = 0;
      classes.forEach((members, ci) => {
        if (ci > 0) x += spec.inter;
        members.forEach((symbol, depth) => {
          if (depth > 0) x += spec.intra;
          tokens.push({ symbol, classLabel: ruleFor(symbol)?.to ?? symbol, depth, line, slot, x, y });
          x += spec.chipW;
          slot++;
        });
      });
      maxRight = Math.max(maxRight, x);
      line++;
      y += spec.chipH + (li < lines.length - 1 ? 6 : spec.rowGap);
    });
  }

  return { kind, spec, width: maxRight, height: y - spec.rowGap, tokens, labels };
}

export const LAYOUTS: Record<LayoutKind, FoldLayout> = {
  wide: buildLayout("wide"),
  narrow: buildLayout("narrow"),
};

/* ------------------------------------------------------------------ timeline */

export interface RuleTiming {
  rule: FoldingRule;
  /** Index into RULES. */
  index: number;
  start: number;
  end: number;
  /** False only for ee -> e, which renames a singleton. */
  merge: boolean;
}

/** Progress windows per family, in order, with a short hold at both ends. */
export const FAMILY_WINDOWS: Record<FamilyId, readonly [number, number]> = {
  vowels: [0.06, 0.27],
  nukta: [0.3, 0.53],
  regional: [0.56, 0.73],
  nasals: [0.76, 0.92],
};

export const TIMINGS: readonly RuleTiming[] = FAMILIES.flatMap((fam) => {
  const [s, e] = FAMILY_WINDOWS[fam.id];
  const rules = RULES.map((rule, index) => ({ rule, index })).filter((r) => r.rule.family === fam.id);
  const d = (e - s) * 0.5;
  return rules.map(({ rule, index }, i) => {
    const start = s + ((e - s - d) * i) / Math.max(1, rules.length - 1);
    return { rule, index, start, end: start + d, merge: isMerge(rule, INVENTORY_SYMBOLS) };
  });
});

const timingBySource = new Map(TIMINGS.map((t) => [t.rule.from, t]));

export function timingFor(symbol: string): RuleTiming | undefined {
  return timingBySource.get(symbol);
}

/* -------------------------------------------------------------------- frames */

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Cubic in-out: a slide that starts and lands softly. */
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** How far a rule's slide has gone at progress p, eased, 0..1. */
export function mergeAmount(t: RuleTiming, p: number): number {
  return easeInOut(clamp01((p - t.start) / (t.end - t.start)));
}

/** Accent intensity for a class while a member lands, fading after. */
function highlightAmount(t: RuleTiming, p: number): number {
  if (p <= t.end) return smoothstep(0.45, 1, clamp01((p - t.start) / (t.end - t.start)));
  return 1 - clamp01((p - t.end) / 0.08);
}

export interface TokenFrame {
  x: number;
  y: number;
  /** Opacity of the token's text (a folded member keeps only its edge). */
  text: number;
  /** Accent on the chip outline, 0..1. */
  accent: number;
  /** 0..1 crossfade from the old label to the new (ee -> e only). */
  relabel: number;
}

export type RuleState = "pending" | "active" | "done";

export interface Frame {
  tokens: Map<string, TokenFrame>;
  /** Number of classes left. */
  count: number;
  rules: RuleState[];
  families: Record<FamilyId, RuleState>;
}

export function frameAt(layout: FoldLayout, p: number): Frame {
  const { spec } = layout;
  const step = spec.chipW + spec.intra;
  const amount = new Map<string, number>();
  for (const t of TIMINGS) amount.set(t.rule.from, mergeAmount(t, p));

  // Per line: how far each token has shifted left as folded members leave.
  const shiftBefore = new Map<string, number>();
  const byLine = new Map<number, TokenSlot[]>();
  for (const tok of layout.tokens) {
    const list = byLine.get(tok.line) ?? [];
    list.push(tok);
    byLine.set(tok.line, list);
  }
  for (const list of byLine.values()) {
    let shift = 0;
    for (const tok of list) {
      shiftBefore.set(tok.symbol, shift);
      if (tok.depth > 0) shift += step * (amount.get(tok.symbol) ?? 0);
    }
  }

  const targetOf = new Map<string, TokenSlot>();
  for (const tok of layout.tokens) if (tok.depth === 0) targetOf.set(tok.classLabel, tok);

  const tokens = new Map<string, TokenFrame>();
  for (const tok of layout.tokens) {
    const timing = timingBySource.get(tok.symbol);
    const own = amount.get(tok.symbol) ?? 0;
    const restX = tok.x - (shiftBefore.get(tok.symbol) ?? 0);

    if (tok.depth > 0 && timing) {
      const target = targetOf.get(tok.classLabel);
      const tx = target ? target.x - (shiftBefore.get(target.symbol) ?? 0) : restX;
      tokens.set(tok.symbol, {
        x: restX + (tx + spec.stack * tok.depth - restX) * own,
        y: tok.y + spec.stack * tok.depth * own,
        text: 1 - smoothstep(0.3, 0.75, own),
        accent: highlightAmount(timing, p) * (1 - smoothstep(0.85, 1, own)),
        relabel: 0,
      });
      continue;
    }

    // Targets and singletons: light up while a member lands; ee also relabels.
    let accent = 0;
    for (const t of TIMINGS) {
      if (t.rule.to === tok.classLabel && t.rule.from !== tok.symbol) accent = Math.max(accent, highlightAmount(t, p));
    }
    const relabel = timing && !timing.merge ? own : 0;
    if (relabel) accent = Math.max(accent, highlightAmount(timing!, p));
    tokens.set(tok.symbol, { x: restX, y: tok.y, text: 1, accent, relabel });
  }

  let count = INVENTORY_SYMBOLS.length;
  const rules: RuleState[] = RULES.map(() => "pending");
  for (const t of TIMINGS) {
    const m = amount.get(t.rule.from) ?? 0;
    if (t.merge && m >= 0.6) count--;
    rules[t.index] = p >= t.end ? "done" : p >= t.start ? "active" : "pending";
  }

  const families = {} as Record<FamilyId, RuleState>;
  for (const fam of FAMILIES) {
    const [s, e] = FAMILY_WINDOWS[fam.id];
    families[fam.id] = p >= e ? "done" : p >= s ? "active" : "pending";
  }

  return { tokens, count, rules, families };
}

/** Classes left after each family, for the per-family tally. */
export function mergesPerFamily(): Record<FamilyId, number> {
  const out = { vowels: 0, nukta: 0, regional: 0, nasals: 0 } as Record<FamilyId, number>;
  for (const t of TIMINGS) if (t.merge) out[t.rule.family]++;
  return out;
}
