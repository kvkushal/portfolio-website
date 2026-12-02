"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { gsap } from "./gsap";
import { noiseFor, signalGlyphs } from "./signal-glyphs";
import { isOnScreen, useInView } from "./useInView";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

export interface SignalTextProps {
  text: string;
  className?: string;
  /** Seconds from noise to locked text. Default 0.6. */
  duration?: number;
  /** Seconds to wait after the trigger. */
  delay?: number;
  /**
   * Who decides when the text locks in. Leave undefined to lock in the first
   * time the text scrolls into view. Pass a boolean to control it: false holds
   * the text back, true plays it. If it is already true on mount the text is
   * shown as is.
   */
  play?: boolean;
  /**
   * Decide at mount, before the first client paint, whether to hold the text
   * back. Use it when the answer is only known outside React (for example an
   * inline script that ran during parsing); `play` then releases it.
   */
  holdIf?: () => boolean;
  /** Glyphs for the noise. Defaults to the text's own alphabet. */
  chars?: string;
  /** Let the noise wrap onto several lines (long strings). Default false. */
  wrap?: boolean;
}

type Phase = "idle" | "waiting" | "done";

/**
 * Text that arrives as signal noise and locks in, the site's "Signal"
 * language. The real text stays in the DOM the whole time (screen readers,
 * search, no-JS visitors get it from the server HTML); the noise is drawn in
 * an aria-hidden layer on top and removed when the text locks. Text that is
 * already on screen when the page hydrates is left alone, so nothing flashes.
 * Under reduced motion the text fades in instead.
 */
export function SignalText({
  text,
  className,
  duration = 0.6,
  delay = 0,
  play,
  holdIf,
  chars,
  wrap = false,
}: SignalTextProps) {
  const reduced = usePrefersReducedMotion();
  const [rootRef, inView] = useInView<HTMLSpanElement>({ rootMargin: "0px 0px -15% 0px" });
  const realRef = useRef<HTMLSpanElement>(null);
  const noiseRef = useRef<HTMLSpanElement>(null);
  const phase = useRef<Phase>("idle");
  const go = play ?? inView;

  // Before the first client paint: hold back text the visitor has not seen yet.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const real = realRef.current;
    if (!root || !real || phase.current !== "idle") return;
    const hold = holdIf ? holdIf() : play === undefined ? !isOnScreen(root) : !play;
    if (!hold) {
      phase.current = "done";
      return;
    }
    phase.current = "waiting";
    real.style.opacity = "0";
  }, [play, holdIf, rootRef]);

  useEffect(() => {
    const real = realRef.current;
    const noise = noiseRef.current;
    if (!go || !real || !noise || phase.current !== "waiting") return;
    phase.current = "done";
    const settle = () => {
      real.style.opacity = "";
      noise.textContent = "";
    };

    if (reduced) {
      const tween = gsap.fromTo(real, { opacity: 0 }, { opacity: 1, duration: 0.4, delay, ease: "power1.out" });
      return () => {
        tween.kill();
        settle();
      };
    }

    const glyphs = chars ?? signalGlyphs(text);
    noise.textContent = noiseFor(text, glyphs);
    const tween = gsap.to(noise, {
      duration,
      delay,
      ease: "none",
      scrambleText: { text, chars: glyphs, revealDelay: duration * 0.35, speed: 1.2, tweenLength: false },
      onComplete: settle,
    });
    return () => {
      tween.kill();
      settle();
    };
  }, [go, reduced, text, chars, duration, delay]);

  return (
    <span ref={rootRef} className={cn("relative inline-block", className)}>
      <span ref={realRef}>{text}</span>
      <span
        ref={noiseRef}
        aria-hidden="true"
        className={cn("pointer-events-none absolute inset-0", wrap ? "whitespace-pre-wrap" : "whitespace-pre")}
      />
    </span>
  );
}
