import { describe, expect, it } from "vitest";
import { EXAMPLES, LANGUAGES, RAW_LEXICON } from "./examples";
import { INVENTORY, INVENTORY_SYMBOLS } from "./inventory";
import { FAMILIES, foldInventory, foldSequence, isMerge, RULES, rulesIn } from "./rules";

/** cluster_id per symbol in g2p/phoneme_cluster_mapping.json (Multilingual-g2p, fetched 2026-12-01). */
const REPO_CLUSTER_ID: Record<string, number> = {
  a: 0, aa: 1, ae: 2, ax: 0, b: 3, bh: 4, c: 5, ch: 6, d: 7, dh: 8, dx: 9, dxh: 10, dxhq: 10, dxq: 9,
  ee: 11, ei: 2, f: 12, g: 13, gh: 14, gq: 13, h: 15, hq: 15, i: 16, ii: 16, j: 17, jh: 18, k: 19,
  kh: 20, khq: 20, kq: 19, l: 21, lx: 21, m: 22, mq: 23, n: 24, ng: 24, nj: 24, nx: 25, o: 26, ou: 27,
  p: 28, ph: 12, q: 23, r: 29, rq: 29, s: 30, sh: 31, sx: 31, t: 32, th: 33, tx: 34, txh: 35, u: 36,
  uu: 36, w: 37, y: 38, z: 17,
};

/** The same words in data/multilingual_g2p_clustered.txt. */
const REPO_CLUSTERED: Record<string, string> = {
  "hi-avaz": "C1 C37 C0 C1 C17 C0",
  "hi-gunj": "C13 C0 C36 C23 C17 C0",
  "hi-xabar": "C20 C0 C3 C0 C29 C0",
  "mr-bolne": "C3 C0 C26 C21 C0 C25 C0 C11",
  "mr-rushi": "C29 C31 C0 C16",
  "mr-vel": "C37 C0 C11 C21 C0",
  "gu-sambhalvu": "C30 C0 C1 C23 C4 C0 C21 C0 C37 C0 C36 C23",
  "gu-bhasha": "C4 C0 C1 C31 C0 C1",
  "gu-gnan": "C17 C0 C24 C0 C1 C24 C0",
};

describe("folding rules", () => {
  it("has the 19 rules of CONTENT-SOURCES in four families", () => {
    const written = FAMILIES.map((f) => rulesIn(f.id).map((r) => `${r.from}→${r.to}`).join(" "));
    expect(written).toEqual([
      "ii→i uu→u ee→e ae→ei ax→a",
      "kq→k khq→kh gq→g dxq→dx dxhq→dxh f→ph z→j",
      "sx→sh hq→h rq→r lx→l",
      "ng→n nj→n mq→q",
    ]);
    expect(RULES).toHaveLength(19);
    expect(new Set(RULES.map((r) => r.from)).size).toBe(19);
  });

  it("never chains: no target is also a source", () => {
    const sources = new Set(RULES.map((r) => r.from));
    for (const r of RULES) expect(sources.has(r.to)).toBe(false);
  });
});

describe("57-symbol inventory", () => {
  it("has 57 unique symbols with ids 0..56 in vocabulary order", () => {
    expect(INVENTORY).toHaveLength(57);
    expect(INVENTORY.map((s) => s.id)).toEqual([...Array(57).keys()]);
    expect(new Set(INVENTORY_SYMBOLS).size).toBe(57);
  });

  it("contains every rule source", () => {
    for (const r of RULES) expect(INVENTORY_SYMBOLS).toContain(r.from);
  });

  it("tags each symbol with the family of the rules that touch it", () => {
    for (const s of INVENTORY) {
      const families = new Set(RULES.filter((r) => r.from === s.symbol || r.to === s.symbol).map((r) => r.family));
      expect(families.size).toBeLessThanOrEqual(1);
      expect(s.family).toBe([...families][0]);
    }
    expect(INVENTORY.filter((s) => s.family === undefined)).toHaveLength(21);
  });

  it("counts 541,757 phoneme tokens in the lexicon", () => {
    expect(INVENTORY.reduce((n, s) => n + s.count, 0)).toBe(541757);
  });
});

describe("folding the inventory", () => {
  const classes = foldInventory(INVENTORY_SYMBOLS);
  const sizes = classes.map((c) => c.members.length);

  it("yields exactly 39 classes: 22 singletons, 16 pairs and 1 triple", () => {
    expect(classes).toHaveLength(39);
    expect(sizes.filter((n) => n === 1)).toHaveLength(22);
    expect(sizes.filter((n) => n === 2)).toHaveLength(16);
    expect(sizes.filter((n) => n === 3)).toHaveLength(1);
    expect(sizes.every((n) => n >= 1 && n <= 3)).toBe(true);
    expect(classes.find((c) => c.members.length === 3)).toMatchObject({ label: "n", members: ["n", "ng", "nj"] });
  });

  it("cuts the inventory by 31.6%", () => {
    expect((((57 - classes.length) / 57) * 100).toFixed(1)).toBe("31.6");
  });

  it("makes 18 merges; ee → e only relabels a singleton", () => {
    const relabels = RULES.filter((r) => !isMerge(r, INVENTORY_SYMBOLS));
    expect(relabels.map((r) => `${r.from}→${r.to}`)).toEqual(["ee→e"]);
    expect(RULES.length - relabels.length).toBe(18);
  });

  it("matches the cluster ids in phoneme_cluster_mapping.json", () => {
    const idOf = new Map(classes.flatMap((c, i) => c.members.map((m) => [m, i] as const)));
    for (const symbol of INVENTORY_SYMBOLS) expect(idOf.get(symbol)).toBe(REPO_CLUSTER_ID[symbol]);
  });
});

describe("example words", () => {
  const classes = foldInventory(INVENTORY_SYMBOLS);
  const clusterOf = new Map(classes.map((c, i) => [c.label, i]));

  it("has two or three words per language", () => {
    expect(EXAMPLES.length).toBeGreaterThanOrEqual(6);
    expect(EXAMPLES.length).toBeLessThanOrEqual(9);
    for (const lang of Object.keys(LANGUAGES)) {
      const n = EXAMPLES.filter((e) => e.lang === lang).length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(3);
    }
  });

  it("splits each word into segments that rebuild the word and its lexicon line", () => {
    for (const e of EXAMPLES) {
      expect(e.word.normalize("NFC")).toBe(e.word);
      expect(e.segments.map((s) => s.text).join("")).toBe(e.word);
      expect(e.segments.flatMap((s) => s.phonemes)).toEqual(e.baseline);
      expect(e.baseline.join(" ")).toBe(RAW_LEXICON[e.id]);
      for (const p of e.baseline) expect(INVENTORY_SYMBOLS).toContain(p);
    }
  });

  it("folds each word the way the repo's clustered lexicon does", () => {
    for (const e of EXAMPLES) {
      expect(e.folded).toEqual(foldSequence(e.baseline));
      expect(e.segments.flatMap((s) => s.folded)).toEqual(e.folded);
      expect(e.folded.map((p) => `C${clusterOf.get(p)}`).join(" ")).toBe(REPO_CLUSTERED[e.id]);
    }
  });

  it("changes at least one phoneme per word and covers all four families", () => {
    for (const e of EXAMPLES) expect(e.changes.length).toBeGreaterThan(0);
    const used = new Set(EXAMPLES.flatMap((e) => e.changes.map((c) => c.rule.family)));
    expect([...used].sort()).toEqual(FAMILIES.map((f) => f.id).sort());
  });
});
