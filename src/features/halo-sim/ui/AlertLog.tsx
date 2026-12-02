"use client";

import { memo, useState } from "react";
import { ALERT_LABEL, type ActiveAlert, type AlertEvent, type ResponderId, type ResponderView } from "../engine";
import { SEVERITY_NAME, hueVar } from "./format";
import { EVENT_ICON, Icon } from "./icons";
import { Empty, Panel, SevChip } from "./primitives";

/** Alert log with All / P0 / P1 / Device filters (components/AlertFeed.js and AlertRow.js). */

export const ALERT_FILTERS = [
  { key: "all", label: "All" },
  { key: "p0", label: "P0" },
  { key: "p1", label: "P1" },
  { key: "device", label: "Device", title: "Sensor and link alerts" },
] as const;
export type AlertFilter = (typeof ALERT_FILTERS)[number]["key"];

export function filterAlerts(list: readonly AlertEvent[], filter: AlertFilter): readonly AlertEvent[] {
  switch (filter) {
    case "p0":
      return list.filter((a) => a.priority === 0);
    case "p1":
      return list.filter((a) => a.priority === 1);
    case "device":
      return list.filter((a) => a.kind === "device" || a.kind === "link");
    default:
      return list;
  }
}

const EVENT_COLOR = {
  raised: (hue: string) => hueVar(hue, ""),
  changed: (hue: string) => hueVar(hue, ""),
  ongoing: () => "var(--hc-text-dim)",
  cleared: () => "var(--hc-green)",
} as const;

function AlertRowInner({
  a,
  formatT,
  onPick,
  showResponder = true,
}: {
  a: AlertEvent;
  formatT: (t: number) => string;
  onPick?: (id: ResponderId) => void;
  showResponder?: boolean;
}) {
  const hue = a.priority === 0 ? "red" : a.priority === 1 ? "amber" : "green";
  const cleared = a.event === "cleared";
  return (
    <li className="hc-alert-row" data-event={a.event} style={{ borderLeftColor: cleared ? "var(--hc-border)" : hueVar(hue, "-fill") }}>
      <span className="hc-alert-ev" title={a.event} style={{ color: EVENT_COLOR[a.event](hue) }}>
        <Icon name={EVENT_ICON[a.event]} size={16} />
        <span className="hc-sr">{a.event}</span>
      </span>
      <div className="hc-alert-main">
        <div className="hc-alert-top">
          <SevChip priority={a.priority} />
          <span className="hc-alert-type">{ALERT_LABEL[a.type]}</span>
          <span className="hc-alert-event">{a.event}</span>
        </div>
        <div className="hc-alert-reason" style={{ color: cleared ? "var(--hc-text-muted)" : hueVar(hue, "") }}>
          {a.reason}
        </div>
        <div className="hc-alert-meta">
          {showResponder && onPick ? (
            <button type="button" className="hc-linkbtn" onClick={() => onPick(a.responderId as ResponderId)} title="Show this responder">
              {a.responderId}
            </button>
          ) : null}
          <span className="num">{formatT(a.t)}</span>
        </div>
      </div>
    </li>
  );
}

export const AlertRow = memo(AlertRowInner);

export function PriorityLegend() {
  return (
    <div className="hc-legend" aria-label="Priority key">
      {([0, 1, 2] as const).map((p) => {
        const hue = p === 0 ? "red" : p === 1 ? "amber" : "green";
        return (
          <span key={p} className="hc-legend-key" style={{ color: hueVar(hue, "") }}>
            <span className="hc-legend-dot" style={{ background: hueVar(hue, "-fill") }} aria-hidden="true" />P{p} {SEVERITY_NAME[p]}
          </span>
        );
      })}
    </div>
  );
}

export function countActive(responders: readonly ResponderView[]): { all: ActiveAlert[]; p0: number } {
  const all = responders.flatMap((r) => r.activeAlerts);
  return { all, p0: all.filter((a) => a.severity === 0).length };
}

function AlertLogInner({
  log,
  responders,
  formatT,
  onPick,
  limit,
}: {
  log: readonly AlertEvent[];
  responders: readonly ResponderView[];
  formatT: (t: number) => string;
  onPick: (id: ResponderId) => void;
  limit?: number;
}) {
  const [filter, setFilter] = useState<AlertFilter>("all");
  const shown = filterAlerts(log, filter);
  const list = limit ? shown.slice(0, limit) : shown;
  const { all, p0 } = countActive(responders);
  const meta = all.length ? `${all.length} active · P0 ${p0} · P1 ${all.length - p0}` : "none active";
  return (
    <Panel title="Alert log" icon="bellRing" meta={meta} className="hc-area-feed" bodyClassName="hc-feed-body">
      <div className="hc-feed-filters">
        <div className="hc-chips" role="group" aria-label="Filter the alert log">
          {ALERT_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className="hc-chip"
              aria-pressed={filter === f.key}
              title={"title" in f ? f.title : undefined}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <Empty>{log.length === 0 ? "No alerts logged yet. Trigger a scenario to raise one." : "No alerts match this filter."}</Empty>
      ) : (
        <ul className="hc-feed-list">
          {list.map((a) => (
            <AlertRow key={a.id} a={a} formatT={formatT} onPick={onPick} />
          ))}
        </ul>
      )}
      <PriorityLegend />
    </Panel>
  );
}

export const AlertLog = memo(AlertLogInner);
