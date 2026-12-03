import type { HaloNodeKey } from "./parts";

/**
 * Scroll choreography for the HALO chapter, as pure functions of the chapter
 * progress (0..1). The rig reads the store, damps the progress and calls
 * haloFrame() every frame; nothing here touches three.js or React.
 *
 *   0.00 to 0.20  the three nodes settle into a camera-facing layout
 *   0.20 to 0.425 each node in turn explodes into its parts with callouts and
 *                 drops back (arm, then chest, then gateway: the data path)
 *   0.45 to 0.57  packet journey on the bench: ESP-NOW hop, then the LoRa chirp
 *   0.57 to 0.68  hand-off: from the gateway's USB port up across the room to
 *                 the HALO screen on the pit wall, with the camera following
 *   0.68 to 0.85  the camera holds on the command center (HALO_COMMAND_HOLD
 *                 in src/features/scene/rail), then moves on to G2P
 */

export const NODE_ORDER: readonly HaloNodeKey[] = ["arm", "chest", "gateway"];

export const WINDOWS = {
  settle: [0.0, 0.2],
  // rise start, fully apart, start dropping, back in place
  explode: { arm: [0.2, 0.23, 0.26, 0.275], chest: [0.275, 0.305, 0.335, 0.35], gateway: [0.35, 0.38, 0.41, 0.425] },
  espnow: [0.45, 0.5],
  lora: [0.5, 0.57],
  handoff: [0.57, 0.68],
} as const satisfies {
  settle: readonly [number, number];
  explode: Record<HaloNodeKey, readonly [number, number, number, number]>;
  espnow: readonly [number, number];
  lora: readonly [number, number];
  handoff: readonly [number, number];
};

/** Exponent on the hand-off's progress (1 = constant speed along its arc). */
export const HANDOFF_EASE = 1.6;

export type HopName = "espnow" | "lora" | "handoff";
export const HOPS: readonly HopName[] = ["espnow", "lora", "handoff"];

export interface HaloFrame {
  /** 0 = as photographed on the bench, 1 = camera-facing layout. */
  settle: number;
  /** Per node, 0 = assembled, 1 = fully exploded. */
  explode: Record<HaloNodeKey, number>;
  /** Per node callout opacity. */
  callouts: Record<HaloNodeKey, number>;
  /** Progress of the packet along each hop, 0..1 (0 before it starts, 1 once done). */
  hop: Record<HopName, number>;
  /** Opacity of each hop's label: on while the hop runs, dimmed once passed. */
  hopLabel: Record<HopName, number>;
  /** 0..1 while the packet layer is on screen. */
  journey: number;
  /** 0..1: how far the airtime readout has filled in. */
  readout: number;
  /**
   * 1 while the packet is on the bench; fades to 0 as the hand-off gets under
   * way, taking the bench hops' labels and the airtime readout with it, so
   * they do not trail across the room behind the camera.
   */
  bench: number;
  /**
   * 1 while the journey's labels, readout and trails are shown; fades to 0
   * once the packet has landed, so the command center hold is uncluttered.
   */
  clear: number;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Linear 0..1 position of x inside [a, b]. */
export function span(x: number, a: number, b: number): number {
  return clamp01((x - a) / (b - a));
}

export function smooth(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/** Expo-out, the site's entrance curve (cubic-bezier(0.16, 1, 0.3, 1) in CSS). */
export function expoOut(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function quartInOut(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
}

export function haloFrame(p: number): HaloFrame {
  const x = clamp01(p);

  const explode = {} as Record<HaloNodeKey, number>;
  const callouts = {} as Record<HaloNodeKey, number>;
  for (const key of NODE_ORDER) {
    const [a, b, c, d] = WINDOWS.explode[key];
    const rise = quartInOut(span(x, a, b));
    const fall = 1 - quartInOut(span(x, c, d));
    explode[key] = rise * fall;
    // callouts come in once the parts are mostly apart and leave as they start to drop
    callouts[key] = smooth(span(x, a + (b - a) * 0.6, b + 0.004)) * (1 - smooth(span(x, c - 0.006, c + 0.006)));
  }

  const [h0] = WINDOWS.handoff;
  const bench = 1 - smooth(span(x, h0, h0 + 0.025));
  const hop = {} as Record<HopName, number>;
  const hopLabel = {} as Record<HopName, number>;
  for (const name of HOPS) {
    const [a, b] = WINDOWS[name];
    // The hand-off starts slowly and speeds up: the packet lifts off the bench
    // in view, stays ahead of the camera as it pulls back, then overtakes it
    // and dives onto the pit wall screen as the camera turns to face it.
    hop[name] = name === "handoff" ? Math.pow(span(x, a, b), HANDOFF_EASE) : span(x, a, b);
    const on = smooth(span(x, a - 0.01, a + 0.02));
    const after = span(x, b, b + 0.04);
    // the hand-off's label goes as the packet lands, so it never sits on the command center
    const landed = name === "handoff" ? 1 - smooth(span(x, b - 0.02, b)) : bench;
    hopLabel[name] = on * (1 - 0.6 * after) * landed;
  }

  const [j0] = WINDOWS.espnow;
  const journey = smooth(span(x, j0 - 0.02, j0 + 0.01));
  const [l0, l1] = WINDOWS.lora;
  const readout = expoOut(span(x, l0 + 0.01, l1));
  const [, h1] = WINDOWS.handoff;
  const clear = 1 - smooth(span(x, h1, h1 + 0.03));

  return {
    settle: quartInOut(span(x, WINDOWS.settle[0], WINDOWS.settle[1])),
    explode,
    callouts,
    hop,
    hopLabel,
    journey,
    readout,
    bench,
    clear,
  };
}

/** Which hop the packet is on, or null outside the journey. */
export function activeHop(p: number): HopName | null {
  for (const name of HOPS) {
    const [a, b] = WINDOWS[name];
    if (p >= a && p < b) return name;
  }
  return p >= WINDOWS.handoff[1] ? "handoff" : null;
}
