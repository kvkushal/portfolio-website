"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

export interface InViewOptions {
  /** Stop observing after the first entry. Default true. */
  once?: boolean;
  /** IntersectionObserver rootMargin. Default "0px". */
  rootMargin?: string;
  /** IntersectionObserver threshold. Default 0. */
  threshold?: number;
}

/**
 * Whether an element is in the viewport. With `once` (the default) the value
 * turns true on the first entry and stays true, which is what entrance
 * animations want; pass once: false to pause work while off screen.
 */
export function useInView<T extends Element>(options: InViewOptions = {}): [RefObject<T | null>, boolean] {
  const { once = true, rootMargin = "0px", threshold = 0 } = options;
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting);
        if (hit) {
          setInView(true);
          if (once) io.disconnect();
        } else if (!once) {
          setInView(false);
        }
      },
      { rootMargin, threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [once, rootMargin, threshold]);

  return [ref, inView];
}

/** True when any part of the element is inside the viewport right now. */
export function isOnScreen(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}
