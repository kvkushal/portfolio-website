"use client";

import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSite } from "@/lib/store";
import type { ScreenName } from "../anchors";
import { cameraState } from "../CameraRig";
import { ScreenMount } from "../ScreenMount";
import { supportsElementTextures } from "./elementTexture";
import { SCREEN_REGISTRY } from "./registry";
import { MAX_DOM_SCREENS, MAX_TEXTURE_SCREENS, PRIME_ORDER, domScreens } from "./schedule";
import { ScreenSurfaces } from "./ScreenSurfaces";
import { hasPicture } from "./surfaces";

/** Between primed screens, in ms (one mount, layout and paint at a time). */
const PRIME_GAP_MS = 450;
/** Give up on a screen that has not painted after this long, in ms. */
const PRIME_TIMEOUT_MS = 4000;

/**
 * Mounts content for the screens near the current chapter. The selector
 * runs on every store update but only re-renders when the set of mounted
 * screens changes.
 *
 * Where screens are textures, monitors that have not been seen yet are also
 * primed once, one at a time while the camera is still: each mounts until
 * its first picture is on the monitor, then unmounts and keeps that picture.
 */
export function ScreenLayer() {
  const gl = useThree((s) => s.gl);
  const textured = useMemo(() => supportsElementTextures(gl.getContext()), [gl]);
  const max = textured ? MAX_TEXTURE_SCREENS : MAX_DOM_SCREENS;
  const mounted = useSite(useShallow((s) => domScreens(s.sceneMode, s.chapter, s.chapterProgress, max)));
  const [priming, setPriming] = useState<ScreenName | null>(null);
  const current = useRef<ScreenName | null>(null);
  const prime = useCallback((name: ScreenName | null) => {
    current.current = name;
    setPriming(name);
  }, []);
  const primed = useCallback((name: ScreenName) => {
    if (current.current === name) prime(null);
  }, [prime]);

  useEffect(() => {
    if (!textured) return;
    let timer = 0;
    let started = 0;
    const tick = () => {
      timer = window.setTimeout(tick, PRIME_GAP_MS);
      if (current.current) {
        // A screen that never paints (a failed image, say) must not stall the queue.
        if (performance.now() - started > PRIME_TIMEOUT_MS) prime(null);
        return;
      }
      const s = useSite.getState();
      if (!s.bootDone || s.sceneMode !== "home" || cameraState.moving || document.hidden) return;
      const live = domScreens(s.sceneMode, s.chapter, s.chapterProgress, max);
      const next = PRIME_ORDER.find((n) => !hasPicture(n) && !live.includes(n));
      if (!next) return;
      started = performance.now();
      prime(next);
    };
    timer = window.setTimeout(tick, PRIME_GAP_MS);
    return () => window.clearTimeout(timer);
  }, [textured, max, prime]);

  const list = priming && !mounted.includes(priming) ? [...mounted, priming] : mounted;
  return (
    <>
      {textured ? <ScreenSurfaces /> : null}
      {list.map((name) => {
        const entry = SCREEN_REGISTRY[name];
        const Content = entry.component;
        return (
          <ScreenMount key={name} name={name} interactive={entry.interactive} onPicture={name === priming ? primed : undefined}>
            {(active: boolean) => <Content active={active} />}
          </ScreenMount>
        );
      })}
    </>
  );
}
