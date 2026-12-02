"use client";

import { useSyncExternalStore } from "react";
import { OPT_OUT_KEY, optIn, optOut } from "@/lib/telemetry";

const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const read = () => {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
};

/** Opt this browser out of (or back into) behaviour analytics. */
export function AnalyticsToggle() {
  const optedOut = useSyncExternalStore(subscribe, read, () => false);
  return (
    <div className="flex flex-wrap items-center gap-4">
      <button
        type="button"
        onClick={() => {
          if (optedOut) optIn();
          else optOut();
          for (const fn of listeners) fn();
        }}
        className="label rounded-xs border border-rule-strong px-4 py-3 text-paper transition-colors hover:border-signal"
      >
        {optedOut ? "Turn analytics back on" : "Turn off analytics in this browser"}
      </button>
      <p className="label text-ash" aria-live="polite">
        {optedOut ? "Off in this browser." : "On. Do Not Track and Global Privacy Control also turn it off."}
      </p>
    </div>
  );
}
