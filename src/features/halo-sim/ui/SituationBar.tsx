"use client";

import { memo } from "react";
import type { ActiveAlert, ResponderId, ResponderView } from "../engine";
import { compareActiveAlerts } from "./alertsView";
import { SEVERITY_NAME, clockHMS, fmtAgo, hueVar, tzAbbrev, type SimClock } from "./format";
import { Icon, TYPE_ICON } from "./icons";

/**
 * Header (components/SituationBar.js): responder counts by status, the
 * active-alert ticker with the MAYDAY chip, alert totals, the clock and the
 * SIMULATED tag where the real dashboard shows its LIVE connection.
 */

export interface Counts {
  total: number;
  critical: number;
  warning: number;
  nominal: number;
  lost: number;
}

/** lib/status.js countResponders: a last-known MAYDAY still counts as critical while the link is lost. */
export function countResponders(responders: readonly ResponderView[]): Counts {
  const c: Counts = { total: 0, critical: 0, warning: 0, nominal: 0, lost: 0 };
  for (const r of responders) {
    if (!r.live) continue;
    const p = r.live.priority;
    c.total += 1;
    if (r.lost) c.lost += 1;
    if (p === 0) c.critical += 1;
    else if (!r.lost && p === 1) c.warning += 1;
    else if (!r.lost) c.nominal += 1;
  }
  return c;
}

function Counter({ label, value, hue, blink }: { label: string; value: number; hue?: string; blink?: boolean }) {
  return (
    <div className="hc-counter" data-blink={blink ? "true" : undefined}>
      <div className="hc-counter-value" style={hue ? { color: hueVar(hue, "") } : undefined}>
        {value}
      </div>
      <div className="hc-counter-label">{label}</div>
    </div>
  );
}

function Ticker({ active, now, onPick }: { active: readonly (ActiveAlert & { responderId: ResponderId })[]; now: number; onPick: (id: ResponderId) => void }) {
  if (active.length === 0) return <div className="hc-ticker hc-ticker-empty">No active alerts</div>;
  const top = active[0];
  const hue = top.severity === 0 ? "red" : "amber";
  return (
    <button type="button" className="hc-ticker" onClick={() => onPick(top.responderId)} title="Show this responder">
      <span className="hc-ticker-chip" style={{ color: hueVar(hue, ""), background: hueVar(hue, "-bg"), borderColor: hueVar(hue, "-fill") }}>
        {SEVERITY_NAME[top.severity]}
      </span>
      <span style={{ color: hueVar(hue, ""), display: "inline-flex" }}>
        <Icon name={TYPE_ICON[top.type]} size={16} />
      </span>
      <span className="hc-ticker-text" style={{ color: hueVar(hue, "") }} title={top.reason}>
        {top.reason}
      </span>
      <span className="hc-ticker-meta">
        {top.responderId} · {fmtAgo(now - top.sinceT)}
      </span>
      {active.length > 1 ? <span className="hc-ticker-more">+{active.length - 1} more</span> : null}
    </button>
  );
}

function SituationBarInner({
  responders,
  clock,
  speed,
  announce,
  onPick,
}: {
  responders: readonly ResponderView[];
  clock: SimClock;
  speed: number;
  /** Announce new MAYDAYs to screen readers (only for the active instance). */
  announce: boolean;
  onPick: (id: ResponderId) => void;
}) {
  const counts = countResponders(responders);
  const active = responders
    .flatMap((r) => r.activeAlerts.map((a) => ({ ...a, responderId: r.id })))
    .sort(compareActiveAlerts);
  const p0 = active.filter((a) => a.severity === 0).length;
  const critical = counts.critical > 0;
  const top = active[0];
  const wallMs = clock.baseMs + clock.t * 1000;

  return (
    <header className="hc-sitbar" data-critical={critical ? "true" : undefined}>
      <div className="hc-brand">
        <span className="hc-brand-mark">
          <Icon name={critical ? "shieldAlert" : "shieldCheck"} size={18} />
        </span>
        <div>
          <div className="hc-brand-name">HALO</div>
          <div className="hc-brand-sub">COMMAND</div>
        </div>
      </div>

      <div className="hc-counters" role="group" aria-label="Responder status counts">
        <Counter label="RESPONDERS" value={counts.total} />
        <Counter label="CRITICAL" value={counts.critical} hue={critical ? "red" : undefined} blink={critical} />
        <Counter label="WARNING" value={counts.warning} hue={counts.warning ? "amber" : undefined} />
        <Counter label="NOMINAL" value={counts.nominal} hue={counts.nominal ? "green" : undefined} />
        <Counter label="LINK LOST" value={counts.lost} hue={counts.lost ? "orange" : undefined} blink={counts.lost > 0} />
      </div>

      <Ticker active={active} now={clock.t} onPick={onPick} />

      <div className="hc-sit-active">
        {active.length} active alert{active.length === 1 ? "" : "s"}
        {active.length ? ` · P0 ${p0} · P1 ${active.length - p0}` : ""}
      </div>

      <div className="hc-sit-right">
        <span className="hc-clock" title={`Simulation clock, ${speed}× real time`}>
          <span className="hc-clock-time">{clockHMS(clock, clock.t)}</span>
          <span className="hc-clock-tz">{speed === 1 ? tzAbbrev(wallMs) : `${speed}×`}</span>
        </span>
        <span className="hc-simtag" title="Simulated responders. Nothing here comes from real hardware.">
          <span className="hc-simtag-dot" aria-hidden="true" />
          SIMULATED · runs in your browser
        </span>
      </div>

      {announce ? (
        <span className="hc-sr" role="status" aria-live="assertive">
          {top && top.severity === 0 ? `MAYDAY, ${top.responderId}: ${top.reason}` : ""}
        </span>
      ) : null}
    </header>
  );
}

export const SituationBar = memo(SituationBarInner);
