/**
 * Python-compatible rounding and formatting, so thresholds and alert text
 * match backend.py exactly. Python's round() and "{:.1f}" round the exact
 * binary value and break exact ties to even; Number#toFixed breaks them away
 * from zero (0.25 -> "0.3" where Python gives 0.2).
 */

/** Python round(x, digits). */
export function pyRound(x: number, digits = 0): number {
  if (!Number.isFinite(x)) return x;
  // An exact decimal tie at `digits` places is a dyadic rational j / 2^(digits+1) with j odd.
  const dyadic = x * 2 ** (digits + 1);
  if (Number.isInteger(dyadic) && Math.abs(dyadic) % 2 === 1) {
    const scale = 10 ** digits;
    const lower = Math.floor(x * scale);
    const even = lower % 2 === 0 ? lower : lower + 1;
    return even / scale;
  }
  return Number(x.toFixed(digits));
}

/** Python f"{x:.{digits}f}". */
export function pyFixed(x: number, digits: number): string {
  return pyRound(x, digits).toFixed(digits);
}

/** backend.py _n(): one decimal, or none when the rounded value is whole. */
export function numText(v: number): string {
  const r = pyRound(v, 1);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** Python int(): truncate toward zero. */
export function pyInt(x: number): number {
  return Math.trunc(x);
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}
