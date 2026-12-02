"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect } from "react";
import { useSite } from "@/lib/store";
import { screenMaterials } from "../Garage";
import { sceneUniforms } from "../materials";
import { CONTENT_LEVEL, CONTENT_LEVEL_DEFAULT, REVEAL_SECONDS, disposeSurfaces, forEachSurface } from "./surfaces";

/**
 * Runs every content surface (surfaces.ts): brightness follows the monitors'
 * wake level from the boot, the first picture locks in, and the idle signal
 * underneath fades out for good once a screen has had a picture. Mounted
 * once for the canvas; it disposes the surfaces when the scene goes away.
 */
export function ScreenSurfaces() {
  useEffect(() => () => disposeSurfaces(), []);

  useFrame((_, delta) => {
    const wake = sceneUniforms.kvWake.value;
    const reduced = useSite.getState().reducedMotion;
    forEachSurface((s) => {
      if (!s.hasPicture) {
        s.mesh.visible = false;
        return;
      }
      if (s.arrival < 1) s.arrival = reduced ? 1 : Math.min(1, s.arrival + Math.min(delta, 0.05) / REVEAL_SECONDS);
      s.reveal.value = s.arrival;
      s.mesh.visible = true;
      s.mesh.material.emissiveIntensity = (CONTENT_LEVEL[s.name] ?? CONTENT_LEVEL_DEFAULT) * wake;
      const idle = screenMaterials.get(s.name);
      if (idle) idle.userData.kvContentTarget = 1;
    });
  });

  return null;
}
