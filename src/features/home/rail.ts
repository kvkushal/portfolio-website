import type { ChapterId } from "@/content/types";

/**
 * Scroll position to camera-rail reading. Pure, so it is unit-tested and the
 * scene can reuse it.
 *
 * Contract (what the store values mean):
 * - The reference line is the vertical middle of the viewport.
 * - `chapter` is the chapter whose section contains the reference line.
 * - `chapterProgress` is how far the line is through that section: 0 at its
 *   top edge, 1 at its bottom edge. Consecutive chapters meet at 1 and 0, so
 *   the scene's railParam() (hold in the middle, move across the boundary)
 *   lines up with the moment one overlay hands over to the next.
 * - `railProgress` is plain document progress through the home: 0 at the top,
 *   1 when the home has been scrolled to its end.
 */

export interface RailSpan {
  id: ChapterId;
  /** Section top in document pixels. */
  top: number;
  /** Section height in pixels. Zero-height sections (boot) are never current. */
  height: number;
}

export interface RailReading {
  chapter: ChapterId;
  chapterProgress: number;
  railProgress: number;
}

/** Reference line as a fraction of the viewport height. */
export const REFERENCE_LINE = 0.5;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Read the rail. `spans` must be sorted by top. `railEnd` is the scroll
 * position where the home ends (its bottom edge at the viewport bottom).
 */
export function readRail(
  spans: readonly RailSpan[],
  scrollY: number,
  viewportHeight: number,
  railEnd: number,
): RailReading | null {
  const line = scrollY + viewportHeight * REFERENCE_LINE;
  let current = -1;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (span.height <= 0) continue;
    if (current < 0 || span.top <= line) current = i;
    else break;
  }
  if (current < 0) return null;
  const span = spans[current];
  return {
    chapter: span.id,
    chapterProgress: clamp01((line - span.top) / span.height),
    railProgress: railEnd > 0 ? clamp01(scrollY / railEnd) : 0,
  };
}

/**
 * Where a full-viewport sticky overlay is pinned, in chapterProgress units,
 * for a section `sectionVh` tall: from the section top reaching the viewport
 * top to the section bottom reaching the viewport bottom. A 220vh section is
 * pinned from about 0.23 to 0.77.
 */
export function pinnedRange(sectionVh: number, viewportVh = 100): [number, number] {
  if (sectionVh <= viewportVh) {
    const mid = clamp01((viewportVh * REFERENCE_LINE) / Math.max(sectionVh, 1));
    return [mid, mid];
  }
  const start = (viewportVh * REFERENCE_LINE) / sectionVh;
  return [start, 1 - start];
}
