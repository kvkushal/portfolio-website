import type { ChapterId } from "@/content/types";

/**
 * Section heights on the full (3D) tier, in viewport heights. Each project
 * section holds a 100vh sticky overlay, so a 220vh section keeps its overlay
 * pinned for 120vh of scroll while the scene plays that chapter, then hands
 * over to the next one. null means the section is as tall as its content
 * (experience and radio scroll normally over the scene).
 *
 * On the lite tier every section is content height.
 */
export const FULL_SECTION_VH: Readonly<Record<ChapterId, number | null>> = {
  boot: 0,
  hero: 150,
  about: null,
  experience: null,
  // The Projects intro holds while the camera swings from the pit wall to the bench.
  projects: 120,
  // HALO runs four stages (settle, explode, packet journey, then a hold on the
  // command center, see HALO_COMMAND_HOLD), so it gets the most room.
  halo: 320,
  g2p: 220,
  detectai: 220,
  scamshield: 220,
  "aadhaar-nexus": 220,
  "hls-monitor": 220,
  plantasticcare: 220,
  "f1-race-predictor": 220,
  radio: null,
};

/** Width reserved for the timing tower on large screens (matches TimingTower). */
export const TOWER_WIDTH = "13.5rem";

/** Public URL of the lite-tier render for each chapter that has one. */
export type SceneStills = Partial<Record<ChapterId, string>>;

/**
 * Lite-tier renders by chapter. The scene workstream renders four stills to
 * public/images/scene/ (blender/lib/render.py STILLS: hero, bench, pitwall,
 * wide); each is used for the chapter it actually shows. Add a line when a
 * chapter gets its own render. layout.test.ts checks every file exists.
 */
export const SCENE_STILLS: SceneStills = {
  hero: "/images/scene/hero.webp",
  about: "/images/scene/wide.webp",
  projects: "/images/scene/pitwall.webp",
  halo: "/images/scene/bench.webp",
};
