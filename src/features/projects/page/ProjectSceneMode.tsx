"use client";

import { useEffect } from "react";
import { useSite } from "@/lib/store";

/**
 * Project pages are opaque and draw their own visuals, so the 3D scene pauses
 * while one is shown. The previous mode comes back when the page is hidden or
 * left, unless another page has set its own mode in the meantime.
 */
export function ProjectSceneMode() {
  useEffect(() => {
    const store = useSite.getState();
    const previous = store.sceneMode;
    store.setSceneMode("off");
    return () => {
      if (useSite.getState().sceneMode === "off" && previous !== "off") useSite.getState().setSceneMode(previous);
    };
  }, []);
  return null;
}
