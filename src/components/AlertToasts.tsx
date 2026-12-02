"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useSite, type AlertLevel, type SiteAlert } from "@/lib/store";
import { cn } from "@/lib/utils";
import "./components.css";
import { CloseIcon } from "./icons";

/** How long a toast stays before it clears itself, unless hovered or focused. */
export const TOAST_TTL_MS = 6000;

const TONE: Record<AlertLevel, { bar: string; chip: string; text: string }> = {
  P0: { bar: "bg-p0", chip: "border-p0/60 text-p0", text: "text-p0" },
  P1: { bar: "bg-p1", chip: "border-p1/60 text-p1", text: "text-p1" },
  P2: { bar: "bg-p2", chip: "border-p2/60 text-p2", text: "text-p2" },
};

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/**
 * Site alerts (useSite alerts) drawn like rows in HALO's alert log: a
 * priority chip, the alert in its status colour, the detail and the time.
 * Each new alert is read out once by a hidden announcer (assertive for P0,
 * polite otherwise), so the visible rows can stay plain list items. Each row
 * clears after six seconds; hovering or focusing it holds the timer.
 */
export function AlertToasts() {
  const alerts = useSite((s) => s.alerts);
  const polite = useRef<HTMLParagraphElement>(null);
  const assertive = useRef<HTMLParagraphElement>(null);
  const announced = useRef(new Set<string>());

  useEffect(() => {
    const live = new Set(alerts.map((a) => a.id));
    for (const id of announced.current) if (!live.has(id)) announced.current.delete(id);
    for (const a of alerts) {
      if (announced.current.has(a.id)) continue;
      announced.current.add(a.id);
      const el = a.level === "P0" ? assertive.current : polite.current;
      if (el) el.textContent = `${a.level} alert: ${a.title}.${a.detail ? ` ${a.detail}` : ""}`;
    }
  }, [alerts]);

  return (
    <section
      aria-label="Alerts"
      className="pointer-events-none fixed top-16 right-3 left-3 flex flex-col items-end gap-2 sm:left-auto lg:top-4 lg:right-4"
      style={{ zIndex: "var(--z-toast)" }}
    >
      <p ref={assertive} aria-live="assertive" className="visually-hidden" />
      <p ref={polite} aria-live="polite" className="visually-hidden" />
      <ol className="flex w-full flex-col gap-2 sm:w-[23rem]">
        {[...alerts].reverse().map((a) => (
          <Toast key={a.id} alert={a} />
        ))}
      </ol>
    </section>
  );
}

function Toast({ alert }: { alert: SiteAlert }) {
  const tone = TONE[alert.level];
  const [held, setHeld] = useState(false);
  const left = useRef(TOAST_TTL_MS);

  useEffect(() => {
    if (held) return;
    const started = performance.now();
    const t = window.setTimeout(() => useSite.getState().dismissAlert(alert.id), left.current);
    return () => {
      window.clearTimeout(t);
      left.current = Math.max(0, left.current - (performance.now() - started));
    };
  }, [held, alert.id]);

  const hold = () => setHeld(true);
  const release = () => setHeld(false);

  return (
    <li
      onMouseEnter={hold}
      onMouseLeave={release}
      onFocus={hold}
      onBlur={release}
      className={cn(
        "pointer-events-auto relative overflow-hidden rounded-xs border border-rule-strong bg-panel pl-4",
        "shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8)]",
        "kv-toast-in",
      )}
    >
      <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-[3px]", tone.bar)} />
      <div className="flex items-start gap-3 py-3 pr-2">
        <span className={cn("label mt-px shrink-0 rounded-xs border px-1.5 py-0.5 tabular", tone.chip)}>{alert.level}</span>
        <div className="min-w-0 flex-1">
          <p className={cn("font-mono text-[0.8125rem] leading-snug font-medium tracking-wide uppercase", tone.text)}>
            {alert.title}
          </p>
          {alert.detail ? <p className="mt-1 text-[0.8125rem] leading-snug text-mist">{alert.detail}</p> : null}
        </div>
        <time dateTime={new Date(alert.at).toISOString()} className="label mt-1 shrink-0 text-ash tabular">
          {clock.format(alert.at)}
        </time>
        <button
          type="button"
          onClick={() => useSite.getState().dismissAlert(alert.id)}
          className="-mt-1 grid size-7 shrink-0 place-items-center rounded-xs text-ash transition-colors hover:bg-panel-2 hover:text-paper"
        >
          <CloseIcon />
          <span className="visually-hidden">Dismiss alert</span>
        </button>
      </div>
      <span
        aria-hidden="true"
        data-paused={held}
        className={cn("absolute right-0 bottom-0 left-0 h-px opacity-60", tone.bar, "kv-countdown")}
        style={{ "--ttl": `${TOAST_TTL_MS}ms` } as CSSProperties}
      />
    </li>
  );
}
