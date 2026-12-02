/**
 * Chip's layout in drawing units. One unit is a millimetre: the face is a
 * 32 mm 8×8 matrix with 3 mm LEDs on a 4 mm pitch (the common 1088AS size),
 * the ESP32-WROOM-32 module is 25.5 × 18 mm, and the perf board is 17 × 24
 * holes on the 2.54 mm grid, with the header-pin feet on the same grid.
 * The figure is 88 units tall, so at the desktop dock size (88 px) one unit
 * is one CSS pixel.
 */

export const HOLE_PITCH = 2.54;

export const VIEW_W = 17 * HOLE_PITCH; // 43.18
export const VIEW_H = 88;

export const FEET = { y: 82, plasticH: 2.5, pinH: 3.5, pins: 3, pinW: 0.64 } as const;

export const BOARD = { x: 0, y: FEET.y - 24 * HOLE_PITCH, w: VIEW_W, h: 24 * HOLE_PITCH } as const;

/** Centre of the first hole; the rest follow on the pitch. */
export const HOLE_ORIGIN = { x: HOLE_PITCH / 2, y: BOARD.y + HOLE_PITCH / 2 } as const;
export const HOLE_COLS = 17;
export const HOLE_ROWS = 24;

export const MATRIX = { x: (VIEW_W - 32) / 2, y: 24.6, size: 32, pitch: 4, ledR: 1.5 } as const;

/** ESP32-WROOM-32 lying on its side: shield on the left, PCB antenna on the right. */
export const MODULE = { x: (VIEW_W - 25.5) / 2, y: 59.6, w: 25.5, h: 18 } as const;

/** Pin centres of the two 3-pin header strips (Chip's feet), on hole columns. */
export const FOOT_PINS: readonly (readonly number[])[] = [
  [0, 1, 2].map((i) => HOLE_ORIGIN.x + i * HOLE_PITCH),
  [14, 15, 16].map((i) => HOLE_ORIGIN.x + i * HOLE_PITCH),
];

/** Edge-mount SMA connector and a short rubber LoRa antenna, top right. */
export const ANTENNA = { cx: 33, baseY: BOARD.y } as const;

/** Where packets leave the antenna (thinking). */
export const ANTENNA_TIP = { x: ANTENNA.cx, y: 1.4 } as const;

/** The rubber antenna flexes about the top of the SMA barrel. */
export const ANTENNA_PIVOT = { x: ANTENNA.cx, y: 13.8 } as const;

/** Small TX LED beside the SMA connector. */
export const TX_LED = { x: 25.6, y: 22.2, w: 1.6, h: 0.9 } as const;

const PIN_EDGE = FEET.pinW / 2;

/** Outer bottom corners of the outermost pins: Chip rocks and falls about these. */
export const PIVOT_LEFT = { x: FOOT_PINS[0][0] - PIN_EDGE, y: VIEW_H } as const;
export const PIVOT_RIGHT = { x: FOOT_PINS[1][2] + PIN_EDGE, y: VIEW_H } as const;

/** Rough centre of mass: the board centre, pulled up a little by the matrix. */
export const COM = { x: VIEW_W / 2, y: 50 } as const;

/** Past this tilt (radians) the centre of mass is outside the feet. */
export const TIP_ANGLE = Math.atan2(COM.x - PIVOT_LEFT.x, VIEW_H - COM.y);

/**
 * Angle (radians) at which Chip lies on its side. The board's top corner on
 * the falling side sits dx outside the pivot and dy above it; after turning
 * by phi its height is dy*cos(phi) - dx*sin(phi), which meets the floor at
 * tan(phi) = dy / dx.
 */
export const REST_ANGLE = Math.atan2(VIEW_H - BOARD.y, PIVOT_LEFT.x - BOARD.x);

/** Centre of the face as a fraction of the figure box (the eyes look from here). */
export const FACE_ANCHOR = {
  x: (MATRIX.x + MATRIX.size / 2) / VIEW_W,
  y: (MATRIX.y + MATRIX.size / 2) / VIEW_H,
} as const;

export const ASPECT = VIEW_W / VIEW_H;
