"use client";

import { memo, useCallback, useState, type ReactNode } from "react";
import {
  BASE_LAT,
  BASE_LON,
  HAZARD_MIN_RADIUS_M,
  M_PER_DEG_LAT,
  TH,
  haversineM,
  type Hazard,
  type HazardType,
  type HistoryPoint,
  type ResponderId,
  type ResponderView,
  type SimSnapshot,
} from "../engine";
import { BUILDINGS, EXTENT, PARKS, PLACES, STREETS, STREET_LABELS, YARDS } from "./cityMap";
import { coBand, coValue, envWorst, hueVar, ppgValue, responderStatus, toneFill, type SimClock } from "./format";
import { Icon, type IconName } from "./icons";
import { Panel } from "./primitives";

/**
 * Operational map (map/MapPanel.js): responder markers with accuracy rings
 * and sensing halos, hazard zones and pins, the selected responder's trail
 * and the command post, drawn over a made-up street grid in plain SVG.
 */

const M_PER_DEG_LON = 111_320.0 * Math.cos((BASE_LAT * Math.PI) / 180);

/** Metres east and north of HALO-01's start point. */
function toLocal(lat: number, lon: number): [number, number] {
  return [(lon - BASE_LON) * M_PER_DEG_LON, (lat - BASE_LAT) * M_PER_DEG_LAT];
}

/** The command post, in the staging yard. */
const CP_LOCAL: readonly [number, number] = [-50, 46];
/** The area every scenario stays inside: the walking loop, the three start points and the CP. */
const FIT = { x0: -80, x1: 105, y0: -100, y1: 112 };
const ZOOM_STEP = 1.35;
const HAZARD_PIN: Partial<Record<HazardType, { icon: IconName; fill: string; rank: number }>> = {
  FALL: { icon: "siren", fill: "var(--hc-red-fill)", rank: 0 },
  FIRE_SUSPECTED: { icon: "flame", fill: "var(--hc-red-fill)", rank: 1 },
  NO_MOTION: { icon: "hourglass", fill: "var(--hc-amber-fill)", rank: 2 },
};

function hazardHue(h: Hazard): string {
  switch (h.type) {
    case "CO":
      return h.severity === 0 ? "red" : "orange";
    case "AIR":
      return "purple";
    case "HEAT":
      return h.severity === 0 ? "orange" : "amber";
    case "FIRE_SUSPECTED":
    case "FALL":
      return "red";
    case "NO_MOTION":
      return "amber";
  }
}

const LAYERS = [
  { key: "hazards", label: "Hazards" },
  { key: "trail", label: "Trail" },
  { key: "accuracy", label: "GPS accuracy" },
  { key: "halos", label: "Sensing halos" },
  { key: "labels", label: "Labels" },
] as const;
type LayerKey = (typeof LAYERS)[number]["key"];

