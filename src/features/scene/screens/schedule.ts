import type { ChapterId } from "@/content/types";
import { WINDOWS as HALO_TIMELINE } from "@/features/halo/timeline";
import type { SceneMode } from "@/lib/store";
import { RAIL } from "../rail/shots";
import type { ScreenName } from "../anchors";

/** Most DOM screens mounted at once (drei Html in transform mode is not free). */
export const MAX_DOM_SCREENS = 2;

/**
 * Most screens live at once when screens are textures (elementTexture.ts):
 * there is no overlay to place every frame, and a screen the camera cannot
 * see stops repainting, so all four TVs of the HLS wall can run.
 */
export const MAX_TEXTURE_SCREENS = 4;

/**
 * Screens that get a first picture while the visitor is still at the top
 * (texture path only), so the pit wall and TV wall show their apps instead
 * of an idle signal that flips to content as the camera arrives. Pit wall
 * first: it is behind the hero.
 */
export const PRIME_ORDER: readonly ScreenName[] = [
  "SCREEN_MESSAGE",
  "SCREEN_MAP",
  "SCREEN_STRATEGY",
  "SCREEN_TV_1",
  "SCREEN_TV_2",
  "SCREEN_TV_3",
  "SCREEN_TV_4",
  "SCREEN_PHONE",
  "SCREEN_LAPTOP",
];

/**
 * Screens that matter in each chapter, most important first. Screens not
 * listed here show the idle signal. The TV wall only gets DOM on two of its
 * four panels; the others keep a live-looking idle feed.
 */
export const CHAPTER_SCREENS: Readonly<Partial<Record<ChapterId, readonly ScreenName[]>>> = {
  boot: ["SCREEN_TIMING"],
  hero: ["SCREEN_TIMING"],
  halo: ["SCREEN_HALO", "SCREEN_LAPTOP"],
  detectai: ["SCREEN_PHONE"],
  scamshield: ["SCREEN_MESSAGE"],
  "aadhaar-nexus": ["SCREEN_MAP"],
  "hls-monitor": ["SCREEN_TV_1", "SCREEN_TV_2", "SCREEN_TV_3", "SCREEN_TV_4"],
  "f1-race-predictor": ["SCREEN_STRATEGY"],
  radio: ["SCREEN_TIMING"],
};

/** Project pages show their own screen when the scene runs behind them. */
const PROJECT_SCREENS: Readonly<Partial<Record<string, ChapterId>>> = {
  halo: "halo",
  detectai: "detectai",
  scamshield: "scamshield",
  "aadhaar-nexus": "aadhaar-nexus",
  "hls-monitor": "hls-monitor",
  "f1-race-predictor": "f1-race-predictor",
};

/**
 * Which screens get live DOM content. The current chapter's screens come
 * first; near either end of a chapter the neighbour's main screen is added so
 * it is ready (and not popping off) while the camera travels.
 */
export function domScreens(mode: SceneMode, chapter: ChapterId, progress: number, max = MAX_DOM_SCREENS): ScreenName[] {
  if (mode === "off" || mode === "lab") return [];
  if (mode.startsWith("project:")) {
    const ch = PROJECT_SCREENS[mode.slice("project:".length)];
    return ch ? [...(CHAPTER_SCREENS[ch] ?? [])].slice(0, max) : [];
  }
  const out: ScreenName[] = [...(CHAPTER_SCREENS[chapter] ?? [])].slice(0, max);
  const i = RAIL.indexOf(chapter);
  const neighbour = progress > 0.75 ? RAIL[i + 1] : progress < 0.25 ? RAIL[i - 1] : undefined;
  if (neighbour && out.length < max) {
    const first = CHAPTER_SCREENS[neighbour]?.[0];
    if (first && !out.includes(first)) out.push(first);
  }
  return out;
}

/**
 * HALO's chapter progress at which the pit wall screen starts to wake: just
 * before the packet's hop ends. The rig damps its progress, so the packet is
 * still in its last stretch; the screen fades in slowly over it
 * (ScreenMount), so the packet reads as arriving into the lit screen.
 */
export const HALO_SCREEN_WAKE = HALO_TIMELINE.handoff[1] - 0.01;

/**
 * Whether a mounted screen may show its content yet. The HALO command
 * center is the end of the packet's journey: until the packet gets there
 * the screen keeps its idle signal (it used to be lit already, and the
 * packet's last centimetres vanished under it). Everything else shows as
 * soon as it is mounted.
 */
export function screenAwake(name: ScreenName, mode: SceneMode, chapter: ChapterId, progress: number): boolean {
  if (name !== "SCREEN_HALO" || mode !== "home") return true;
  const here = RAIL.indexOf(chapter);
  const halo = RAIL.indexOf("halo");
  if (here !== halo) return here > halo;
  return progress >= HALO_SCREEN_WAKE;
}

export function sameScreens(a: readonly ScreenName[], b: readonly ScreenName[]): boolean {
  return a.length === b.length && a.every((s, i) => s === b[i]);
}
