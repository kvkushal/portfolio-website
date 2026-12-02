import { MAX_MESSAGE_CHARS, MAX_TURNS, type WireMessage } from "./protocol";
import type { Turn } from "./store";

/** Fit one turn into the per-message cap, cutting at a word. */
export function clip(text: string, max = MAX_MESSAGE_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  const cut = trimmed.slice(0, max - 1).replace(/\s+\S*$/, "");
  return `${cut || trimmed.slice(0, max - 1)}…`;
}

/**
 * The conversation as the API takes it: answered questions with their
 * replies, then the new question. Questions that got no answer (an error, a
 * stop before any text) are left out, and so is anything beyond the last 12
 * turns. The result always starts and ends with the visitor.
 */
export function buildHistory(turns: readonly Turn[], question: string): WireMessage[] {
  const messages: WireMessage[] = [];
  for (let i = 0; i < turns.length; i++) {
    const turn = turns[i];
    if (turn.kind !== "user") continue;
    const reply = turns[i + 1];
    if (reply?.kind !== "chip" || !reply.text.trim() || reply.status === "error" || reply.status === "waiting") continue;
    messages.push({ role: "user", text: clip(turn.text) }, { role: "model", text: clip(reply.text) });
    i += 1;
  }
  messages.push({ role: "user", text: clip(question) });
  let start = Math.max(0, messages.length - MAX_TURNS);
  if (messages[start].role !== "user") start += 1;
  return messages.slice(start);
}
