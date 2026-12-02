"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useSite } from "@/lib/store";
import { Chip } from "./Chip";
import { chipCommand, useChipBrain } from "./useChipBrain";

const WIDE = "(min-width: 768px) and (pointer: fine)";
const HINT_KEY = "kv-chip-radio-hint";

function subscribeWide(onChange: () => void) {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Desktop gets the 88 px Chip; phones and touch screens get 64 px. */
function useWideDock(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/**
 * Chip, docked bottom right on every page. It is the button that opens the
 * team radio. It shakes off, falls over and gets up by itself; see engine.ts.
 */
export function ChipDock() {
  const wide = useWideDock();
  const pathname = usePathname();
  const radioOpen = useSite((s) => s.radioOpen);
  const brain = useChipBrain({ fall: true, fallSide: "left" });
  const [hint, setHint] = useState(false);

  const helmet = pathname?.startsWith("/work/f1-race-predictor") ?? false;
  const size = wide ? 88 : 64;

  // Power-on test once the page has settled (after the boot screen on home).
  useEffect(() => {
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      chipCommand("selfTest");
    };
    if (window.location.pathname !== "/" || useSite.getState().bootDone) {
      const id = window.setTimeout(run, 400);
      return () => window.clearTimeout(id);
    }
    const unsubscribe = useSite.subscribe((s) => {
      if (s.bootDone) window.setTimeout(run, 300);
    });
    const id = window.setTimeout(run, 2800);
    return () => {
      done = true;
      unsubscribe();
      window.clearTimeout(id);
    };
  }, []);

  // Show the label once per visit, so touch screens (no hover) learn what Chip is for.
  useEffect(() => {
    let seen = true;
    try {
      seen = window.sessionStorage.getItem(HINT_KEY) === "1";
    } catch {
      // Storage blocked: skip the hint, or it would show on every page.
    }
    if (seen) return;
    const show = window.setTimeout(() => {
      setHint(true);
      try {
        window.sessionStorage.setItem(HINT_KEY, "1");
      } catch {
        // Ignore: worst case the hint shows again next page.
      }
    }, 3400);
    const hide = window.setTimeout(() => setHint(false), 3400 + 4200);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
  }, []);

  const position: CSSProperties = wide
    ? { right: "max(1.5rem, env(safe-area-inset-right))", bottom: "max(1.25rem, env(safe-area-inset-bottom))" }
    : { right: "max(0.75rem, env(safe-area-inset-right))", bottom: "max(0.75rem, env(safe-area-inset-bottom))" };

  return (
    <div className="pointer-events-none fixed z-(--z-chip)" style={position}>
      <button
        type="button"
        aria-label="Open the team radio. Chip answers questions about my work."
        aria-haspopup="dialog"
        aria-expanded={radioOpen}
        className="group pointer-events-auto relative flex touch-manipulation items-end justify-center rounded-sm transition-transform duration-150 ease-out active:scale-[0.97]"
        style={{ width: size, height: size }}
        onClick={() => {
          brain.helpUp();
          useSite.getState().setRadioOpen(true);
        }}
        onPointerEnter={() => brain.setAttention(true)}
        onPointerLeave={() => brain.setAttention(false)}
        onFocus={() => brain.setAttention(true)}
        onBlur={() => brain.setAttention(false)}
      >
        <Chip brain={brain} size={size} helmet={helmet} />
        <span
          aria-hidden="true"
          data-show={hint && !radioOpen ? "true" : undefined}
          className="label pointer-events-none absolute top-[44%] right-full mr-2 -translate-y-1/2 rounded-xs border border-rule bg-panel px-2 py-1.5 whitespace-nowrap text-mist opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 data-show:opacity-100"
        >
          Radio · ask Chip
        </span>
      </button>
    </div>
  );
}
