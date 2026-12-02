import type { ExperienceItem } from "./types";

/** Resume-level facts only (docs/CONTENT-SOURCES.md, R-HALO). Do not add detail. */
export const experience: ExperienceItem[] = [
  {
    id: "amazon",
    org: "Amazon",
    role: "Software Development Engineer Intern",
    team: "Shop with Points",
    start: "2026-07",
    end: "2026-12",
    periodLabel: "Jul to Dec 2026",
    bullets: [
      "Built and launched an end-to-end feature that records why customers leave Shop with Points rewards programs, giving the team reasons to act on for millions of yearly unenrollments that had none.",
      "Built the React feedback dialog, a Java endpoint that verifies the customer's program, and a cross-account SQS queue to a Java Lambda that stores each answer once in Redshift, so unenrollment never waits.",
      "Set up GDPR deletion and data-access handling for the feedback store, now serving 50K to 120K deletion requests a day, plus a 29-month retention purge; cleared Amazon's privacy and security reviews.",
      "Built and tested end to end a free-text path for a later launch: field-level encryption at entry, then decryption, translation (Amazon Translate) and PII removal (Amazon Comprehend) before storage.",
      "Migrated a live payments service (JCB Points) to a new CDK pipeline with 0 failed customer requests and 0 minutes of outage, shifting traffic between two fleets in 4 steps with a 23-second rollback.",
      "Found that 34 of 65 alarms per stage watched metrics the service never emits; rebuilt them on real metrics with thresholds from a 62-day prod replay, and enabled automatic rollback in prod.",
    ],
    tags: ["Java", "React", "AWS Lambda", "SQS", "Redshift", "CDK", "GDPR"],
  },
  {
    id: "samsung",
    org: "Samsung R&D Institute India",
    role: "R&D Intern",
    team: "Multilingual grapheme-to-phoneme conversion for Indic text-to-speech",
    start: "2026-01",
    end: "2026-06",
    periodLabel: "Jan to Jun 2026",
    bullets: [
      "Trained a shared 1.4M-parameter Transformer that converts Hindi, Gujarati and Marathi words to phonemes, reaching 0.03% phoneme error rate on 5,476 test words from a 54,753-entry lexicon.",
      "Cut the phoneme inventory by 31.6% (57 to 39 classes) with 19 folding rules, after studying phoneme similarity with PPMI vectors and K-Means; the folded model scored 0.08% phoneme error rate.",
      "Trained 6 VITS text-to-speech models (3 languages, 2 phoneme sets) and compared 176 paired utterances; t-tests, Wilcoxon tests and bootstrap confidence intervals found no statistically significant change in DNSMOS quality.",
    ],
    tags: ["PyTorch", "Transformers", "VITS", "Speech", "Statistics"],
    project: "g2p",
  },
];
