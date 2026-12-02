"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { gsap } from "./gsap";
import { isCountable, meterFrame, parseMeter } from "./meter-format";
import { isOnScreen, useInView } from "./useInView";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";

export interface MeterProps {
  /** The display value from content, e.g. "369.7" or "54,753". Keep the unit outside. */
  value: string;
  /** Start of the first number instead of 0, e.g. the old value a metric improved on. */
  from?: number;
  /** Seconds. Default 0.9. */
  duration?: number;
  delay?: number;
  className?: string;
  /** Same contract as SignalText: undefined plays on first view, a boolean hands control to the caller. */
  play?: boolean;
}

type Phase = "idle" | "waiting" | "done";

/**
 * A tabular readout that counts to its value, the way a telemetry reading
 * settles. The final value is in the server HTML and stays in the DOM for
 * assistive tech; the moving digits are an aria-hidden layer. Values such as
 * "<3" are shown as they are, and reduced motion shows the final value at once.
 */
export function Meter({ value, from, duration = 0.9, delay = 0, className, play }: MeterProps) {
  const reduced = usePrefersReducedMotion();
  const tokens = useMemo(() => parseMeter(value), [value]);
  const countable = isCountable(value);
  const [rootRef, inView] = useInView<HTMLSpanElement>({ rootMargin: "0px 0px -12% 0px" });
  const realRef = useRef<HTMLSpanElement>(null);
  const liveRef = useRef<HTMLSpanElement>(null);
  const phase = useRef<Phase>("idle");
  const go = play ?? inView;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const real = realRef.current;
    const live = liveRef.current;
    if (!root || !real || !live || phase.current !== "idle") return;
    if (!countable || reduced || play === true || (play === undefined && isOnScreen(root))) {
      phase.current = "done";
      return;
    }
    phase.current = "waiting";
    real.style.opacity = "0";
    live.textContent = meterFrame(value, tokens, 0, from);
  }, [countable, reduced, play, rootRef, value, tokens, from]);

  useEffect(() => {
    const real = realRef.current;
    const live = liveRef.current;
    if (!go || !real || !live || phase.current !== "waiting") return;
    phase.current = "done";
    const settle = () => {
      real.style.opacity = "";
      live.textContent = "";
    };
    const state = { t: 0 };
    const tween = gsap.to(state, {
      t: 1,
      duration,
      delay,
      ease: "expoOut",
      onUpdate: () => {
        live.textContent = meterFrame(value, tokens, state.t, from);
      },
      onComplete: settle,
    });
    return () => {
      tween.kill();
      settle();
    };
  }, [go, value, tokens, from, duration, delay]);

  return (
    <span ref={rootRef} className={cn("relative inline-block whitespace-nowrap tabular", className)}>
      <span ref={realRef}>{value}</span>
      <span ref={liveRef} aria-hidden="true" className="pointer-events-none absolute left-0 top-0" />
    </span>
  );
}
