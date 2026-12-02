"use client";

import Lenis from "lenis";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { frameTime } from "./frameClock";
import { gsap, ScrollTrigger } from "./gsap";

// The Lenis instance lives outside React so render loops (camera rail, scene)
// can read it with getLenis() without re-rendering.
let current: Lenis | null = null;
const listeners = new Set<() => void>();

function setCurrent(next: Lenis | null) {
  current = next;
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The page's Lenis instance, or null before mount and under reduced motion. */
export function useLenis(): Lenis | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

export function getLenis(): Lenis | null {
  return current;
}

/**
 * Smooth scrolling driven by the GSAP ticker so Lenis, ScrollTrigger and the
 * camera rail all advance on the same frame. Lenis goes first in the ticker
 * (the scene's frame driver runs after it and reads the rail it wrote) and
 * steps by the frame's timestamp rather than GSAP's Date.now() reading.
 */
export function SmoothScroll({ children }: { children: ReactNode }) {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;

    const instance = new Lenis({
      autoRaf: false,
      lerp: 0.09,
      smoothWheel: true,
      anchors: true,
    });

    const onTick = () => instance.raf(frameTime());
    instance.on("scroll", ScrollTrigger.update);
    gsap.ticker.add(onTick, false, true);
    gsap.ticker.lagSmoothing(0);
    setCurrent(instance);

    return () => {
      gsap.ticker.remove(onTick);
      instance.destroy();
      setCurrent(null);
    };
  }, []);

  return <>{children}</>;
}
