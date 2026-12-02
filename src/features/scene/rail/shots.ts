import { CHAPTER_IDS, type ChapterId } from "@/content/types";
import data from "./shots.json";

export type Vec3 = readonly [number, number, number];

/** A named camera shot. Positions in metres, fov is vertical in degrees. */
export interface Shot {
  position: Vec3;
  target: Vec3;
  fov: number;
  /** Distance from the camera to the subject, for depth of field. */
  focus: number;
  /** Exposure offset in EV on top of config EXPOSURE (0 when omitted). */
  exposure: number;
}

/**
 * A second (or third) shot inside one chapter. The camera eases from the
 * previous shot of the chapter into this one while the chapter progress runs
 * through `window`, then holds it until the chapter hands over. `vias` are
 * waypoints it passes on the way in (a beat may cross the room).
 */
export interface Beat extends Shot {
  window: readonly [number, number];
  vias?: readonly Via[];
}

/** One place the camera holds on: a chapter's main shot or one of its beats. */
export interface Stop {
  chapter: ChapterId;
  /** 0 for the main shot, 1.. for beats. */
  beat: number;
  shot: Shot;
  /** Waypoints into this stop from the previous one (beats only). */
  vias?: readonly Via[];
}

/** A waypoint the camera passes between two consecutive shots. */
export interface Via {
  position: Vec3;
  /** Where to look while passing; defaults to a blend of the two shot targets. */
  target?: Vec3;
}

interface RawShot {
  position: number[];
  target: number[];
  fov: number;
  focus: number;
  exposure?: number;
  beats?: {
    window: number[];
    position: number[];
    target: number[];
    fov: number;
    focus: number;
    exposure?: number;
    vias?: { position: number[]; target?: number[] }[];
  }[];
}

function vec3(v: readonly number[], where: string): Vec3 {
  if (v.length !== 3 || v.some((n) => !Number.isFinite(n))) {
    throw new Error(`shots.json: ${where} must be three numbers`);
  }
  return [v[0], v[1], v[2]];
}

function shotOf(s: Omit<RawShot, "beats">, where: string): Shot {
  const exposure = s.exposure ?? 0;
  if (!Number.isFinite(exposure)) throw new Error(`shots.json: ${where}.exposure must be a number`);
  return {
    position: vec3(s.position, `${where}.position`),
    target: vec3(s.target, `${where}.target`),
    fov: s.fov,
    focus: s.focus,
    exposure,
  };
}

const RAW = data as Record<string, RawShot>;

function parseShots(): Record<ChapterId, Shot> {
  const out = {} as Record<ChapterId, Shot>;
  for (const id of CHAPTER_IDS) {
    const s = RAW[id];
    if (!s) throw new Error(`shots.json: missing shot for chapter "${id}"`);
    out[id] = shotOf(s, id);
  }
  return out;
}

function parseBeats(): Partial<Record<ChapterId, readonly Beat[]>> {
  const out: Partial<Record<ChapterId, Beat[]>> = {};
  for (const id of CHAPTER_IDS) {
    const list = RAW[id]?.beats;
    if (!list?.length) continue;
    out[id] = list.map((b, i) => {
      const where = `${id}.beats[${i}]`;
      const [a, c] = b.window;
      if (!(b.window.length === 2 && a >= 0 && c <= 1 && a < c)) throw new Error(`shots.json: ${where}.window must be [from, to] inside 0..1`);
      const vias = (b.vias ?? []).map((v, j) => ({
        position: vec3(v.position, `${where}.vias[${j}].position`),
        ...(v.target ? { target: vec3(v.target, `${where}.vias[${j}].target`) } : {}),
      }));
      return { ...shotOf(b, where), window: [a, c] as const, ...(vias.length ? { vias } : {}) };
    });
  }
  return out;
}

/**
 * The main shot of each chapter, choreographed as one move through the
 * garage: the pit wall for boot and hero, a slow move down the room for
 * about, a high wide for experience, the pit wall seen from the bench for
 * projects, the bench for HALO (with a wider beat for the packet journey),
 * the radio console for G2P, the phone for DetectAI, the pit wall screens for
 * ScamShield and Aadhaar, the TV wall for HLS, the plant shelf for
 * PlantasticCare, the strategy screen for F1 and the pit wall desk for the
 * radio. Shared with blender/build_garage.py, which renders the lite-tier
 * stills from it.
 */
