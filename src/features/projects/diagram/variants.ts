import { horizontalMinWidth } from "./layout";

/**
 * Which layout the page shows, by the width of the diagram's container.
 * Tailwind only generates classes it can read in the source, so the container
 * thresholds are written out here. layout.test.ts checks that each number
 * equals horizontalMinWidth(columns), the width at which the horizontal
 * layout's smallest text reaches 12 px.
 */

/** Container width from which the wider vertical layout (560 units) is used. */
export const V_WIDE_FROM = 560;

/** Container width from which the vertical layout and the hop list sit side by side. */
export const SIDE_BY_SIDE_FROM = 880;

interface VariantClasses {
  h: string;
  vWide: string;
  vNarrow: string;
  /** Grid columns for the figure body while the vertical layout is shown on a wide container. */
  body: string;
}

const CLASSES: Record<number, VariantClasses> = {
  2: {
    h: "hidden @min-[399px]:block",
    vWide: "hidden",
    vNarrow: "block @min-[399px]:hidden",
    body: "",
  },
  3: {
    h: "hidden @min-[636px]:block",
    vWide: "hidden @min-[560px]:block @min-[636px]:hidden",
    vNarrow: "block @min-[560px]:hidden",
    body: "",
  },
  4: {
    h: "hidden @min-[872px]:block",
    vWide: "hidden @min-[560px]:block @min-[872px]:hidden",
    vNarrow: "block @min-[560px]:hidden",
    body: "",
  },
  5: {
    h: "hidden @min-[1034px]:block",
    vWide: "hidden @min-[560px]:block @min-[1034px]:hidden",
    vNarrow: "block @min-[560px]:hidden",
    body: "@min-[880px]:grid-cols-[minmax(0,560px)_minmax(0,1fr)] @min-[1034px]:grid-cols-1",
  },
  6: {
    h: "hidden @min-[1138px]:block",
    vWide: "hidden @min-[560px]:block @min-[1138px]:hidden",
    vNarrow: "block @min-[560px]:hidden",
    body: "@min-[880px]:grid-cols-[minmax(0,560px)_minmax(0,1fr)] @min-[1138px]:grid-cols-1",
  },
  7: {
    h: "hidden @min-[1263px]:block",
    vWide: "hidden @min-[560px]:block @min-[1263px]:hidden",
    vNarrow: "block @min-[560px]:hidden",
    body: "@min-[880px]:grid-cols-[minmax(0,560px)_minmax(0,1fr)] @min-[1263px]:grid-cols-1",
  },
};

export function variantClasses(columns: number): VariantClasses {
  const clamped = Math.min(7, Math.max(2, columns));
  return CLASSES[clamped];
}

/** For tests: the threshold written into each horizontal class. */
export function writtenThreshold(columns: number): number {
  const match = /@min-\[(\d+)px\]:block/.exec(variantClasses(columns).h);
  return match ? Number(match[1]) : Number.NaN;
}

export function expectedThreshold(columns: number): number {
  return horizontalMinWidth(columns);
}
