/**
 * Reading-pace reveal for streamed answers. Gemini sends text in uneven
 * bursts; the transcript shows it word by word at a steady rate instead, and
 * speeds up when it falls behind so it never trails the stream by much.
 * Pure, so it can be unit tested.
 */

export const REVEAL = {
  /** Characters per second when the answer is keeping up. */
  baseCps: 70,
  /** Never trail what has arrived by more than about this long. */
  catchUpMs: 1_200,
  maxCps: 1_200,
} as const;

/** Characters per second for the current backlog. */
export function revealRate(backlog: number): number {
  if (backlog <= 0) return REVEAL.baseCps;
  return Math.min(REVEAL.maxCps, Math.max(REVEAL.baseCps, (backlog * 1000) / REVEAL.catchUpMs));
}

/**
 * Advance the reveal by `dtMs`. `cursor` is fractional progress; the visible
 * length snaps back to the last whole word, unless the text is complete.
 */
export function advance(
  text: string,
  cursor: number,
  dtMs: number,
  complete: boolean,
): { cursor: number; visible: number } {
  const target = text.length;
  const next = Math.min(target, cursor + (revealRate(target - cursor) * dtMs) / 1000);
  if (next >= target && complete) return { cursor: target, visible: target };
  return { cursor: next, visible: wordBoundary(text, Math.floor(next)) };
}

/** The end of the last whole word at or before `index`. */
export function wordBoundary(text: string, index: number): number {
  if (index >= text.length) {
    // The stream may still be mid-word.
    const lastSpace = Math.max(text.lastIndexOf(" "), text.lastIndexOf("\n"));
    return lastSpace < 0 ? 0 : lastSpace + 1;
  }
  for (let i = index; i > 0; i--) {
    if (text[i] === " " || text[i] === "\n") return i + 1;
  }
  return 0;
}

/** Longest stretch of words spoken as one phrase. */
const PHRASE_CHARS = 28;

/**
 * Split newly revealed text into phrases for Chip's mouth and the waveform:
 * after punctuation, at line breaks, or every few words. Returns the phrases
 * ready to speak and the unfinished rest.
 */
export function takePhrases(pending: string, final: boolean): { phrases: string[]; rest: string } {
  const phrases: string[] = [];
  let start = 0;
  for (let i = 0; i < pending.length; i++) {
    const ch = pending[i];
    const next = pending[i + 1];
    // "3." could still become "3.5": wait for the next character unless the text is done.
    const punctuation = /[.,;:!?]/.test(ch) && (next === undefined ? final : /\s/.test(next));
    const long = ch === " " && i - start >= PHRASE_CHARS;
    if (punctuation || ch === "\n" || long) {
      phrases.push(pending.slice(start, i + 1));
      start = i + 1;
    }
  }
  const rest = pending.slice(start);
  if (final && rest.trim()) return { phrases: [...phrases, rest], rest: "" };
  return { phrases, rest };
}
