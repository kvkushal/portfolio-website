"use client";

import { useEffect } from "react";
import { startSoundRuntime } from "./runtime";

/**
 * Mounts the site's sound (once, in the root providers). Renders nothing and
 * creates nothing until the visitor turns sound on; see runtime.ts.
 */
export function SoundDirector() {
  useEffect(() => startSoundRuntime(), []);
  return null;
}
