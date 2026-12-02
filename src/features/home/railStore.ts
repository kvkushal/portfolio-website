"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the home rail is mounted and visible. The home page keeps living
 * under React Activity after the visitor leaves it, so the pathname alone does
 * not say whether its chapters are on screen; HomeRail sets this in an effect
 * that cleans up when the page is hidden. The timing tower reads it to choose
 * between the chapter list and the site links.
 */
let active = false;
const listeners = new Set<() => void>();

export function setHomeRailActive(next: boolean): void {
  if (active === next) return;
  active = next;
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useHomeRailActive(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => active,
    () => false,
  );
}
