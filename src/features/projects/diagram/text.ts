/**
 * Line breaking for diagram text. Everything in the diagram is set in Geist
 * Mono, where every glyph advances 0.6 em, so a line's width is its length
 * times 0.6 times the font size. That makes wrapping exact without measuring
 * the DOM, and the server and the browser produce the same layout.
 */

export const MONO_ADVANCE = 0.6;

/** Joiners that read badly at the start of a line; they stay with the word before. */
const JOINERS = new Set(["+", "→", "&", "/"]);

/** Separators that are dropped when a line breaks at them. */
const SEPARATORS = new Set(["·", "|"]);

/** Characters after which a long word may break. */
const BREAK_AFTER = /[-/:._]/;

/** A number and its unit stay on one line: "62 B", "433 MHz", "7 s". */
const NUMBER = /^[\d.,]+[\d]$|^\d$/;
const UNIT = /^(B|KB|MB|GB|s|ms|Hz|kHz|MHz|GHz|dB|dBm|%|°C|m|h)$/;

const len = (s: string) => [...s].length;

export function textWidth(text: string, fontSize: number): number {
  return len(text) * MONO_ADVANCE * fontSize;
}

export function charsThatFit(width: number, fontSize: number): number {
  return Math.max(1, Math.floor(width / (MONO_ADVANCE * fontSize) + 1e-6));
}

/** Split a word that is longer than max at its break characters, then hard. */
function splitWord(word: string, max: number): string[] {
  const out: string[] = [];
  let rest = word;
  while (len(rest) > max) {
    const chars = [...rest];
    let cut = -1;
    // Break after a break character, but never leave fewer than 2 characters on the line.
    for (let i = Math.min(max, chars.length) - 1; i >= 2; i--) {
      if (BREAK_AFTER.test(chars[i])) {
        cut = i + 1;
        break;
      }
    }
    if (cut <= 0) cut = max;
    out.push(chars.slice(0, cut).join(""));
    rest = chars.slice(cut).join("");
  }
  if (rest) out.push(rest);
  return out;
}

interface Word {
  text: string;
  /** Joined to the previous word with " · " when they share a line. */
  separated: boolean;
}

/** Greedy wrap at spaces. Joiners stay on the line before; separators vanish at a break. */
export function wrapText(text: string, maxChars: number): string[] {
  const max = Math.max(1, maxChars);
  const words: Word[] = [];
  let pendingSeparator = false;
  let glueNext = false;
  for (const token of text.split(/\s+/).filter(Boolean)) {
    if (SEPARATORS.has(token)) {
      pendingSeparator = words.length > 0;
      glueNext = false;
      continue;
    }
    const previous = words[words.length - 1];
    const previousLast = previous?.text.split(" ").pop() ?? "";
    // Joiners stay with the word before ("57 →"), and an arrow also takes the
    // word after ("57 → 39"); a count stays with what it counts ("4 classes", "62 B").
    const count = NUMBER.test(previousLast) && (UNIT.test(token) || /^[a-z]/i.test(token)) && !previous?.text.includes(" ");
    if (previous && !pendingSeparator && (JOINERS.has(token) || glueNext || count)) {
      previous.text += ` ${token}`;
      glueNext = token === "→";
      continue;
    }
    words.push({ text: token, separated: pendingSeparator });
    pendingSeparator = false;
    glueNext = false;
  }

  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    // A glued group that cannot fit on one line comes apart at its spaces first.
    const pieces = len(word.text) > max && word.text.includes(" ") ? word.text.split(" ") : [word.text];
    const parts = pieces.flatMap((piece) => (len(piece) > max ? splitWord(piece, max) : [piece]));
    parts.forEach((part, i) => {
      const joint = i === 0 && word.separated ? " · " : " ";
      if (!line) line = part;
      else if (len(line) + len(joint) + len(part) <= max) line += joint + part;
      else {
        lines.push(line);
        line = part;
      }
    });
  }
  if (line) lines.push(line);
  return lines;
}

/** Length of the longest unbreakable piece, for choosing a font size or a width. */
export function longestWord(text: string): number {
  return Math.max(0, ...text.split(/\s+/).map(len));
}
