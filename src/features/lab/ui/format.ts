const formatters = new Map<number, Intl.NumberFormat>();

/** Fixed decimals with thousands separators, e.g. fmt(2465.792, 2) = "2,465.79". */
export function fmt(value: number, decimals = 0): string {
  let f = formatters.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    formatters.set(decimals, f);
  }
  return f.format(value);
}

/** Signed, e.g. "+0.7" or "-1.2"; zero prints as "0.0". */
export function signed(value: number, decimals = 1): string {
  const s = fmt(Math.abs(value), decimals);
  if (Number(s.replace(/,/g, "")) === 0) return s;
  return value > 0 ? `+${s}` : `−${s}`;
}

/** A "nice" step (1, 2 or 5 times a power of ten) giving about `target` intervals over `span`. */
export function niceStep(span: number, target = 6): number {
  if (!(span > 0)) return 1;
  const raw = span / target;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}