export const SHOTS: Readonly<Record<ChapterId, Shot>> = parseShots();

/** Extra shots inside a chapter, in order (see Beat). */
export const BEATS: Readonly<Partial<Record<ChapterId, readonly Beat[]>>> = parseBeats();

/** Chapters in rail order. */
export const RAIL: readonly ChapterId[] = CHAPTER_IDS;

/** Every shot the camera holds on, in rail order: each chapter's main shot, then its beats. */
export const STOPS: readonly Stop[] = RAIL.flatMap((chapter) => [
  { chapter, beat: 0, shot: SHOTS[chapter] },
  ...(BEATS[chapter] ?? []).map((shot, i) => ({ chapter, beat: i + 1, shot, vias: shot.vias })),
]);

const FIRST_STOP = new Map<ChapterId, number>();
STOPS.forEach((s, i) => {
  if (!FIRST_STOP.has(s.chapter)) FIRST_STOP.set(s.chapter, i);
});

/** Index in STOPS of a chapter's main shot. */
export function stopIndex(id: ChapterId): number {
  return FIRST_STOP.get(id) ?? 0;
}

/** Index in STOPS of a chapter's last shot (its main shot when it has no beats). */
export function lastStopIndex(id: ChapterId): number {
  return stopIndex(id) + (BEATS[id]?.length ?? 0);
}

/**
 * Waypoints between consecutive chapters (from the last shot of one to the
 * first shot of the next), keyed "from>to". They keep transitions clear of
 * the pit wall gantry (top beam at 2.38 m, z = 2.47) and the monitors, and
 * shape the moves. The HALO hand-off happens inside its chapter: the last
 * HALO beat is the command center view, held through HALO_COMMAND_HOLD.
 */
export const VIAS: Readonly<Partial<Record<string, readonly Via[]>>> = {
  // Up and over the gantry from behind the operators, so the about move starts on the room side of it.
  "hero>about": [{ position: [0.95, 2.75, 3.6], target: [-1.2, 1.3, -1.6] }],
  "about>experience": [{ position: [-1.7, 2.45, -0.1], target: [1.4, 1.3, -3.9] }],
  // Down from the high corner to desk height behind the monitors, panning onto the pit wall.
  "experience>projects": [{ position: [-2.7, 1.85, 0.3], target: [2.6, 1.45, -0.7] }],
  // From behind the monitors round to the bench: a pan to the right while pulling back.
  "projects>halo": [{ position: [-1.3, 1.6, -2.5], target: [2.0, 1.2, -2.0] }],
  // HALO ends on the command center (its last beat); G2P's console is just along the desk.
  "halo>g2p": [{ position: [-1.55, 1.5, 4.25], target: [-1.6, 1.0, 2.8] }],
  "g2p>detectai": [
    { position: [-1.4, 2.0, 4.1], target: [-1.0, 1.4, 1.0] },
    { position: [-0.3, 2.6, 0.6], target: [0.5, 1.1, -3.6] },
  ],
  "detectai>scamshield": [
    { position: [0.4, 2.55, -1.2], target: [-0.6, 1.3, -3.6] },
    { position: [-0.8, 2.0, 4.3], target: [-1.5, 1.2, 2.7] },
  ],
  "scamshield>aadhaar-nexus": [{ position: [-0.15, 1.55, 4.6], target: [-0.3, 1.1, 2.8] }],
  "aadhaar-nexus>hls-monitor": [
    { position: [-1.6, 1.8, 4.2], target: [-3.4, 1.5, 2.0] },
    { position: [-3.0, 1.9, 3.4], target: [-6.2, 1.6, 1.2] },
  ],
  "hls-monitor>plantasticcare": [{ position: [0.8, 2.3, 1.7], target: [3.4, 1.4, 0.6] }],
  "plantasticcare>f1-race-predictor": [
    { position: [4.2, 1.8, 2.0], target: [3.0, 1.3, 3.0] },
    { position: [2.6, 1.6, 4.3], target: [1.7, 1.15, 2.9] },
  ],
  "f1-race-predictor>radio": [{ position: [-0.05, 1.6, 4.6], target: [-1.0, 1.0, 2.8] }],
};
