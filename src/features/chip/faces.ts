/**
 * Chip's face is an 8×8 LED matrix. A frame is 64 brightness values in 0..1,
 * row-major, row 0 at the top, column 0 on the left.
 *
 * Faces are composed from parts (eyes, mouth, overlays), so the live face and
 * the static faces in the preview grid come from the same code. Eye positions may be fractional: a fractional
 * offset spreads light across neighbouring LEDs, which is how the eyes slide
 * between positions instead of jumping. At rest they sit on whole LEDs.
 */

export const GRID = 8;
export const LED_COUNT = GRID * GRID;

export type Frame = Float32Array;

export function emptyFrame(): Frame {
  return new Float32Array(LED_COUNT);
}

const ART_LEVELS: Readonly<Record<string, number>> = { "#": 1, o: 0.55, "-": 0.25, ".": 0 };

/**
 * Parse LED art. Rows are separated by whitespace and must all be `width`
 * characters from "#" (full), "o" (mid), "-" (low) and "." (off).
 */
export function parseArt(art: string, width = GRID): number[][] {
  const rows = art.trim().split(/\s+/);
  return rows.map((row, r) => {
    if (row.length !== width) {
      throw new Error(`LED art row ${r} is ${row.length} wide, expected ${width}: "${row}"`);
    }
    return Array.from(row, (ch) => {
      const v = ART_LEVELS[ch];
      if (v === undefined) throw new Error(`Unknown LED art character "${ch}"`);
      return v;
    });
  });
}

/** Parse a full 8×8 bitmap. */
export function parseFrame(art: string): Frame {
  const rows = parseArt(art);
  if (rows.length !== GRID) throw new Error(`LED frame has ${rows.length} rows, expected ${GRID}`);
  const out = emptyFrame();
  rows.forEach((row, r) => row.forEach((v, c) => (out[r * GRID + c] = v)));
  return out;
}

function addLed(out: Frame, c: number, r: number, v: number): void {
  if (v <= 0 || c < 0 || r < 0 || c >= GRID || r >= GRID) return;
  out[r * GRID + c] += v;
}

/** Add one LED's worth of light at a continuous position (bilinear spread). */
function splat(out: Frame, x: number, y: number, v: number): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  addLed(out, ix, iy, v * (1 - fx) * (1 - fy));
  addLed(out, ix + 1, iy, v * fx * (1 - fy));
  addLed(out, ix, iy + 1, v * (1 - fx) * fy);
  addLed(out, ix + 1, iy + 1, v * fx * fy);
}

/** Add a small bitmap with its top-left LED at a continuous position. */
function stamp(out: Frame, rows: readonly (readonly number[])[], x: number, y: number, gain = 1): void {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const v = row[c] * gain;
      if (v > 0) splat(out, x + c, y + r, v);
    }
  }
}

// ---------------------------------------------------------------------------
// Eyes

/**
 * pill: a 2-wide block whose height follows `open` (the default look).
 * soft: relaxed lids, top row half lit (content).
 * ring: 3×3 ring with one dot travelling round it (dazed).
 * line: closed lids.
 */
export type EyeShape = "pill" | "soft" | "ring" | "line";

export interface Eyes {
  shape: EyeShape;
  /** Gaze offset in LEDs. -1..1 is the normal range; fractions blend LEDs. */
  x: number;
  y: number;
  /** 0 closed, 2/3 calm (2 rows), 1 wide (3 rows). Used by pill and soft. */
  open: number;
  /** Ring only: 0..1 position of the travelling dot. */
  phase?: number;
  /** Extra vertical offset for the right eye (a lopsided, woozy look). */
  skew?: number;
  level?: number;
}

/** Calm eye opening: two rows tall. */
export const OPEN_CALM = 2 / 3;
/** Eyes rest on this row boundary; height grows upward from it. */
const EYE_BOTTOM = 4;
const PILL_X: readonly [number, number] = [1, 5];
const RING_X: readonly [number, number] = [0, 5];
const RING_Y = 1;
/** Ring cells clockwise from the top-left corner. */
const RING_PATH: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
];

