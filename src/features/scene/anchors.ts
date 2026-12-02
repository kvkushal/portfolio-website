"use client";

import { useSyncExternalStore } from "react";
import type { Object3D } from "three";

/**
 * Scene contract (docs/HANDOFF.md 6.4). Other workstreams import these names
 * and hooks; the scene workstream fills the registry when garage.glb loads.
 * Keep the exported names and signatures stable.
 */
export const ANCHORS = ["ANCHOR_HALO", "ANCHOR_PHONE", "ANCHOR_RADIO", "ANCHOR_PLANT"] as const;
export type AnchorName = (typeof ANCHORS)[number];

export const SCREEN_SPECS = {
  SCREEN_TIMING: { width: 2100, height: 900 },
  SCREEN_HALO: { width: 1600, height: 900 },
  SCREEN_MAP: { width: 1600, height: 900 },
  SCREEN_STRATEGY: { width: 1600, height: 900 },
  SCREEN_MESSAGE: { width: 1600, height: 900 },
  SCREEN_LAPTOP: { width: 1440, height: 900 },
  SCREEN_TV_1: { width: 1280, height: 720 },
  SCREEN_TV_2: { width: 1280, height: 720 },
  SCREEN_TV_3: { width: 1280, height: 720 },
  SCREEN_TV_4: { width: 1280, height: 720 },
  SCREEN_PHONE: { width: 390, height: 844 },
} as const;
export type ScreenName = keyof typeof SCREEN_SPECS;

export type SceneNodeName = AnchorName | ScreenName;

const registry = new Map<SceneNodeName, Object3D>();
const listeners = new Set<() => void>();

export function registerSceneNode(name: SceneNodeName, node: Object3D | null): void {
  if (node) registry.set(name, node);
  else registry.delete(name);
  for (const fn of listeners) fn();
}

export function getSceneNode(name: SceneNodeName): Object3D | null {
  return registry.get(name) ?? null;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The anchor or screen object once the garage has loaded, else null. */
export function useAnchor(name: SceneNodeName): Object3D | null {
  return useSyncExternalStore(
    subscribe,
    () => registry.get(name) ?? null,
    () => null,
  );
}
