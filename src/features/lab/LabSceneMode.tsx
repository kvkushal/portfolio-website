"use client";

import { useEffect } from "react";
import { useSite } from "@/lib/store";

/**
 * The lab page is opaque and runs its own canvases, so it pauses the 3D scene
 * while it is shown and hands the previous mode back when it is hidden.
 */
export function LabSceneMode() {
  useEffect(() => {
    const store = useSite.getState();
    const previous = store.sceneMode;
    store.setSceneMode("off");
    return () => {
      // Another page may already have set its own mode; only undo our change.
      if (useSite.getState().sceneMode === "off" && previous !== "off") useSite.getState().setSceneMode(previous);
    };
  }, []);
  return null;
}
