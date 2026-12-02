import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/**
 * P2. Facts: docs/CONTENT-SOURCES.md, "P2 G2P" and the G2P additions. Samsung
 * work stays at what the resume and the public repository say. The paper draft
 * is context only and is never cited, linked or called published.
 */
export const g2p: Project = {
  slug: "g2p",
  p: 2,
  title: "Multilingual G2P",
  kicker: "Speech · Transformers",
  oneLiner:
    "A shared Transformer that turns Hindi, Gujarati and Marathi words into phonemes for text-to-speech, with a phoneme set folded from 57 to 39 classes and no significant change in measured speech quality.",
  context: "R&D internship, Samsung R&D Institute India, Jan to Jun 2026",
  team: {
    note: "Team project at Samsung R&D Institute India. The public repository is a fork of md-arshaq/Multilingual-g2p.",
  },
  stack: ["Python", "Keras", "Coqui TTS (VITS)", "DNSMOS", "Flask"],
  problem: [
    "Text-to-speech needs a grapheme-to-phoneme step that turns each written word into the sounds it is spoken with. This project covers Hindi, Gujarati and Marathi with one model.",
    "The baseline inventory has 57 phoneme symbols, many of them rare variants such as nukta consonants and long and short vowel pairs.",
    "Plain clustering such as K-Means with a small K tends to merge vowels with consonants, which hurts intelligibility.",
    "A smaller phoneme set is only worth having if speech built on it sounds as good, and showing that takes a paired comparison with statistical tests.",
  ],
  built: [
    {
      heading: "Shared G2P model",
      points: [
        "A 3-layer Transformer encoder-decoder (d_model 128, 4 attention heads, feed-forward 512, dropout 0.1). The input is a language tag plus the word.",
        "Trained on a 54,753-entry lexicon (Hindi 15,623, Gujarati 16,676, Marathi 22,454) split 80/10/10, with 5,476 words held out for testing.",
        "The baseline model has 1,422,141 trainable parameters and the folded one 1,417,515.",
      ],
    },
    {
      heading: "Phoneme folding",
      points: [
        "19 hand-written rules fold 57 symbols into 39 classes: long vowels into short ones (ii→i, uu→u), nukta variants into their base consonants (kq→k, f→ph, z→j), rare regional sounds into standard ones (sx→sh, lx→l) and several nasals into one (ng→n, nj→n).",
        "PPMI co-occurrence vectors and K-Means were used to study which phonemes behave alike. The final mapping is the hand-written rule set.",
        "The 39 classes are 22 single phonemes, 16 merged pairs and 1 merged triple.",
      ],
    },
    {
      heading: "Speech quality test",
      points: [
        "The test uses 6 single-speaker VITS voices, trained with Coqui TTS on IndicTTS recordings: 3 languages, each with the baseline and the folded phoneme set.",
        "DNSMOS scored 176 paired utterances (116 held-out and 60 unseen sentences). Paired t-tests, Wilcoxon signed-rank tests and bootstrap 95% confidence intervals found no significant difference.",
        "The repository also has a Flask playground that speaks the same text with both voices side by side.",
      ],
    },
  ],
  metrics: [
    {
      value: "0.03",
      unit: "%",
      label: "Phoneme error rate",
      context: "baseline model, 5,476 test words",
      source: "R-HALO; G2P-README",
    },
    {
      value: "0.08",
      unit: "%",
      label: "Phoneme error rate after folding",
      context: "39 classes instead of 57",
      source: "R-HALO; G2P-README",
    },
    {
      value: "31.6",
      unit: "%",
      label: "Fewer phoneme classes",
      context: "57 to 39 with 19 rules",
      source: "R-HALO; G2P-README",
    },
    {
      value: "1.4M",
      label: "Parameters in the shared model",
      context: "one model for 3 languages",
      source: "R-HALO; G2P-README",
    },
    {
      value: "176",
      label: "Paired utterances compared",
      context: "no significant DNSMOS change",
      source: "R-HALO",
    },
    {
      value: "54,753",
      label: "Lexicon entries",
      context: "Hindi, Gujarati and Marathi",
      source: "R-HALO; G2P-README",
    },
  ],
  decisions: [
    "Hand-written rules for the final mapping, with clustering used only to explore. Each rule folds variants of one sound (vowel length, nukta, regional and nasal variants), so no vowel is merged with a consonant.",
    "A small accuracy cost for a smaller set. Phoneme error rate went from 0.03% to 0.08% and sequence error rate from 0.22% to 0.35%, in exchange for 18 fewer output classes.",
    "One network for three languages. A language tag on each input lets Hindi, Gujarati and Marathi share the same 1.4M parameters.",
  ],
  diagram: {
    ...gridSize(5, 2),
    nodes: [
      { id: "lexicon", label: "Lexicon", sublabel: "54,753 words · 3 languages", ...cell(0, 0), kind: "store" },
      { id: "folding", label: "Folding rules", sublabel: "19 rules · 57 → 39", ...cell(1, 1), kind: "service" },
      { id: "g2p", label: "G2P Transformer", sublabel: "1.4M params · shared", ...cell(2, 0), kind: "model" },
      { id: "vits", label: "VITS voices", sublabel: "6 models · Coqui TTS", ...cell(3, 0), kind: "model" },
      { id: "evaluation", label: "DNSMOS + tests", sublabel: "176 paired utterances", ...cell(4, 0), kind: "service" },
      { id: "playground", label: "Playground", sublabel: "Flask · side by side", ...cell(4, 1), kind: "ui" },
    ],
    edges: [
      { from: "lexicon", to: "g2p", label: "57 phonemes", animated: true },
      { from: "lexicon", to: "folding", animated: true },
      { from: "folding", to: "g2p", label: "39 classes", animated: true },
      { from: "g2p", to: "vits", label: "phoneme labels", animated: true },
      { from: "vits", to: "evaluation", label: "paired audio", animated: true },
      { from: "vits", to: "playground", label: "synthesis", animated: true },
    ],
  },
  links: [{ label: "GitHub", href: "https://github.com/kvkushal/Multilingual-g2p", kind: "github" }],
  images: [],
  chipNotes: [
    "G2P was a team project at Samsung R&D Institute India during Kushal's R&D internship, Jan to Jun 2026.",
    "One shared model covers Hindi (hi-IN), Gujarati (gu-IN) and Marathi (mr-IN). The input is a language tag plus the word.",
    "The model is a 3-layer Transformer encoder-decoder with d_model 128 and 4 heads, about 1.4M parameters.",
    "The lexicon has 54,753 entries split 80/10/10. On 5,476 test words the phoneme error rate is 0.03% for the baseline and 0.08% after folding.",
    "Folding uses 19 hand-written rules to map 57 phoneme symbols to 39 classes, 31.6% fewer.",
    "PPMI vectors and K-Means were exploratory analysis; the final mapping is the rule set.",
    "6 VITS voices were trained with Coqui TTS: 3 languages, each with the baseline and the folded phoneme set.",
    "176 paired utterances were scored with DNSMOS. Paired t-tests, Wilcoxon tests and bootstrap confidence intervals found no significant change.",
    "DNSMOS means, baseline vs folded: Hindi 3.11 vs 3.16, Marathi 3.11 vs 3.09, Gujarati 3.06 vs 3.03.",
    "There is no published paper on this work.",
  ],
};
