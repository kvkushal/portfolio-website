"use client";

import { memo, useCallback, useContext, useId, useMemo, useState, type PointerEvent } from "react";
import { ClockOffsetContext } from "./clockContext";

/**
 * Time-axis line chart in plain SVG (the dashboard's TimeChart.js used
 * recharts). x is the reading time, so pauses in the data show as gaps; a
 * pause longer than 30 s breaks every line. Threshold lines carry their
 * P0/P1 labels. Width comes from the element (ResizeObserver), never from
 * the window.
 */

export interface Series<P> {
  key: string;
  name: string;
  color: string;
  get: (p: P) => number | null;
  unit?: string;
  digits?: number;
  dashed?: boolean;
  width?: number;
  axis?: "left" | "right";
}

export interface RefLine {
  y: number;
  label?: string;
  color: string;
  /** Put the label above the line instead of below it. */
  above?: boolean;
  /** Do not widen the axis to show this line. */
  discard?: boolean;
}

export interface Band {
  y1: number;
  y2: number;
  fill: string;
  opacity?: number;
  label?: string;
}

export interface Area<P> {
  key: string;
  lo: (p: P) => number | null;
  hi: (p: P) => number | null;
  fill: string;
  opacity?: number;
}

type DomainEnd = number | "auto";

export interface TimeChartProps<P extends { t: number }> {
  points: readonly P[];
  series: readonly Series<P>[];
  height?: number;
  yDomain?: readonly [DomainEnd, DomainEnd];
  yDomainRight?: readonly [DomainEnd, DomainEnd];
  refLines?: readonly RefLine[];
  bands?: readonly Band[];
  areas?: readonly Area<P>[];
  /** Clock label for a simulation time. */
  formatT: (t: number) => string;
  /** Wall-clock seconds at simulation time 0, so ticks land on round clock times. */
  clockOffsetS?: number;
  /** Pause longer than this breaks the line, s. */
  gapS?: number;
  ariaLabel: string;
}

const MARGIN = { top: 8, right: 10, bottom: 20, left: 38 };
const RIGHT_AXIS_W = 30;

