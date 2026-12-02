"use client";

import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { InlineScript } from "@/components/InlineScript";
import { useSite } from "@/lib/store";
import { BOOT_FADE_AT, BOOT_LOG } from "./boot-log";
import "./home.css";

/**
 * The power-on overlay: about a second of the chest strap's serial log, then
 * the garage lights come on (the scene reads useSite bootDone).
 *
 * - The timeline is CSS, so it plays from the first paint even if JavaScript
 *   is slow, and the overlay hides itself without JavaScript.
 * - An inline script right after the overlay decides, before the first paint,
 *   whether this document plays it: once per session (sessionStorage), never
 *   under reduced motion, never on a soft navigation to the home page.
 * - Any key, click, tap or wheel skips to the fade.
 */

export type BootDecision = "run" | "skip" | "done";

declare global {
  interface Window {
    /** Written by BOOT_SCRIPT while the HTML is parsed, then by BootSequence. */
    __kvBoot?: BootDecision;
  }
}

const STORAGE_KEY = "kv-booted";
const OVERLAY_ID = "kv-boot";
/** The home <main> (HomeRail). The script runs after it opens, so it can be found by id. */
const HOME_ID = "home";

const BOOT_SCRIPT = `(function(){var d=document.getElementById("${OVERLAY_ID}"),s="run";try{if(sessionStorage.getItem("${STORAGE_KEY}")==="1"||matchMedia("(prefers-reduced-motion: reduce)").matches)s="skip"}catch(e){s="skip"}window.__kvBoot=s;if(!d)return;if(s==="run"){var m=document.getElementById("${HOME_ID}");if(m)m.setAttribute("data-boot","run")}else{d.style.display="none"}})();`;

const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function readDecision(): BootDecision {
  // No decision means the inline script never ran in this document: the visitor
  // reached the home page by a client-side navigation, so there is no boot.
  return window.__kvBoot ?? "skip";
}

function writeDecision(next: BootDecision) {
  window.__kvBoot = next;
  for (const fn of listeners) fn();
}

/** The boot state of this document. Server render: "run" (the overlay is in the HTML). */
export function useBootDecision(): BootDecision {
  return useSyncExternalStore(subscribe, readDecision, () => "run");
}

/** True while a boot is playing in this document. Safe to call in effects only. */
export function isBootRunning(): boolean {
  return typeof window !== "undefined" && window.__kvBoot === "run";
}

export function BootSequence() {
  const decision = useBootDecision();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (decision !== "run") {
      document.getElementById(HOME_ID)?.removeAttribute("data-boot");
      if (!useSite.getState().bootDone) useSite.getState().setBootDone(true);
      return;
    }
    const el = ref.current;
    if (!el) return;

    let over = false;
    const finish = () => {
      if (over) return;
      over = true;
      try {
        sessionStorage.setItem(STORAGE_KEY, "1");
      } catch {
        // Private mode without storage: the boot simply plays again next time.
      }
      document.getElementById(HOME_ID)?.removeAttribute("data-boot");
      useSite.getState().setBootDone(true);
      writeDecision("done");
    };

    const own = el.getAnimations();
    if (own.length === 0) finish();
    else void Promise.all(own.map((a) => a.finished)).then(finish, finish);

    // Skipping jumps the log to its last line and starts the fade at once.
    let skipped = false;
    const skip = () => {
      if (skipped || over) return;
      skipped = true;
      for (const a of el.getAnimations({ subtree: true })) {
        if (own.includes(a)) {
          const t = typeof a.currentTime === "number" ? a.currentTime : 0;
          if (t < BOOT_FADE_AT) a.currentTime = BOOT_FADE_AT;
        } else {
          a.finish();
        }
      }
    };

    const passive = { passive: true } as const;
    window.addEventListener("keydown", skip);
    window.addEventListener("pointerdown", skip, passive);
    window.addEventListener("wheel", skip, passive);
    window.addEventListener("touchstart", skip, passive);
    return () => {
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("wheel", skip);
      window.removeEventListener("touchstart", skip);
    };
  }, [decision]);

  if (decision !== "run") return null;

  const last = BOOT_LOG.length - 1;
  return (
    <>
      <div id={OVERLAY_ID} ref={ref} className="kv-boot" aria-hidden="true" suppressHydrationWarning>
        <p className="label text-ash">Serial monitor · 115200 baud · HALO-01 chest strap</p>
        <div className="max-w-[92ch]">
          {BOOT_LOG.map((line, i) => (
            <p
              key={line.at}
              className="kv-boot-line"
              data-tone={line.tone}
              style={{ "--at": `${line.at}ms` } as CSSProperties}
            >
              {line.tone === "ok" ? (
                <>
                  radio: <span className="kv-boot-ok">OK</span>
                  {line.text.slice("radio: OK".length)}
                </>
              ) : (
                line.text
              )}
              {i === last ? <span className="kv-boot-cursor" /> : null}
            </p>
          ))}
        </div>
        <p className="label text-ash">Press any key or tap to skip</p>
      </div>
      <InlineScript html={BOOT_SCRIPT} />
    </>
  );
}
