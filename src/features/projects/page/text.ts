/**
 * Split a decision into its first sentence (shown as the lead) and the rest.
 * A sentence ends at ".", "!" or "?" followed by a space and a capital letter
 * or digit, so decimals such as "0.03%" never split.
 */
export function splitLead(text: string): { lead: string; rest: string } {
  const match = /^(.+?[.!?])\s+(?=[A-Z0-9])/.exec(text);
  if (!match) return { lead: text, rest: "" };
  return { lead: match[1], rest: text.slice(match[0].length) };
}