function drawPill(out: Frame, x0: number, y: number, open: number, level: number, soft: boolean): void {
  const h = 3 * Math.min(1, Math.max(0, open));
  if (h < 1) {
    // Closed or nearly closed: the lid stays visible as a dim line.
    const v = level * (0.32 + 0.68 * h);
    splat(out, x0, EYE_BOTTOM - 1 + y, v);
    splat(out, x0 + 1, EYE_BOTTOM - 1 + y, v);
    return;
  }
  const rows = Math.ceil(h - 1e-6);
  const top = h - (rows - 1);
  for (let r = 0; r < rows; r++) {
    let v = r === 0 ? top : 1;
    if (soft && r === 0 && rows > 1) v *= 0.5;
    const ry = EYE_BOTTOM - rows + r + y;
    splat(out, x0, ry, v * level);
    splat(out, x0 + 1, ry, v * level);
  }
}

function drawRing(out: Frame, x0: number, y: number, phase: number, level: number): void {
  const n = RING_PATH.length;
  const p = ((phase % 1) + 1) % 1;
  const head = Math.floor(p * n);
  for (let i = 0; i < n; i++) {
    const [cx, cy] = RING_PATH[i];
    // Distance behind the head, so the dot leaves a short trail.
    const behind = (head - i + n) % n;
    const v = behind === 0 ? 1 : behind === 1 ? 0.4 : 0.12;
    splat(out, x0 + cx, RING_Y + cy + y, v * level);
  }
}

function drawEyes(out: Frame, eyes: Eyes): void {
  const level = eyes.level ?? 1;
  const skew = eyes.skew ?? 0;
  switch (eyes.shape) {
    case "pill":
    case "soft":
      drawPill(out, PILL_X[0] + eyes.x, eyes.y, eyes.open, level, eyes.shape === "soft");
      drawPill(out, PILL_X[1] + eyes.x, eyes.y + skew, eyes.open, level, eyes.shape === "soft");
      break;
    case "line":
      drawPill(out, PILL_X[0] + eyes.x, eyes.y, 1 / 3, level, false);
      drawPill(out, PILL_X[1] + eyes.x, eyes.y + skew, 1 / 3, level, false);
      break;
    case "ring":
      drawRing(out, RING_X[0] + eyes.x, eyes.y, eyes.phase ?? 0, level);
      drawRing(out, RING_X[1] + eyes.x, eyes.y + skew, eyes.phase ?? 0, level);
      break;
  }
}

// ---------------------------------------------------------------------------
// Mouths (rows 5..7)

/** Talking mouth shapes, picked from letters by textToVisemes(). */
export const VISEMES = ["rest", "mbp", "a", "e", "o", "u", "fv", "l"] as const;
export type Viseme = (typeof VISEMES)[number];

export type Mouth = Viseme | "smile" | "wavy" | "flat";

const MOUTH_ROW = 5;

const MOUTH_ART: Readonly<Record<Mouth, string>> = {
  // Lips at rest: two dim LEDs.
  rest: `
    ........
    ...oo...
    ........`,
  // M, B, P: lips pressed together.
  mbp: `
    ........
    ..####..
    ........`,
  // Open jaw: A, H, long I.
  a: `
    ..####..
    ..#..#..
    ...##...`,
  // Spread lips with teeth: E, I, S, K, G.
  e: `
    .######.
    ..oooo..
    ........`,
  // Round: O.
  o: `
    ...##...
    ..#..#..
    ...##...`,
  // Small and pursed: U, W, Q, R.
  u: `
    ........
    ...##...
    ...##...`,
  // Lower lip under the teeth: F, V.
  fv: `
    ..####..
    ...oo...
    ........`,
  // Tongue behind the teeth: L, T, D, N, TH.
  l: `
    ..####..
    ..#oo#..
    ........`,
  smile: `
    ..o..o..
    ...##...
    ........`,
  wavy: `
    ...#.#..
    ..#.#.#.
    ........`,
  flat: `
    ........
    ..-oo-..
    ........`,
};

