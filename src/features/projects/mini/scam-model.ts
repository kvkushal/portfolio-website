/**
 * ScamShield's scoring rules as the README states them
 * (docs/CONTENT-SOURCES.md, ScamShield additions):
 *
 * - Layers: heuristics, domain, LLM. Weights 30/30/40; two or more critical
 *   flags give 50/25/25; a domain score above 70 gives 25/50/25.
 * - Confidence from the spread of the three scores: under 20 points high,
 *   under 40 medium, otherwise low.
 * - Verdict bands: 0 to 25 SAFE, 26 to 60 SUSPICIOUS, 61 to 100 SCAM.
 *
 * The postings below are samples written for the site's visuals, not real
 * messages, and their layer scores are illustrative. The rules applied to them
 * are the project's.
 */

export type Verdict = "SAFE" | "SUSPICIOUS" | "SCAM";
export type Confidence = "High" | "Medium" | "Low";
export type Weights = readonly [heuristics: number, domain: number, llm: number];

export const VERDICT_BANDS: readonly { verdict: Verdict; from: number; to: number }[] = [
  { verdict: "SAFE", from: 0, to: 25 },
  { verdict: "SUSPICIOUS", from: 26, to: 60 },
  { verdict: "SCAM", from: 61, to: 100 },
];

export const DEFAULT_WEIGHTS: Weights = [0.3, 0.3, 0.4];

export function weightsFor(criticalFlags: number, domainScore: number): Weights {
  if (criticalFlags >= 2) return [0.5, 0.25, 0.25];
  if (domainScore > 70) return [0.25, 0.5, 0.25];
  return DEFAULT_WEIGHTS;
}

export function combine(scores: Weights, weights: Weights): number {
  return scores[0] * weights[0] + scores[1] * weights[1] + scores[2] * weights[2];
}

export function verdictFor(score: number): Verdict {
  const rounded = Math.round(score);
  if (rounded <= 25) return "SAFE";
  if (rounded <= 60) return "SUSPICIOUS";
  return "SCAM";
}

export function confidenceFor(scores: Weights): Confidence {
  const spread = Math.max(...scores) - Math.min(...scores);
  if (spread < 20) return "High";
  if (spread < 40) return "Medium";
  return "Low";
}

export interface SamplePosting {
  id: string;
  /** Channel the message arrived on, shown above it. */
  channel: string;
  text: string;
  /** Phrases the heuristic scorer flags (must appear in text). */
  flags: readonly { phrase: string; reason: string; critical?: boolean }[];
  /** What the domain validator found. */
  domain: string;
  /** What the LLM layer reported. */
  llm: string;
  /** Illustrative layer scores, 0 to 100 (higher is more likely a scam). */
  scores: Weights;
}

export const SAMPLE_POSTINGS: readonly SamplePosting[] = [
  {
    id: "telegram-offer",
    channel: "Telegram",
    text: "Work from home and earn fifty thousand a week. No interview needed. Seats close today, message HR on Telegram to confirm.",
    flags: [
      { phrase: "earn fifty thousand a week", reason: "Unrealistic salary" },
      { phrase: "No interview needed", reason: "No selection process" },
      { phrase: "Seats close today", reason: "Urgency" },
    ],
    domain: "Recruiting over Telegram, no company domain",
    llm: "Pressure to act fast; work-from-home offer scam",
    scores: [78, 68, 86],
  },
  {
    id: "fee-offer",
    channel: "WhatsApp",
    text: "Congratulations, you are selected for a data entry job. Pay the registration fee today and send the payment screenshot to confirm your joining.",
    flags: [
      { phrase: "Pay the registration fee", reason: "Upfront fee", critical: true },
      { phrase: "send the payment screenshot", reason: "Asks for money", critical: true },
      { phrase: "today", reason: "Urgency" },
    ],
    domain: "No company named; contact only by WhatsApp",
    llm: "Fee scam: selection without an application",
    scores: [94, 55, 90],
  },
  {
    id: "lookalike-domain",
    channel: "Email",
    text: "Hiring customer support staff for a bank. Apply with your documents at bank-careers-desk.example or reply to our Gmail recruiter.",
    flags: [{ phrase: "Apply with your documents", reason: "Asks for documents early" }],
    domain: "Lookalike domain; recruiter on a Gmail address",
    llm: "Wording reads like a normal posting",
    scores: [30, 74, 40],
  },
  {
    id: "careers-page",
    channel: "Job portal",
    text: "Backend developer, Pune. Two interview rounds. Apply through the careers page on the company's own domain.",
    flags: [],
    domain: "Trusted job portal; company domain matches",
    llm: "Specific role, process and location",
    scores: [8, 6, 12],
  },
];

export interface Scored {
  posting: SamplePosting;
  critical: number;
  weights: Weights;
  score: number;
  verdict: Verdict;
  confidence: Confidence;
}

export function scorePosting(posting: SamplePosting): Scored {
  const critical = posting.flags.filter((f) => f.critical).length;
  const weights = weightsFor(critical, posting.scores[1]);
  const score = combine(posting.scores, weights);
  return { posting, critical, weights, score, verdict: verdictFor(score), confidence: confidenceFor(posting.scores) };
}

/** "30/30/40" */
export const formatWeights = (w: Weights) => w.map((x) => Math.round(x * 100)).join("/");
