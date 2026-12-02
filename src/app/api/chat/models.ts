import { ThinkingLevel, type GenerateContentConfig } from "@google/genai";
import type { RadioMode } from "@/features/radio/protocol";

/**
 * Which Gemini models answer, in order, and how long each one gets. Model
 * order is docs/HANDOFF.md decision 6. The timings come from probes on this
 * key with the full prompt (about 12k tokens) on 2026-12-01:
 *
 * - gemini-3.5-flash-lite: first token in 1.5, 2.0 and 6.2 s, plus two fast
 *   503 "high demand" replies (0.6 and 1.1 s). Hence a second try and a hedge.
 * - gemini-3.1-flash-lite: first token in 1.8, 14.8, 63.5 and 69.5 s.
 * - gemini-2.5-flash-lite: 404 "no longer available to new users". It stays
 *   last because decision 6 lists it; the 404 comes back in about 0.2 s.
 * - gemini-3.8-flash: 503 after 419 s; 400 for thinkingLevel MINIMAL, so LOW.
 *
 * Gemini 3.5 and later ignore temperature (AI Studio's Gemini 3.6 notes say
 * future models will reject it), so only the 2.x model gets one.
 */

export interface ModelAttempt {
  model: string;
  /** Abort if no text or function call arrives within this many ms of the start. */
  ttftMs: number;
  /** If nothing has arrived after this many ms, start the next attempt alongside this one. */
  hedgeAfterMs?: number;
  config: Pick<GenerateContentConfig, "temperature" | "thinkingConfig" | "maxOutputTokens">;
}

/** Whole request budget, from the first byte in to the last byte out. */
export const REQUEST_DEADLINE_MS = 25_000;

/** Cap on the answer length (about 350 words). */
export const MAX_OUTPUT_TOKENS = 500;

const minimal = { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } };

const FLASH_LITE_35: ModelAttempt = {
  model: "gemini-3.5-flash-lite",
  ttftMs: 9_000,
  hedgeAfterMs: 3_500,
  config: minimal,
};

const FLASH_LITE_31: ModelAttempt = {
  model: "gemini-3.1-flash-lite",
  ttftMs: 15_000,
  hedgeAfterMs: 4_000,
  config: minimal,
};

const FLASH_LITE_25: ModelAttempt = {
  model: "gemini-2.5-flash-lite",
  ttftMs: 6_000,
  config: { temperature: 0.3, thinkingConfig: { thinkingBudget: 0 } },
};

const FLASH_38: ModelAttempt = {
  model: "gemini-3.8-flash",
  ttftMs: 6_000,
  hedgeAfterMs: 3_000,
  // LOW thinking spends part of the output budget, so give it headroom.
  config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, maxOutputTokens: 900 },
};

const LITE_CHAIN = [FLASH_LITE_35, FLASH_LITE_35, FLASH_LITE_31, FLASH_LITE_25] as const;

export const MODEL_PLANS: Readonly<Record<RadioMode, readonly ModelAttempt[]>> = {
  recruiter: LITE_CHAIN,
  engineer: [FLASH_38, ...LITE_CHAIN],
};