const MOUTHS = Object.fromEntries(
  Object.entries(MOUTH_ART).map(([k, art]) => [k, parseArt(art)]),
) as Record<Mouth, number[][]>;

// ---------------------------------------------------------------------------
// Overlays

/** "!" for alerts. */
export const ALERT_FRAME: Frame = parseFrame(`
  ...##...
  ...##...
  ...##...
  ...##...
  ...##...
  ........
  ...##...
  ........
`);

/**
 * The "zZ" strip that scrolls across the top four rows while Chip sleeps:
 * a small z, a gap, a capital Z, then a pause before it repeats.
 */
const SLEEP_STRIP = parseArt(
  `
  ....####.....
  ooo...#......
  .o...#.......
  ooo.####.....
`,
  13,
);
export const SLEEP_STRIP_WIDTH = SLEEP_STRIP[0].length;

/** Write the zZ strip, scrolled left by `offset` columns, into rows 0..3. */
export function drawSleepStrip(out: Frame, offset: number, level = 1): void {
  const w = SLEEP_STRIP_WIDTH;
  const o = ((Math.floor(offset) % w) + w) % w;
  for (let r = 0; r < SLEEP_STRIP.length; r++) {
    for (let c = 0; c < GRID; c++) {
      const v = SLEEP_STRIP[r][(o + c) % w] * level;
      if (v > 0) out[r * GRID + c] += v;
    }
  }
}

// ---------------------------------------------------------------------------
// Composition

export interface Scan {
  /** 0..1 across the scan range (columns 1..6 of the mouth row). */
  x: number;
  dir: 1 | -1;
}

export interface FaceSpec {
  eyes?: Eyes | null;
  mouth?: Mouth | null;
  mouthLevel?: number;
  /** Thinking: a dot sweeping the mouth row with a short trail. */
  scan?: Scan | null;
  /** zZ strip scroll offset in columns (sleeping). */
  sleep?: number | null;
  sleepLevel?: number;
  /** A full-frame overlay drawn on top, e.g. ALERT_FRAME. */
  overlay?: Frame | null;
  /** Global brightness multiplier. */
  level?: number;
}

const SCAN_ROW = 6;
const SCAN_FROM = 1;
const SCAN_SPAN = 5;

function drawScan(out: Frame, scan: Scan): void {
  const x = SCAN_FROM + Math.min(1, Math.max(0, scan.x)) * SCAN_SPAN;
  splat(out, x, SCAN_ROW, 1);
  splat(out, x - scan.dir * 1, SCAN_ROW, 0.38);
  splat(out, x - scan.dir * 2, SCAN_ROW, 0.14);
  // Faint track so the sweep reads as a range.
  for (let c = SCAN_FROM; c <= SCAN_FROM + SCAN_SPAN; c++) addLed(out, c, SCAN_ROW, 0.06);
}

/** Compose a face into `out` (cleared first). Values end clamped to 0..1. */
export function composeFace(spec: FaceSpec, out: Frame = emptyFrame()): Frame {
  out.fill(0);
  if (spec.eyes) drawEyes(out, spec.eyes);
  if (spec.mouth) stamp(out, MOUTHS[spec.mouth], 0, MOUTH_ROW, spec.mouthLevel ?? 1);
  if (spec.scan) drawScan(out, spec.scan);
  if (spec.sleep != null) drawSleepStrip(out, spec.sleep, spec.sleepLevel ?? 1);
  if (spec.overlay) for (let i = 0; i < LED_COUNT; i++) out[i] += spec.overlay[i];
  const level = spec.level ?? 1;
  for (let i = 0; i < LED_COUNT; i++) out[i] = Math.min(1, Math.max(0, out[i])) * level;
  return out;
}

/**
 * Rotate a frame by quarter turns (positive = clockwise) into `out`.
 * Used when Chip lies on its side: the display turns to stay upright,
 * the way an orientation sensor would rotate it.
 */
