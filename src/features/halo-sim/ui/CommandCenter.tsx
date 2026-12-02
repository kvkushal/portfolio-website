"use client";

import "./command-center.css";
import { useCallback, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ResponderId, ResponderView } from "../engine";
import { useHaloSim, useSimAttachment, useSimView } from "../store";
import { AlertLog } from "./AlertLog";
import { AnalyticsView } from "./AnalyticsView";
import { DetailPanel } from "./DetailPanel";
import { ClockOffsetContext } from "./clockContext";
import { clockHM, clockHMS } from "./format";
import { MapPanel } from "./MapPanel";
import { Panel } from "./primitives";
import { ResponderCard } from "./ResponderCard";
import { ScenarioStrip } from "./ScenarioStrip";
import { SituationBar } from "./SituationBar";

export interface CommandCenterProps {
  /** screen: fixed 1600x900 inside a 3D monitor; page: responsive; compact: phones. */
  variant: "screen" | "page" | "compact";
  /** Pause the simulation and animation when false. */
  active?: boolean;
  /** Raise site-wide P0 toasts for new MAYDAY alerts. */
  emitSiteAlerts?: boolean;
}

type View = "live" | "analytics";
type CompactView = "team" | "map" | "detail" | "alerts" | "analytics";

const MAIN_TABS: readonly [View, string][] = [
  ["live", "Live"],
  ["analytics", "Analytics"],
];

const COMPACT_TABS: readonly [CompactView, string][] = [
  ["team", "Team"],
  ["map", "Map"],
  ["detail", "Detail"],
  ["alerts", "Alerts"],
  ["analytics", "Analytics"],
];

/** lib/status.js sortResponderIds: most severe first; a lost link ranks at least as a warning. */
function sortResponders(list: readonly ResponderView[]): ResponderView[] {
  const rank = (r: ResponderView) => {
    const p = r.live?.priority ?? 2;
    return r.lost ? Math.min(p, 1) : p;
  };
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function Tabs<K extends string>({
  tabs,
  value,
  onChange,
  label,
  controls,
}: {
  tabs: readonly (readonly [K, string])[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  controls: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex(([k]) => k === value);
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else return;
    e.preventDefault();
    onChange(tabs[next][0]);
    refs.current[next]?.focus();
  };
  return (
    <div className="hc-tabs" role="tablist" aria-label={label} onKeyDown={onKey}>
      {tabs.map(([k, text], i) => (
        <button
          key={k}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="tab"
          className="hc-tab"
          aria-selected={value === k}
          aria-controls={controls}
          tabIndex={value === k ? 0 : -1}
          onClick={() => onChange(k)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/**
 * The HALO command center on three simulated responders, in the real
 * dashboard's light design. Everything runs in the browser: the simulator,
 * the chest-strap radio schedule and the backend's alert engine.
 */
export function CommandCenter({ variant, active = true, emitSiteAlerts = false }: CommandCenterProps) {
  useSimAttachment(active, emitSiteAlerts);
  const state = useSimView(active);
  const select = useHaloSim((s) => s.select);
  const clockBaseMs = state?.clockBaseMs ?? null;
  const [view, setView] = useState<View>("live");
  const [compactView, setCompactView] = useState<CompactView>("team");
  const panelId = useId();

  const formatT = useMemo(() => (t: number) => clockHMS({ baseMs: clockBaseMs ?? 0, t: 0 }, t), [clockBaseMs]);
  const formatHM = useMemo(() => (t: number) => clockHM({ baseMs: clockBaseMs ?? 0, t: 0 }, t), [clockBaseMs]);
  const compact = variant === "compact";

  const pick = useCallback(
    (id: ResponderId) => {
      select(id);
      setView("live");
      if (compact) setCompactView("detail");
    },
    [select, compact],
  );
  const selectFromMap = useCallback((id: ResponderId) => select(id), [select]);

  if (!state || !state.snapshot || clockBaseMs === null) {
    return (
      <div className="hc" data-variant={variant} data-active={String(active)} aria-busy="true" style={{ minHeight: compact ? 560 : 640 }}>
        <div className="hc-empty" style={{ flex: 1 }}>
          Starting the simulation…
        </div>
      </div>
    );
  }

  const { snapshot, speed, selectedId, selectSeq, analytics } = state;
  const clock = { baseMs: clockBaseMs, t: snapshot.t };
  const sorted = sortResponders(snapshot.responders);
  const effectiveId: ResponderId | null = selectedId ?? sorted[0]?.id ?? null;
  const selected = snapshot.responders.find((r) => r.id === effectiveId) ?? null;
  const analyticsId: ResponderId = effectiveId ?? "HALO-01";

  const responderList = (
    <Panel title="Responders" icon="users" meta={`${sorted.length}`} className="hc-area-resp">
      {sorted.map((r) => (
        <ResponderCard key={r.id} r={r} now={snapshot.t} selected={r.id === effectiveId} onSelect={pick} />
      ))}
    </Panel>
  );
  const map = (
    <MapPanel snapshot={snapshot} selectedId={effectiveId} selectSeq={selectSeq} onSelect={selectFromMap} clock={clock} />
  );
  const detail = <DetailPanel r={selected} now={snapshot.t} log={snapshot.alertLog} formatT={formatT} compact={compact} />;
  const feed = <AlertLog log={snapshot.alertLog} responders={snapshot.responders} formatT={formatT} onPick={pick} limit={compact ? 30 : 120} />;
  const analyticsView = <AnalyticsView id={analyticsId} data={analytics[analyticsId]} onPick={select} formatHM={formatHM} />;

  let body;
  if (compact) {
    body =
      compactView === "analytics" ? (
        analyticsView
      ) : (
        <div className="hc-live">
          {compactView === "team" ? responderList : null}
          {compactView === "map" ? map : null}
          {compactView === "detail" ? detail : null}
          {compactView === "alerts" ? feed : null}
        </div>
      );
  } else {
    body =
      view === "analytics" ? (
        analyticsView
      ) : (
        <div className="hc-live">
          {responderList}
          {map}
          {detail}
          {feed}
        </div>
      );
  }

  return (
    <div
      className="hc"
      data-variant={variant}
      data-active={String(active)}
      role="region"
      aria-label="HALO command center, simulated responders"
      // Page and phone layouts scroll natively inside the site's smooth scrolling; the 3D
      // screen leaves the wheel to the camera rail.
      data-lenis-prevent={variant === "screen" ? undefined : ""}
    >
      <SituationBar responders={snapshot.responders} clock={clock} speed={speed} announce={active} onPick={pick} />
      <div className="hc-mainnav">
        {compact ? (
          <Tabs tabs={COMPACT_TABS} value={compactView} onChange={setCompactView} label="Views" controls={panelId} />
        ) : (
          <Tabs tabs={MAIN_TABS} value={view} onChange={setView} label="Main views" controls={panelId} />
        )}
        <ScenarioStrip scenarios={snapshot.scenarios} now={snapshot.t} />
      </div>
      <div
        id={panelId}
        role="tabpanel"
        className="hc-viewport"
        aria-label={compact ? COMPACT_TABS.find(([k]) => k === compactView)?.[1] : view === "live" ? "Live" : "Analytics"}
      >
        <ClockOffsetContext value={clockBaseMs / 1000}>{body}</ClockOffsetContext>
      </div>
    </div>
  );
}
