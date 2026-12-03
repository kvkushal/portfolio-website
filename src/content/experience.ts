import type { ExperienceItem } from "./types";

/**
 * General descriptions of the two internships (Kushal, 2026-12-03: no figures
 * or internal detail on the site). Each line is a summary of a resume bullet
 * in docs/CONTENT-SOURCES.md (R-HALO); do not add detail.
 */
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
      "Built and launched a customer feedback feature for Shop with Points end to end, from a React dialog to a Java service and an AWS pipeline into Redshift.",
      "Handled privacy for the new data store, including GDPR deletion and data-access requests, through Amazon's privacy and security reviews.",
      "Moved a live payments service to a new deployment pipeline without customer impact, and improved its monitoring and alarms.",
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
      "Worked on multilingual grapheme-to-phoneme conversion for Indic text-to-speech, with one shared Transformer model for Hindi, Gujarati and Marathi.",
      "Studied how similar phonemes are and folded the phoneme set into fewer classes to simplify the model.",
      "Trained and evaluated text-to-speech voices to check that the smaller phoneme set kept speech quality.",
    ],
    tags: ["PyTorch", "Transformers", "VITS", "Speech", "Statistics"],
    project: "g2p",
  },
];