export function rotateFrame(src: Frame, quarterTurns: number, out: Frame = emptyFrame()): Frame {
  const q = ((quarterTurns % 4) + 4) % 4;
  const n = GRID;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let sr = r;
      let sc = c;
      if (q === 1) {
        sr = n - 1 - c;
        sc = r;
      } else if (q === 2) {
        sr = n - 1 - r;
        sc = n - 1 - c;
      } else if (q === 3) {
        sr = c;
        sc = n - 1 - r;
      }
      out[r * n + c] = src[sr * n + sc];
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Named faces (the preview grid and the static `face` prop)

const pill = (x: number, y: number, open = OPEN_CALM): Eyes => ({ shape: "pill", x, y, open });

const talk = (mouth: Viseme): FaceSpec => ({ eyes: pill(0, 0), mouth });

export const FACE_SPECS = {
  neutral: { eyes: pill(0, 0), mouth: "rest" },
  attentive: { eyes: pill(0, 0, 1), mouth: "rest" },
  "blink-half": { eyes: pill(0, 0, 1 / 3), mouth: "rest" },
  "blink-closed": { eyes: pill(0, 0, 0), mouth: "rest" },
  "look-left": { eyes: pill(-1, 0), mouth: "rest" },
  "look-right": { eyes: pill(1, 0), mouth: "rest" },
  "look-up": { eyes: pill(0, -1), mouth: "rest" },
  "look-down": { eyes: pill(0, 1), mouth: "rest" },
  "look-up-left": { eyes: pill(-1, -1), mouth: "rest" },
  "look-up-right": { eyes: pill(1, -1), mouth: "rest" },
  "look-down-left": { eyes: pill(-1, 1), mouth: "rest" },
  "look-down-right": { eyes: pill(1, 1), mouth: "rest" },
  content: { eyes: { shape: "soft", x: 0, y: 0, open: OPEN_CALM }, mouth: "smile" },
  thinking: { eyes: pill(1, -1), scan: { x: 0.6, dir: 1 } },
  "talk-mbp": talk("mbp"),
  "talk-a": talk("a"),
  "talk-e": talk("e"),
  "talk-o": talk("o"),
  "talk-u": talk("u"),
  "talk-fv": talk("fv"),
  "talk-l": talk("l"),
  sleeping: {
    eyes: { shape: "line", x: 0, y: 2, open: 0, level: 0.85 },
    sleep: 0,
    sleepLevel: 0.9,
    level: 0.55,
  },
  dazed: { eyes: { shape: "ring", x: 0, y: 0, open: 1, phase: 0.3 }, mouth: "wavy" },
  woozy: { eyes: { shape: "line", x: 0, y: 0, open: 0, skew: -1, level: 0.8 }, mouth: "flat" },
  alert: { overlay: ALERT_FRAME },
} satisfies Record<string, FaceSpec>;

export type FaceName = keyof typeof FACE_SPECS;

export const FACE_NAMES = Object.keys(FACE_SPECS) as FaceName[];

export const FACES: Readonly<Record<FaceName, Frame>> = Object.fromEntries(
  FACE_NAMES.map((name) => [name, composeFace(FACE_SPECS[name])]),
) as Record<FaceName, Frame>;

/** Short human labels for the preview grid. */
export const FACE_LABELS: Readonly<Record<FaceName, string>> = {
  neutral: "Neutral",
  attentive: "Attentive",
  "blink-half": "Blink, half",
  "blink-closed": "Blink, closed",
  "look-left": "Look left",
  "look-right": "Look right",
  "look-up": "Look up",
  "look-down": "Look down",
  "look-up-left": "Up left",
  "look-up-right": "Up right",
  "look-down-left": "Down left",
  "look-down-right": "Down right",
  content: "Content",
  thinking: "Thinking",
  "talk-mbp": "Mouth: M B P",
  "talk-a": "Mouth: A",
  "talk-e": "Mouth: E S K",
  "talk-o": "Mouth: O",
  "talk-u": "Mouth: U W R",
  "talk-fv": "Mouth: F V",
  "talk-l": "Mouth: L T D N",
  sleeping: "Sleeping",
  dazed: "Dazed",
  woozy: "Down, waiting",
  alert: "Alert",
};
