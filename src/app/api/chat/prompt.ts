import "server-only";

import { chapterById } from "@/content/chapters";
import { chipKnowledge, chipPersona } from "@/content/chip/knowledge";
import type { ChapterId } from "@/content/types";
import type { RadioMode } from "@/features/radio/protocol";

const MODE_RULES: Readonly<Record<RadioMode, string>> = {
  recruiter:
    "Mode: recruiter. The visitor wants the 60-second version. Answer in 2 to 4 short sentences: lead with the outcome, use plain words, and leave jargon out unless they ask for it.",
  engineer:
    "Mode: engineer. The visitor wants depth. Answer in up to 8 sentences or a short list. Give the protocols, algorithms, numbers and trade-offs from the knowledge. On team projects, explain the system in depth and do not say who built which part.",
};

function place(chapter: ChapterId): string {
  if (chapter === "boot" || chapter === "hero") return "the top of the home page";
  const c = chapterById[chapter];
  return c.p ? `P${c.p} ${c.label}` : `the ${c.label} section`;
}

/**
 * Persona and knowledge first (the same for every request, which helps
 * Gemini's prompt caching), then the per-request part.
 */
export function buildSystemInstruction(mode: RadioMode, chapter: ChapterId): string {
  return [
    chipPersona(),
    chipKnowledge(),
    "## This conversation",
    MODE_RULES[mode],
    `The visitor is looking at ${place(chapter)} (id: ${chapter}). If they say "this" or "here", they most likely mean it.`,
  ].join("\n\n");
}
