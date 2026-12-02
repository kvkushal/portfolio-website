"use client";

import type { ComponentType } from "react";
import type { ProjectSlug } from "@/content/types";
import type { ScreenName } from "@/features/scene";
import { MapScreen } from "./screens/MapScreen";
import { MessageScreen } from "./screens/MessageScreen";
import { PhoneScreen } from "./screens/PhoneScreen";
import { StrategyScreen } from "./screens/StrategyScreen";
import type { ProjectScreenName } from "./screens/sizes";
import { TvScreen, type TvIndex } from "./screens/TvScreen";

export { ProjectMiniViz } from "./mini/ProjectMiniViz";
export type { TvIndex } from "./screens/TvScreen";

/**
 * Which garage screen shows which project (docs/HANDOFF.md 6.4). The HLS
 * Monitor fills the four TVs. HALO (SCREEN_HALO, SCREEN_LAPTOP), the timing
 * screen and G2P's radio console belong to other workstreams.
 */
export const PROJECT_SCREENS: Readonly<Record<ProjectScreenName, ProjectSlug>> = {
  SCREEN_MAP: "aadhaar-nexus",
  SCREEN_MESSAGE: "scamshield",
  SCREEN_TV_1: "hls-monitor",
  SCREEN_TV_2: "hls-monitor",
  SCREEN_TV_3: "hls-monitor",
  SCREEN_TV_4: "hls-monitor",
  SCREEN_STRATEGY: "f1-race-predictor",
  SCREEN_PHONE: "detectai",
};

export type { ProjectScreenName };

/** The screen names a project fills, in order (four TVs for the HLS Monitor). */
export function screensFor(slug: ProjectSlug): ProjectScreenName[] {
  return (Object.keys(PROJECT_SCREENS) as ProjectScreenName[]).filter((name) => PROJECT_SCREENS[name] === slug);
}

function Tv1({ active }: { active: boolean }) {
  return <TvScreen index={1} active={active} />;
}
function Tv2({ active }: { active: boolean }) {
  return <TvScreen index={2} active={active} />;
}
function Tv3({ active }: { active: boolean }) {
  return <TvScreen index={3} active={active} />;
}
function Tv4({ active }: { active: boolean }) {
  return <TvScreen index={4} active={active} />;
}

/**
 * One component per garage screen, with the scene registry's props
 * ({ active }), for wiring into features/scene/screens/registry. None of them
 * take pointer input.
 */
export const PROJECT_SCREEN_COMPONENTS: Record<ProjectScreenName, ComponentType<{ active: boolean }>> = {
  SCREEN_MAP: MapScreen,
  SCREEN_MESSAGE: MessageScreen,
  SCREEN_TV_1: Tv1,
  SCREEN_TV_2: Tv2,
  SCREEN_TV_3: Tv3,
  SCREEN_TV_4: Tv4,
  SCREEN_STRATEGY: StrategyScreen,
  SCREEN_PHONE: PhoneScreen,
};

/**
 * Content for a garage monitor by its mesh name, at that screen's
 * SCREEN_SPECS design size. Renders nothing for screens this workstream does
 * not own. `active` false pauses the animation.
 */
export function ScreenContent({ name, active }: { name: ScreenName; active: boolean }) {
  switch (name) {
    case "SCREEN_MAP":
      return <MapScreen active={active} />;
    case "SCREEN_MESSAGE":
      return <MessageScreen active={active} />;
    case "SCREEN_STRATEGY":
      return <StrategyScreen active={active} />;
    case "SCREEN_PHONE":
      return <PhoneScreen active={active} />;
    case "SCREEN_TV_1":
    case "SCREEN_TV_2":
    case "SCREEN_TV_3":
    case "SCREEN_TV_4":
      return <TvScreen index={Number(name.slice(-1)) as TvIndex} active={active} />;
    default:
      return null;
  }
}

/**
 * Content for a project's monitor in the garage, at its SCREEN_SPECS size.
 * For the HLS Monitor pass `tv` (1 to 4) to pick one of the four TVs; it
 * defaults to TV 1. Projects without a garage monitor render nothing.
 */
export function ProjectScreen({ slug, active, tv = 1 }: { slug: ProjectSlug; active: boolean; tv?: TvIndex }) {
  if (slug === "hls-monitor") return <TvScreen index={tv} active={active} />;
  const name = screensFor(slug)[0];
  return name ? <ScreenContent name={name} active={active} /> : null;
}
