/**
 * Month arithmetic for the experience stint chart. The chart runs from the
 * start of 2023 to the end of 2027 (the degree's "race"); positions are
 * fractions of that width. Pure, so the layout is unit-tested.
 */

export const CHART_FIRST_YEAR = 2023;
export const CHART_LAST_YEAR = 2027;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Months since year 0 for "YYYY-MM". */
export function monthNumber(ym: string): number {
  const m = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!m) throw new Error(`Expected YYYY-MM, got "${ym}"`);
  const month = Number(m[2]);
  if (month < 1 || month > 12) throw new Error(`Bad month in "${ym}"`);
  return Number(m[1]) * 12 + (month - 1);
}

const DOMAIN_START = CHART_FIRST_YEAR * 12;
const DOMAIN_END = (CHART_LAST_YEAR + 1) * 12; // exclusive: the end of December 2027
const DOMAIN = DOMAIN_END - DOMAIN_START;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Left edge of a month (its first day) as a fraction of the chart. */
export function monthStart(ym: string): number {
  return clamp01((monthNumber(ym) - DOMAIN_START) / DOMAIN);
}

/** Right edge of a month (the end of its last day) as a fraction of the chart. */
export function monthEnd(ym: string): number {
  return clamp01((monthNumber(ym) + 1 - DOMAIN_START) / DOMAIN);
}

/** A date's position, for the "now" marker. */
export function datePosition(date: Date): number {
  const months = date.getFullYear() * 12 + date.getMonth() + (date.getDate() - 1) / 31;
  return clamp01((months - DOMAIN_START) / DOMAIN);
}

export interface YearCell {
  year: number;
  start: number;
  end: number;
}

/** One cell per year, 2023 to 2027. */
export function yearCells(): YearCell[] {
  const out: YearCell[] = [];
  for (let y = CHART_FIRST_YEAR; y <= CHART_LAST_YEAR; y++) {
    out.push({ year: y, start: monthStart(`${y}-01`), end: monthEnd(`${y}-12`) });
  }
  return out;
}

export interface Period {
  start: string;
  /** null for "present". */
  end: string | null;
}

/**
 * Parse a content period label such as "Sep 2025 to Oct 2026" or
 * "Oct 2023 to present". Returns null when the label has another shape
 * (for example "Dec 2023 and Sep 2025").
 */
export function parsePeriodLabel(label: string): Period | null {
  const m = /^([A-Z][a-z]{2}) (\d{4}) to (?:([A-Z][a-z]{2}) (\d{4})|present)$/.exec(label.trim());
  if (!m) return null;
  const month = (name: string) => {
    const i = MONTHS.indexOf(name as (typeof MONTHS)[number]);
    if (i < 0) throw new Error(`Unknown month "${name}" in "${label}"`);
    return String(i + 1).padStart(2, "0");
  };
  const start = `${m[2]}-${month(m[1])}`;
  const end = m[3] && m[4] ? `${m[4]}-${month(m[3])}` : null;
  return { start, end };
}