export function useElementWidth<T extends HTMLElement>(): [(el: T | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((el: T | null) => {
    if (!el) return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function niceStep(range: number, target: number): number {
  const raw = range / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * mag;
}

function ticksFor(lo: number, hi: number, target = 4): number[] {
  if (!(hi > lo)) return [lo];
  const step = niceStep(hi - lo, target);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function resolveDomain(
  ends: readonly [DomainEnd, DomainEnd] | undefined,
  values: number[],
  lines: readonly RefLine[],
): [number, number] {
  const [lo0, hi0] = ends ?? ["auto", "auto"];
  const vals = values.length ? values : [0, 1];
  let lo = lo0 === "auto" ? Math.min(...vals) : lo0;
  let hi = hi0 === "auto" ? Math.max(...vals) : hi0;
  for (const l of lines) {
    if (l.discard) continue;
    if (lo0 === "auto") lo = Math.min(lo, l.y);
    if (hi0 === "auto") hi = Math.max(hi, l.y);
  }
  if (hi - lo < 1e-6) {
    hi += 1;
    if (lo0 === "auto") lo -= 1;
  }
  if (lo0 === "auto" || hi0 === "auto") {
    const step = niceStep(hi - lo, 4);
    if (lo0 === "auto") lo = Math.floor(lo / step) * step;
    if (hi0 === "auto") hi = Math.ceil(hi / step) * step;
  }
  return [lo, hi];
}

const TIME_STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 150, 180, 240, 300, 600, 900, 1200, 1800, 3600];

/** Ticks on round clock times: the step that gives the most labels without exceeding maxTicks. */
function timeTicks(t0: number, t1: number, maxTicks: number, offsetS: number): number[] {
  let best: number[] = [];
  for (const step of TIME_STEPS) {
    if ((t1 - t0) / step > maxTicks + 1) continue;
    const out: number[] = [];
    const first = Math.ceil((t0 + offsetS) / step) * step - offsetS;
    for (let t = first; t <= t1 + 1e-6; t += step) out.push(t);
    if (out.length <= maxTicks && out.length > best.length) best = out;
  }
  return best;
}

function TimeChartInner<P extends { t: number }>({
  points,
  series,
  height = 120,
  yDomain,
  yDomainRight,
  refLines = [],
  bands = [],
  areas = [],
  formatT,
  clockOffsetS,
  gapS = 30,
  ariaLabel,
}: TimeChartProps<P>) {
  const contextOffset = useContext(ClockOffsetContext);
  const offsetS = clockOffsetS ?? contextOffset;
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const clipId = useId();
  const hasRight = series.some((s) => s.axis === "right");

  const model = useMemo(() => {
    if (points.length < 2 || width < 40) return null;
    const left = series.filter((s) => s.axis !== "right");
    const right = series.filter((s) => s.axis === "right");
    const valuesOf = (list: readonly Series<P>[]) => {
      const out: number[] = [];
      for (const p of points) {
        for (const s of list) {
          const v = s.get(p);
          if (v !== null && Number.isFinite(v)) out.push(v);
        }
      }
      for (const a of areas) {
        for (const p of points) {
          const lo = a.lo(p);
          const hi = a.hi(p);
          if (lo !== null) out.push(lo);
          if (hi !== null) out.push(hi);
        }
      }
      return out;
    };
    const leftValues = valuesOf(left);
    if (!leftValues.length && !right.length) return { empty: true as const };
    const [y0, y1] = resolveDomain(yDomain, leftValues, refLines);
    const [r0, r1] = right.length ? resolveDomain(yDomainRight, valuesOf(right), []) : [0, 1];
    const t0 = points[0].t;
    const t1 = points[points.length - 1].t;
    const plotL = MARGIN.left;
    const plotR = width - MARGIN.right - (hasRight ? RIGHT_AXIS_W : 0);
    const plotT = MARGIN.top;
    const plotB = height - MARGIN.bottom;
    const x = (t: number) => plotL + ((t - t0) / Math.max(1, t1 - t0)) * (plotR - plotL);
    const yL = (v: number) => plotB - ((v - y0) / (y1 - y0)) * (plotB - plotT);
    const yR = (v: number) => plotB - ((v - r0) / (r1 - r0)) * (plotB - plotT);

    const paths = series.map((s) => {
      const y = s.axis === "right" ? yR : yL;
      let d = "";
      let prevT: number | null = null;
      let pen = false;
      for (const p of points) {
        const v = s.get(p);
        if (v === null || !Number.isFinite(v) || (prevT !== null && p.t - prevT > gapS)) {
          pen = false;
        }
        if (v !== null && Number.isFinite(v)) {
          d += `${pen ? "L" : "M"}${x(p.t).toFixed(1)} ${y(v).toFixed(1)}`;
          pen = true;
        }
        prevT = p.t;
      }
      return { s, d };
    });

    const areaPaths = areas.map((a) => {
      const upper: string[] = [];
      const lower: string[] = [];
      for (const p of points) {
        const lo = a.lo(p);
        const hi = a.hi(p);
        if (lo === null || hi === null) continue;
        upper.push(`${x(p.t).toFixed(1)} ${yL(hi).toFixed(1)}`);
        lower.unshift(`${x(p.t).toFixed(1)} ${yL(lo).toFixed(1)}`);
      }
      return { a, d: upper.length > 1 ? `M${upper.join("L")}L${lower.join("L")}Z` : "" };
    });

    return {
      empty: false as const,
      x,
      yL,
      yR,
      y0,
      y1,
      r0,
      r1,
      t0,
      t1,
      plotL,
      plotR,
      plotT,
      plotB,
      paths,
      areaPaths,
      yTicks: ticksFor(y0, y1, height < 110 ? 2 : 4),
      rTicks: right.length ? ticksFor(r0, r1, 2) : [],
      xTicks: timeTicks(t0, t1, Math.max(2, Math.floor((plotR - plotL) / 70)), offsetS),
    };
  }, [points, series, width, height, yDomain, yDomainRight, refLines, areas, gapS, hasRight, offsetS]);

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    if (!model || model.empty) return;
    const box = e.currentTarget.getBoundingClientRect();
    const scale = box.width > 0 ? (model.plotR - model.plotL) / box.width : 1;
    const px = model.plotL + (e.clientX - box.left) * scale;
    const t = model.t0 + ((px - model.plotL) / (model.plotR - model.plotL)) * (model.t1 - model.t0);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
    setHover(best);
  };

  if (points.length < 2) {
    return (
      <div className="hc-chart-empty" style={{ height }}>
        Not enough readings for a chart yet
      </div>
    );
  }

  const hp = hover !== null && hover < points.length ? points[hover] : null;

  return (
    <div ref={ref} style={{ position: "relative", height }}>
      {model && model.empty ? (
        <div className="hc-chart-empty" style={{ height }}>
          No values in this window
        </div>
      ) : null}
      {model && !model.empty ? (
        <svg className="hc-chart" width={width} height={height} role="img" aria-label={ariaLabel}>
          <defs>
            <clipPath id={clipId}>
              <rect x={model.plotL} y={model.plotT - 2} width={model.plotR - model.plotL} height={model.plotB - model.plotT + 4} />
            </clipPath>
          </defs>
          {bands.map((b) => {
            const top = model.yL(Math.min(Math.max(b.y2, model.y0), model.y1));
            const bottom = model.yL(Math.min(Math.max(b.y1, model.y0), model.y1));
            if (bottom - top <= 0) return null;
            return (
              <g key={`band-${b.y1}-${b.y2}`}>
                <rect x={model.plotL} y={top} width={model.plotR - model.plotL} height={bottom - top} fill={b.fill} fillOpacity={b.opacity ?? 0.1} />
                {b.label && bottom - top > 11 ? (
                  <text x={model.plotR - 4} y={top + 11} textAnchor="end" fill="var(--hc-text-dim)">
                    {b.label}
                  </text>
                ) : null}
              </g>
            );
          })}
          {model.yTicks.map((v) => (
            <g key={`y-${v}`}>
              <line
                x1={model.plotL}
                x2={model.plotR}
                y1={model.yL(v)}
                y2={model.yL(v)}
                stroke="var(--hc-border)"
                strokeDasharray="3 3"
              />
              <text x={model.plotL - 6} y={model.yL(v) + 4} textAnchor="end" fill="var(--hc-text-dim)">
                {v}
              </text>
            </g>
          ))}
          {model.rTicks.map((v) => (
            <text key={`r-${v}`} x={model.plotR + 6} y={model.yR(v) + 4} fill="var(--hc-text-dim)">
              {v}
            </text>
          ))}
          <line x1={model.plotL} x2={model.plotR} y1={model.plotB} y2={model.plotB} stroke="var(--hc-border-mid)" />
          {model.xTicks.map((t) => (
            <text key={`x-${t}`} x={model.x(t)} y={height - 5} textAnchor="middle" fill="var(--hc-text-dim)">
              {formatT(t)}
            </text>
          ))}
          {model.xTicks.map((t) => (
            <line key={`xt-${t}`} x1={model.x(t)} x2={model.x(t)} y1={model.plotB} y2={model.plotB + 3} stroke="var(--hc-border-mid)" />
          ))}
          <g clipPath={`url(#${clipId})`}>
            {model.areaPaths.map(({ a, d }) =>
              d ? <path key={a.key} d={d} fill={a.fill} fillOpacity={a.opacity ?? 0.18} stroke="none" /> : null,
            )}
            {model.paths.map(({ s, d }) => (
              <path
                key={s.key}
                d={d}
                fill="none"
                stroke={s.color}
                strokeWidth={s.width ?? 1.75}
                strokeDasharray={s.dashed ? "5 3" : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          </g>
          {refLines.map((l) => {
            if (l.y < model.y0 || l.y > model.y1) return null;
            const y = model.yL(l.y);
            return (
              <g key={`ref-${l.y}`}>
                <line x1={model.plotL} x2={model.plotR} y1={y} y2={y} stroke={l.color} strokeDasharray="4 3" />
                {l.label ? (
                  <text
                    x={model.plotL + 5}
                    y={l.above ? y - 4 : y + 12}
                    fill={l.color}
                    stroke="var(--hc-bg2)"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    {l.label}
                  </text>
                ) : null}
              </g>
            );
          })}
          {hp ? (
            <line
              x1={model.x(hp.t)}
              x2={model.x(hp.t)}
              y1={model.plotT}
              y2={model.plotB}
              stroke="var(--hc-border-strong)"
              strokeWidth={1}
            />
          ) : null}
          <rect
            x={model.plotL}
            y={model.plotT}
            width={Math.max(0, model.plotR - model.plotL)}
            height={Math.max(0, model.plotB - model.plotT)}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      ) : null}
      {hp && model && !model.empty ? (
        <div
          className="hc-chart-tip"
          style={{
            position: "absolute",
            top: 4,
            left: Math.min(Math.max(model.x(hp.t) + 8, 0), Math.max(0, width - 150)),
            pointerEvents: "none",
            background: "var(--hc-bg1)",
            border: "1px solid var(--hc-border-mid)",
            borderRadius: 4,
            boxShadow: "var(--hc-shadow-pop)",
            padding: "4px 8px",
            fontSize: 11,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
            zIndex: 2,
          }}
        >
          <div style={{ fontWeight: 600, color: "var(--hc-text-muted)" }}>{formatT(hp.t)}</div>
          {series.map((s) => {
            const v = s.get(hp);
            if (v === null) return null;
            return (
              <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />
                {s.name}: <strong>{v.toFixed(s.digits ?? 1)}</strong> {s.unit ?? ""}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export const TimeChart = memo(TimeChartInner) as typeof TimeChartInner;
