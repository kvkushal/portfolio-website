"use client";

import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { gsap } from "@/lib/motion/gsap";

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeReduced(fn: () => void) {
  const mq = window.matchMedia(REDUCED);
  mq.addEventListener("change", fn);
  return () => mq.removeEventListener("change", fn);
}

/** prefers-reduced-motion, live. False during server rendering. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

export interface LoopOptions {
  /** Run only while true (screens pass their `active` prop). */
  active?: boolean;
  /** Time (s) of the frame drawn once under reduced motion. */
  stillAt: number;
  /**
   * "running" (default): seconds of running time, paused time excluded.
   * "wall": seconds on the page clock, so separately mounted screens stay in
   * step and a screen that wakes up shows where the story is now.
   */
  clock?: "running" | "wall";
}

/**
 * Drives an animation from the shared GSAP ticker. `frame(t)` receives seconds
 * of running time; paused time does not count, so a visual resumes where it
 * stopped. It runs only while the element is on screen, the tab is visible
 * and `active` is true. Under reduced motion it draws one still frame.
 * `frame` writes to the DOM directly; nothing re-renders per frame.
 */
export function useLoop(target: RefObject<Element | null>, frame: (t: number) => void, options: LoopOptions): void {
  const frameRef = useRef(frame);
  useEffect(() => {
    frameRef.current = frame;
  });
  const reduced = useReducedMotion();
  const active = options.active ?? true;
  const stillAt = options.stillAt;
  const wall = options.clock === "wall";
  const elapsed = useRef(0);

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    if (reduced) {
      frameRef.current(stillAt);
      return;
    }

    const now = () => (wall ? performance.now() / 1000 : elapsed.current);
    frameRef.current(now());
    let onScreen = false;
    let running = false;
    const tick = (_time: number, deltaMs: number) => {
      elapsed.current += Math.min(deltaMs, 100) / 1000;
      frameRef.current(now());
    };
    const update = () => {
      const should = active && onScreen && !document.hidden;
      if (should && !running) {
        running = true;
        gsap.ticker.add(tick);
      } else if (!should && running) {
        running = false;
        gsap.ticker.remove(tick);
      }
    };
    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        update();
      },
      { rootMargin: "60px 0px" },
    );
    io.observe(el);
    document.addEventListener("visibilitychange", update);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", update);
      if (running) gsap.ticker.remove(tick);
    };
  }, [target, reduced, active, stillAt, wall]);
}