function useElementSize<T extends HTMLElement>(): [(el: T | null) => (() => void) | undefined, { w: number; h: number }] {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ref = useCallback((el: T | null) => {
    if (!el) return undefined;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width && r.height) setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/** Trail points: fresh fixes within the fix's accuracy (8-25 m) merged into one point (map/mapData.js buildTrail, simplified). */
interface TrailPoint {
  x: number;
  y: number;
  co: number | null;
  sat: boolean;
  t: number;
}

function buildTrail(history: readonly HistoryPoint[]): TrailPoint[][] {
  let lastT: number | null = null;
  const runs: TrailPoint[][] = [];
  for (const p of history) {
    if (!p.gpsOk || p.lat === null || p.lon === null) continue;
    const [x, y] = toLocal(p.lat, p.lon);
    const gap = lastT !== null && p.t - lastT > 120;
    lastT = p.t;
    if (gap || runs.length === 0) runs.push([]);
    const run = runs[runs.length - 1];
    const prev = run[run.length - 1];
    const step = Math.min(25, Math.max(8, p.accM ?? 15));
    if (prev && Math.hypot(prev.x - x, prev.y - y) < step) {
      if (p.co !== null && (prev.co === null || p.co > prev.co)) prev.co = p.co;
      prev.sat = prev.sat || p.coSat;
      continue;
    }
    run.push({ x, y, co: p.co, sat: p.coSat, t: p.t });
  }
  return runs;
}

function trailColor(co: number | null, sat: boolean): string {
  const b = coBand(co, sat);
  return b.level <= 0 ? "var(--hc-blue-fill)" : toneFill(b);
}

/** Smoothed position: the mean of the fresh fixes in the last 20 s, so follow mode does not chase GPS noise. */
function followPoint(r: ResponderView): [number, number] | null {
  const live = r.live;
  if (!live || live.lat === undefined || live.lon === undefined || !live.gpsOk || r.lost) return null;
  const recent = r.history.filter((p) => p.gpsOk && p.lat !== null && p.lon !== null && live.t - p.t <= 20);
  if (!recent.length) return toLocal(live.lat, live.lon);
  let sx = 0;
  let sy = 0;
  for (const p of recent) {
    const [x, y] = toLocal(p.lat ?? 0, p.lon ?? 0);
    sx += x;
    sy += y;
  }
  return [sx / recent.length, sy / recent.length];
}

/** Pins sharing a point fan out: the most important stands on it, the others sit beside it (mapData.js layoutPins). */
function layoutPins(hazards: readonly Hazard[]): { hz: Hazard; slot: number }[] {
  const list = hazards.filter((hz) => HAZARD_PIN[hz.type]);
  const out = list.filter((hz) => !hz.active).map((hz) => ({ hz, slot: 0 }));
  const groups: Hazard[][] = [];
  const rank = (hz: Hazard) => HAZARD_PIN[hz.type]?.rank ?? 9;
  for (const hz of list.filter((x) => x.active).sort((a, b) => rank(a) - rank(b))) {
    const g = groups.find((gr) => haversineM(gr[0].lat, gr[0].lon, hz.lat, hz.lon) <= 5);
    if (g) g.push(hz);
    else groups.push([hz]);
  }
  for (const g of groups) g.forEach((hz, slot) => out.push({ hz, slot }));
  return out;
}

function niceScale(metresPerPx: number): { m: number; px: number } {
  const options = [5, 10, 20, 25, 50, 100, 200, 250, 500];
  const target = 100 * metresPerPx;
  const m = options.find((o) => o >= target * 0.6) ?? 500;
  return { m, px: m / metresPerPx };
}

interface WorldProps {
  s: number;
}

/** Map colours: a warm light palette, so the grid reads as a street map next to the dashboard's panels. */
const MAP = {
  land: "#f2efe9",
  park: "#d6ebcd",
  parkEdge: "#bfdcb2",
  yard: "#e9e5de",
  yardEdge: "#d8d2c8",
  building: "#e3ddd4",
  buildingNamed: "#dcd5ca",
  buildingEdge: "#d0c8bc",
  roadCase: "#d3cdc3",
  road: "#ffffff",
  majorCase: "#e7cf8e",
  major: "#fbedc2",
  label: "#5d6773",
  poi: "#7d7468",
} as const;

/** Streets, blocks and labels at scale s (px per metre). Memoised: re-renders only on zoom. */
const World = memo(function World({ s }: WorldProps) {
  const X = (x: number) => x * s;
  const Y = (y: number) => -y * s;
  const rect = (b: { x0: number; y0: number; x1: number; y1: number }) => ({
    x: X(b.x0),
    y: Y(b.y1),
    width: (b.x1 - b.x0) * s,
    height: (b.y1 - b.y0) * s,
  });
  const labelSize = Math.max(9, Math.min(12, 3.6 * s));
  return (
    <g>
      {PARKS.map((p, i) => (
        <rect key={`park-${i}`} {...rect(p)} rx={2} fill={MAP.park} stroke={MAP.parkEdge} strokeWidth={1} />
      ))}
      {YARDS.map((y, i) => (
        <rect key={`yard-${i}`} {...rect(y)} fill={MAP.yard} stroke={MAP.yardEdge} strokeWidth={1} strokeDasharray="3 3" />
      ))}
      {BUILDINGS.map((b, i) => (
        <rect key={`b-${i}`} {...rect(b)} fill={b.label ? MAP.buildingNamed : MAP.building} stroke={MAP.buildingEdge} strokeWidth={1} />
      ))}
      {STREETS.map((st) => (
        <polyline
          key={`case-${st.id}`}
          points={st.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(" ")}
          fill="none"
          stroke={st.major ? MAP.majorCase : MAP.roadCase}
          strokeWidth={st.width * s + 2}
          strokeLinecap="butt"
        />
      ))}
      {STREETS.map((st) => (
        <polyline
          key={`road-${st.id}`}
          points={st.points.map(([x, y]) => `${X(x)},${Y(y)}`).join(" ")}
          fill="none"
          stroke={st.major ? MAP.major : MAP.road}
          strokeWidth={st.width * s}
          strokeLinecap="butt"
        />
      ))}
      {STREET_LABELS.map((l) => (
        <text
          key={l.id}
          x={X(l.x)}
          y={Y(l.y)}
          transform={`rotate(${l.angle} ${X(l.x)} ${Y(l.y)})`}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={labelSize}
          fill={MAP.label}
          stroke={l.major ? MAP.major : MAP.road}
          strokeWidth={3}
          paintOrder="stroke"
        >
          {l.name}
        </text>
      ))}
      {[...BUILDINGS.filter((b) => b.label), ...PARKS.filter((p) => p.label)].map((b) => (
        <text
          key={`poi-${b.label}`}
          x={X((b.x0 + b.x1) / 2)}
          y={Y((b.y0 + b.y1) / 2)}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={labelSize - 0.5}
          fill={MAP.poi}
          fontStyle="italic"
        >
          {b.label}
        </text>
      ))}
      {PLACES.map((p) => (
        <text key={`place-${p.label}`} x={X(p.x)} y={Y(p.y)} textAnchor="middle" fontSize={labelSize - 1} fill={MAP.poi}>
          {p.label}
        </text>
      ))}
    </g>
  );
});

function MapPanelInner({
  snapshot,
  selectedId,
  selectSeq,
  onSelect,
  clock,
}: {
  snapshot: SimSnapshot;
  selectedId: ResponderId | null;
  selectSeq: number;
  onSelect: (id: ResponderId) => void;
  clock: SimClock;
}) {
  const [bodyRef, size] = useElementSize<HTMLDivElement>();
  const [zoom, setZoom] = useState(0);
  const [followState, setFollowState] = useState({ seq: selectSeq, on: true });
  const [hzWindow, setHzWindow] = useState<"active" | "all">("active");
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    hazards: true,
    trail: true,
    accuracy: true,
    halos: true,
    labels: true,
  });
  // Selecting a responder (card, ticker, alert log, scenario) turns follow back on.
  const follow = followState.seq === selectSeq ? followState.on : true;

  const responders = snapshot.responders;
  const selected = responders.find((r) => r.id === selectedId) ?? null;
  const target = follow && selected ? followPoint(selected) : null;

  const { w, h } = size;
  const fitScale = w && h ? Math.min((w - 70) / (FIT.x1 - FIT.x0), (h - 90) / (FIT.y1 - FIT.y0)) : 2.5;
  // The default view shows the scenario area with a block of town around it; zooming out
  // stops before the edge of the drawn town shows.
  const minScale = w && h ? Math.max(w, h) / 2 / (EXTENT - 140) : 0.5;
  const s = Math.max(minScale, Math.max(1, fitScale * 0.62) * ZOOM_STEP ** zoom);
  const cx = target ? target[0] : (FIT.x0 + FIT.x1) / 2;
  const cy = target ? target[1] : (FIT.y0 + FIT.y1) / 2 - 8;
  const tx = w / 2 - cx * s;
  const ty = h / 2 + cy * s;
  const X = (x: number) => x * s;
  const Y = (y: number) => -y * s;

  const positioned = responders.filter((r) => r.live?.lat !== undefined && r.live?.lon !== undefined);
  const fresh = positioned.filter((r) => r.live?.gpsOk && !r.lost).length;
  const hazards = snapshot.hazards.filter((hz) => hzWindow === "all" || hz.active);
  const activeHazards = snapshot.hazards.filter((hz) => hz.active).length;
  const trail = layers.trail && selected ? buildTrail(selected.history) : [];

  const pins = layoutPins(hazards);

  const scale = niceScale(1 / s);
  const meta = `${fresh} fresh fix${fresh === 1 ? "" : "es"} · ${activeHazards} active hazard${activeHazards === 1 ? "" : "s"}`;
  const toggleFollow = () => setFollowState({ seq: selectSeq, on: !follow });

  return (
    <Panel title="Operational map" icon="map" meta={meta} className="hc-area-map" bodyClassName="hc-map-body">
      <div ref={bodyRef} style={{ position: "absolute", inset: 0 }}>
        {w > 0 ? (
          <svg
            className="hc-map-svg"
            width={w}
            height={h}
            role="img"
            aria-label={`Map of ${positioned.length} responders and ${activeHazards} active hazards on a simulated street grid`}
          >
            <rect width={w} height={h} fill={MAP.land} />
            <g className="hc-map-world" style={{ transform: `translate(${tx}px, ${ty}px)` }}>
              <World s={s} />
              {layers.halos
                ? positioned.map((r) => {
                    const live = r.live;
                    if (!live || live.lat === undefined || live.lon === undefined) return null;
                    const env = envWorst(live);
                    if (!env) return null;
                    const [x, y] = toLocal(live.lat, live.lon);
                    const current = live.gpsOk && !r.lost;
                    const radius = Math.max(live.gpsAccM ?? 0, 25) * s;
                    const fill = toneFill(env);
                    return (
                      <circle
                        key={`halo-${r.id}`}
                        cx={X(x)}
                        cy={Y(y)}
                        r={radius}
                        fill={fill}
                        fillOpacity={current ? 0.14 : 0.06}
                        stroke={fill}
                        strokeOpacity={current ? 0.55 : 0.3}
                        strokeDasharray={current ? undefined : "4 4"}
                      />
                    );
                  })
                : null}
              {layers.hazards
                ? hazards.map((hz) => {
                    const [x, y] = toLocal(hz.lat, hz.lon);
                    const hue = hazardHue(hz);
                    const live = hz.active && snapshot.t - hz.lastT <= 120;
                    return (
                      <circle
                        key={`hz-${hz.id}`}
                        className={live ? "hc-hz-pulse" : undefined}
                        cx={X(x)}
                        cy={Y(y)}
                        r={Math.max(hz.accM, HAZARD_MIN_RADIUS_M) * s}
                        fill={hueVar(hue, "-fill")}
                        fillOpacity={hz.active ? 0.22 : 0.07}
                        stroke={hueVar(hue, "-fill")}
                        strokeOpacity={hz.active ? 0.95 : 0.5}
                        strokeWidth={hz.active ? 2 : 1.5}
                        strokeDasharray={hz.posStale ? "6 5" : undefined}
                      >
                        <title>{`${hz.type === "CO" ? "Carbon monoxide" : hz.type} · ${hz.active ? "active" : "cleared"}`}</title>
                      </circle>
                    );
                  })
                : null}
              {layers.accuracy
                ? positioned.map((r) => {
                    const live = r.live;
                    if (!live || live.lat === undefined || live.lon === undefined || !live.gpsAccM) return null;
                    const [x, y] = toLocal(live.lat, live.lon);
                    const current = live.gpsOk && !r.lost;
                    return (
                      <circle
                        key={`acc-${r.id}`}
                        cx={X(x)}
                        cy={Y(y)}
                        r={live.gpsAccM * s}
                        fill="var(--hc-blue-fill)"
                        fillOpacity={current ? 0.07 : 0.03}
                        stroke="var(--hc-blue-fill)"
                        strokeOpacity={current ? 0.7 : 0.4}
                        strokeDasharray={current ? undefined : "4 4"}
                      />
                    );
                  })
                : null}
              {trail.map((run, ri) =>
                run.slice(1).map((b, i) => {
                  const a = run[i];
                  const worst = Math.max(a.co ?? -1, b.co ?? -1);
                  return (
                    <line
                      key={`trail-${ri}-${i}`}
                      x1={X(a.x)}
                      y1={Y(a.y)}
                      x2={X(b.x)}
                      y2={Y(b.y)}
                      stroke={trailColor(worst < 0 ? null : worst, a.sat || b.sat)}
                      strokeWidth={4}
                      strokeOpacity={0.85}
                      strokeLinecap="round"
                    />
                  );
                }),
              )}
              {trail.flatMap((run, ri) =>
                run
                  .filter((p) => p.co !== null && (p.co > TH.CO_WARNING_PPM || p.sat))
                  .map((p, i) => (
                    <circle key={`dot-${ri}-${i}`} cx={X(p.x)} cy={Y(p.y)} r={3} fill={trailColor(p.co, p.sat)} stroke="#ffffff" strokeWidth={1}>
                      <title>{`CO ${p.sat ? "≥" : ""}${Math.round(p.co ?? 0)} ppm`}</title>
                    </circle>
                  )),
              )}
              {positioned.map((r) => {
                const live = r.live;
                if (!live || live.lat === undefined || live.lon === undefined) return null;
                const [x, y] = toLocal(live.lat, live.lon);
                const st = responderStatus(live.priority, r.lost);
                const isSel = r.id === selectedId;
                const freshFix = live.gpsOk && !r.lost;
                const lastHue = st.priority === 0 ? "red" : st.priority === 1 ? "amber" : "green";
                return (
                  <g key={`m-${r.id}`} className="hc-map-marker-g" style={{ transform: `translate(${X(x)}px, ${Y(y)}px)` }}>
                    {!r.lost && st.priority === 0 ? (
                      <circle className="hc-pulse-ring" r={13} fill="none" stroke="var(--hc-red-fill)" strokeWidth={2} />
                    ) : null}
                    <circle
                      r={isSel ? 10 : 8}
                      fill={r.lost ? "var(--hc-gray-fill)" : hueVar(st.hue, "-fill")}
                      fillOpacity={r.lost ? 0.5 : freshFix ? 0.95 : 0.55}
                      stroke={r.lost ? hueVar(lastHue, "-fill") : isSel ? "var(--hc-blue-fill)" : "#ffffff"}
                      strokeWidth={isSel ? 3 : 2}
                      strokeDasharray={r.lost ? "4 3" : freshFix ? undefined : "3 3"}
                    />
                  </g>
                );
              })}
            </g>
          </svg>
        ) : null}

        <div className="hc-map-overlay">
          <div className="hc-map-world" style={{ position: "absolute", left: 0, top: 0, transform: `translate(${tx}px, ${ty}px)` }}>
            <div className="hc-map-marker" style={{ transform: `translate(${X(CP_LOCAL[0])}px, ${Y(CP_LOCAL[1])}px)` }}>
              <span className="hc-cp" title="Command post">
                CP
              </span>
            </div>
            {layers.hazards
              ? pins.map(({ hz, slot }) => {
                  const pin = HAZARD_PIN[hz.type];
                  if (!pin) return null;
                  const [x, y] = toLocal(hz.lat, hz.lon);
                  return (
                    <div
                      key={`pin-${hz.id}`}
                      className="hc-map-marker"
                      style={{ transform: `translate(${X(x) + (slot ? 16 + (slot - 1) * 24 + 11 : 0)}px, ${Y(y)}px)`, opacity: hz.active ? 1 : 0.5 }}
                    >
                      <span className="hc-pin" data-side={slot ? "true" : undefined} style={{ background: pin.fill }}>
                        <Icon name={pin.icon} size={slot ? 12 : 15} />
                      </span>
                    </div>
                  );
                })
              : null}
            {positioned.map((r) => {
              const live = r.live;
              if (!live || live.lat === undefined || live.lon === undefined) return null;
              const [x, y] = toLocal(live.lat, live.lon);
              const st = responderStatus(live.priority, r.lost);
              const hr = ppgValue(live, "hr");
              const co = coValue(live);
              const lastHue = st.priority === 0 ? "red" : st.priority === 1 ? "amber" : "green";
              const still = live.armOk !== false && live.stillS !== undefined && live.stillS >= TH.NO_MOTION_P1_S && (live.skin || live.fall);
              return (
                <div key={`lbl-${r.id}`} className="hc-map-marker" style={{ transform: `translate(${X(x)}px, ${Y(y)}px)` }}>
                  <button
                    type="button"
                    className="hc-marker-btn"
                    aria-label={`Show ${r.id} (${st.label.toLowerCase()})`}
                    aria-pressed={r.id === selectedId}
                    onClick={() => onSelect(r.id)}
                  />
                  {layers.labels ? (
                    <div className="hc-map-label" data-selected={r.id === selectedId ? "true" : "false"}>
                      <div>
                        <span className="hc-map-label-id">{r.id}</span>{" "}
                        <span style={{ color: hueVar(st.lost ? lastHue : st.hue, ""), fontWeight: 600 }}>{st.label}</span>
                      </div>
                      {r.lost ? (
                        <div>last: {st.priority === 0 ? "MAYDAY" : st.priority === 1 ? "WARNING" : "NOMINAL"}</div>
                      ) : (
                        <div>
                          HR {hr.text} · CO{" "}
                          {co.state === "warming" ? (
                            <span style={{ color: "var(--hc-amber)", fontWeight: 600 }}>{co.note}</span>
                          ) : (
                            `${co.text}${co.value !== null ? " ppm" : ""}`
                          )}
                        </div>
                      )}
                      {live.fall ? <div style={{ color: "var(--hc-red)", fontWeight: 700 }}>FALL</div> : null}
                      {still ? (
                        <div style={{ color: (live.stillS ?? 0) >= TH.NO_MOTION_P0_S ? "var(--hc-red)" : "var(--hc-amber)", fontWeight: 700 }}>
                          NO MOTION {live.stillS} s
                        </div>
                      ) : null}
                      {!r.lost && !live.gpsOk && live.gpsAgeS !== undefined ? (
                        <div style={{ color: "var(--hc-amber)" }}>fix {Math.round(clock.t - live.t + live.gpsAgeS)} s old</div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="hc-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(z + 1, 5))}>
            <Icon name="plus" size={16} />
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(z - 1, -3))}>
            <Icon name="minus" size={16} />
          </button>
        </div>

        <div className="hc-map-ctl">
          <div className="hc-map-ctl-box">
            <button type="button" className="hc-seg-btn" aria-pressed={follow} onClick={toggleFollow}>
              <Icon name="locate" size={14} />
              Follow{follow && !target ? " (no fresh fix)" : ""}
            </button>
          </div>
          <div className="hc-map-ctl-box hc-map-ctl-window" role="group" aria-label="Hazard time window">
            <span className="hc-map-ctl-label">Hazards</span>
            <button type="button" className="hc-seg-btn" aria-pressed={hzWindow === "active"} onClick={() => setHzWindow("active")}>
              Active
            </button>
            <button type="button" className="hc-seg-btn" aria-pressed={hzWindow === "all"} onClick={() => setHzWindow("all")}>
              All
            </button>
          </div>
          <details className="hc-map-ctl-layers">
            <summary>
              <Icon name="layers" size={14} />
              Layers and legend
            </summary>
            <div className="hc-map-ctl-panel">
              <fieldset style={{ border: "none", margin: 0, padding: 0 }}>
                <legend className="hc-map-ctl-label" style={{ padding: 0, marginBottom: 4 }}>
                  Layers
                </legend>
                <div className="hc-map-ctl-toggles">
                  {LAYERS.map((l) => (
                    <label key={l.key}>
                      <input
                        type="checkbox"
                        checked={layers[l.key]}
                        onChange={() => setLayers((prev) => ({ ...prev, [l.key]: !prev[l.key] }))}
                      />
                      {l.label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Legend />
            </div>
          </details>
        </div>

        <div className="hc-map-foot">
          <span className="hc-scale" style={{ width: Math.round(scale.px) }}>
            {scale.m} m
          </span>
          <span className="hc-attrib">Simulated positions on a made-up street grid</span>
        </div>
      </div>
    </Panel>
  );
}

function Legend() {
  const dot = (fill: string, stroke: string, dashed = false) => (
    <span className="hc-swatch" style={{ background: fill, borderColor: stroke, borderStyle: dashed ? "dashed" : "solid" }} />
  );
  const items: [ReactNode, string][] = [
    [dot("var(--hc-red-fill)", "#ffffff"), "P0 MAYDAY"],
    [dot("var(--hc-amber-fill)", "#ffffff"), "P1 WARNING"],
    [dot("var(--hc-green-fill)", "#ffffff"), "P2 NOMINAL"],
    [dot("var(--hc-gray-fill)", "var(--hc-red-fill)", true), "Link lost"],
    [dot("var(--hc-green-bg)", "var(--hc-gray-fill)", true), "Stale fix"],
    [dot("var(--hc-blue-bg)", "var(--hc-blue-fill)"), "GPS accuracy"],
    [dot("var(--hc-orange-bg)", "var(--hc-orange-fill)"), "CO"],
    [dot("var(--hc-purple-bg)", "var(--hc-purple-fill)"), "Smoke"],
    [dot("var(--hc-amber-bg)", "var(--hc-amber-fill)"), "Heat"],
    [dot("var(--hc-red-fill)", "#ffffff"), "Fall"],
    [<span key="trail" style={{ width: 16, height: 4, borderRadius: 2, background: "var(--hc-blue-fill)" }} />, "Trail"],
    [<span key="cp" style={{ fontSize: 10, fontWeight: 700, color: "#fff", background: "#0f172a", padding: "0 3px", borderRadius: 3 }}>CP</span>, "Command post"],
  ];
  return (
    <div className="hc-legend-grid">
      {items.map(([sw, text]) => (
        <span key={text} className="hc-legend-item">
          <span style={{ width: 24, display: "inline-flex", justifyContent: "center" }}>{sw}</span>
          <span>{text}</span>
        </span>
      ))}
    </div>
  );
}

export const MapPanel = memo(MapPanelInner);
