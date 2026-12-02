/**
 * Glyphs for SignalText's noise. The scramble draws mostly from the text's own
 * characters (repeated OWN_WEIGHT times, since ScrambleText picks uniformly)
 * and sometimes from the rest of the same alphabet (upper case, lower case,
 * digits), so a word looks like it is being tuned in rather than replaced by
 * random symbols.
 */

const OWN_WEIGHT = 4;

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";

export function signalGlyphs(text: string): string {
  const own: string[] = [];
  const seen = new Set<string>();
  let upper = false;
  let lower = false;
  let digit = false;
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    if (!seen.has(ch)) {
      seen.add(ch);
      own.push(ch);
    }
    if (ch >= "A" && ch <= "Z") upper = true;
    else if (ch >= "a" && ch <= "z") lower = true;
    else if (ch >= "0" && ch <= "9") digit = true;
  }
  let pool = own.join("").repeat(OWN_WEIGHT);
  const add = (alphabet: string) => {
    for (const ch of alphabet) {
      if (!seen.has(ch)) {
        seen.add(ch);
        pool += ch;
      }
    }
  };
  if (upper) add(UPPER);
  if (lower) add(LOWER);
  if (digit) add(DIGITS);
  return pool;
}

/** A noise string with the same length and spaces as `text`. */
export function noiseFor(text: string, glyphs: string, random: () => number = Math.random): string {
  if (!glyphs) return text;
  let out = "";
  for (const ch of text) {
    out += /\s/.test(ch) ? ch : glyphs[Math.floor(random() * glyphs.length) % glyphs.length];
  }
  return out;
}
