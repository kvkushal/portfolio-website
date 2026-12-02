/**
 * Parsing and formatting for <Meter>. A display string from content, such as
 * "369.7", "54,753", "2–4" or "1.4M", is split into number and text tokens so
 * each number can count while the text around it stays put. Formatting is
 * locale-free (a comma every three digits, "." for decimals) so the server and
 * every browser produce the same characters.
 */

export type MeterToken =
  | { kind: "number"; value: number; decimals: number; grouped: boolean }
  | { kind: "text"; text: string };

const NUMBER = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

export function parseMeter(display: string): MeterToken[] {
  const tokens: MeterToken[] = [];
  let last = 0;
  for (const match of display.matchAll(NUMBER)) {
    const start = match.index ?? 0;
    if (start > last) tokens.push({ kind: "text", text: display.slice(last, start) });
    const raw = match[0];
    const plain = raw.replace(/,/g, "");
    const dot = plain.indexOf(".");
    tokens.push({
      kind: "number",
      value: Number(plain),
      decimals: dot < 0 ? 0 : plain.length - dot - 1,
      grouped: raw.includes(","),
    });
    last = start + raw.length;
  }
  if (last < display.length) tokens.push({ kind: "text", text: display.slice(last) });
  return tokens;
}

export function formatNumber(value: number, decimals: number, grouped: boolean): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const head = grouped ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole;
  const sign = value < 0 && Number(fixed) !== 0 ? "-" : "";
  return fraction === undefined ? `${sign}${head}` : `${sign}${head}.${fraction}`;
}

/**
 * Counting only makes sense for plain quantities. "<3" or "~95" would show
 * false values on the way ("<0"), so those are shown as they are.
 */
export function isCountable(display: string): boolean {
  return /\d/.test(display) && !/^[<>≤≥~≈]/.test(display.trim());
}

/**
 * The display string at progress t (0..1). Each number moves from 0 to its
 * final value; `from` sets the start of the first number instead (HALO's
 * airtime counts down from the old text packet's 963.6 ms). t >= 1 returns
 * exactly the original string.
 */
export function meterFrame(display: string, tokens: readonly MeterToken[], t: number, from?: number): string {
  if (t >= 1) return display;
  const k = Math.max(0, t);
  // "17/17" reads as passed out of total: only the first number counts.
  const ratio = /^\d+\/\d+$/.test(display);
  let index = 0;
  let out = "";
  for (const token of tokens) {
    if (token.kind === "text") {
      out += token.text;
      continue;
    }
    if (ratio && index > 0) {
      out += formatNumber(token.value, token.decimals, token.grouped);
      index++;
      continue;
    }
    const start = index === 0 && from !== undefined ? from : 0;
    index++;
    out += formatNumber(start + (token.value - start) * k, token.decimals, token.grouped);
  }
  return out;
}

/** The first number in a string, e.g. 963.6 from "963.6 ms with the old text packet". */
export function leadingNumber(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const match = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/.exec(text);
  return match ? Number(match[0].replace(/,/g, "")) : undefined;
}
