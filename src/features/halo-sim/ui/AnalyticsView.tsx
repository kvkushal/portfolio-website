"use client";

import { memo, type ReactNode } from "react";
import {
  RESPONDER_IDS,
  TH,
  buildInsights,
  buildKpis,
  fmtDurationShort,
  type AnalyticsSnapshot,
  type MinuteDoc,
  type ResponderId,
} from "../engine";
import { Icon } from "./icons";
import { TimeChart, useElementWidth, type Area, type Band, type RefLine, type Series } from "./TimeChart";

/**
 * ANALYTICS tab (analytics/AnalyticsPanel.js), on the current simulated
 * session: KPI tiles from the session record, insights, and charts from the
 * one-minute summaries.
 */

type M = Series<MinuteDoc>;

const HR_SERIES: readonly M[] = [
  { key: "hr", name: "1-min average", color: "var(--hc-text-strong)", get: (m) => m.hrAvg, unit: "bpm", digits: 0, width: 2 },
];
const HR_AREA: readonly Area<MinuteDoc>[] = [
  { key: "range", lo: (m) => m.hrMin, hi: (m) => m.hrMax, fill: "var(--hc-gray-fill)", opacity: 0.18 },
];
const PSI_SERIES: readonly M[] = [
  { key: "psi", name: "PSI 1-min average", color: "var(--hc-text-strong)", get: (m) => m.psiAvg, digits: 1, width: 2 },
  { key: "psiMax", name: "PSI 1-min max", color: "var(--hc-gray-fill)", get: (m) => m.psiMax, digits: 1 },
];
const PSI_BANDS: readonly Band[] = [
  { y1: 0, y2: 3, fill: "transparent", label: "none/little" },
  { y1: 3, y2: 5, fill: "transparent", label: "low" },
  { y1: 5, y2: 7, fill: "var(--hc-amber-fill)", opacity: 0.1, label: "moderate" },
  { y1: 7, y2: 9, fill: "var(--hc-orange-fill)", opacity: 0.12, label: "high" },
  { y1: 9, y2: 10, fill: "var(--hc-red-fill)", opacity: 0.12, label: "very high" },
];
const CO_SERIES: readonly M[] = [
  { key: "co", name: "CO 1-min average", color: "var(--hc-orange-fill)", get: (m) => m.coAvg, unit: "ppm", digits: 0, width: 2 },
  { key: "coMax", name: "CO 1-min max", color: "#f0a77a", get: (m) => m.coMax, unit: "ppm", digits: 0 },
  { key: "twa", name: "15-min TWA", color: "var(--hc-blue-fill)", get: (m) => m.twa, unit: "ppm", digits: 0, width: 2 },
];
const CO_LINES: readonly RefLine[] = [
  { y: TH.CO_CRITICAL_PPM, label: `${TH.CO_CRITICAL_PPM} ppm (P0)`, color: "var(--hc-red)" },
  { y: TH.CO_WARNING_PPM, label: `${TH.CO_WARNING_PPM} ppm (P1)`, color: "var(--hc-amber)", above: true },
];
const HEAT_SERIES: readonly M[] = [
  { key: "heat", name: "heat index, 1-min average", color: "var(--hc-text-strong)", get: (m) => m.heatAvg, unit: "°C", digits: 1, width: 2 },
  { key: "heatMax", name: "heat index, 1-min max", color: "var(--hc-gray-fill)", get: (m) => m.heatMax, unit: "°C", digits: 1 },
];
const HEAT_BANDS: readonly Band[] = [
  { y1: TH.HEAT_CAUTION, y2: TH.HEAT_EXTREME_CAUTION, fill: "var(--hc-amber-fill)", opacity: 0.06, label: "caution" },
  { y1: TH.HEAT_EXTREME_CAUTION, y2: TH.HEAT_DANGER, fill: "var(--hc-amber-fill)", opacity: 0.12, label: "extreme caution" },
  { y1: TH.HEAT_DANGER, y2: TH.HEAT_EXTREME, fill: "var(--hc-orange-fill)", opacity: 0.14, label: "danger" },
];
const PSI_DOMAIN = [0, 10] as const;
const CO_DOMAIN = [0, "auto"] as const;
const HEAT_DOMAIN = [20, 45] as const;

/** Zone colours: z0 neutral, z1..z5 darker blue with effort (analytics/palette.js). */
const ZONE_FILL = ["#94a3b8", "#95b1f4", "#6690ef", "#2563eb", "#1e40af", "#1e3a8a"];

function zoneBands(hrMax: number): Band[] {
  const edges = [0, 50, 60, 70, 80, 90, 120].map((p) => (p * hrMax) / 100);
  return edges.slice(0, -1).map((lo, z) => ({
    y1: lo,
    y2: edges[z + 1],
    fill: "var(--hc-blue-fill)",
    opacity: 0.03 + z * 0.025,
    label: `Z${z}`,
  }));
}

function ZoneBars({ zonesS }: { zonesS: readonly number[] }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const mins = zonesS.map((s) => s / 60);
  const top = Math.max(1, ...mins);
  const step = top <= 4 ? 1 : top <= 8 ? 2 : top <= 20 ? 5 : 10;
  const max = Math.ceil(top / step) * step;
  const h = 170;
  const left = 26;
  const bottom = 20;
  const plotW = Math.max(0, width - left - 6);
  const bw = plotW / 6;
  const y = (v: number) => 8 + (1 - v / max) * (h - bottom - 8);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  return (
    <div ref={ref} style={{ height: h }}>
      {width > 0 ? (
        <svg className="hc-chart" width={width} height={h} role="img" aria-label={`Minutes per heart-rate zone: ${mins.map((m, z) => `Z${z} ${m.toFixed(1)}`).join(", ")}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={width - 6} y1={y(t)} y2={y(t)} stroke="var(--hc-border)" strokeDasharray={t ? "3 3" : undefined} />
              <text x={left - 6} y={y(t) + 4} textAnchor="end" fill="var(--hc-text-dim)">
                {t}
              </text>
            </g>
          ))}
          {mins.map((m, z) => {
            const x = left + bw * z + bw * 0.22;
            const w = bw * 0.56;
            return (
              <g key={z}>
                <rect x={x} y={y(m)} width={w} height={Math.max(0, y(0) - y(m))} rx={2} fill={ZONE_FILL[z]} />
                <text x={x + w / 2} y={y(m) - 4} textAnchor="middle" fill="var(--hc-text-muted)">
                  {m < 0.05 ? "0" : m.toFixed(1)}
                </text>
                <text x={x + w / 2} y={h - 5} textAnchor="middle" fill="var(--hc-text-muted)" fontWeight={600}>
                  Z{z}
                </text>
              </g>
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}

function ChartBox({ title, sub, legend, children }: { title: string; sub: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <div className="hc-card">
      <div>
        <h3 className="hc-an-card-title">{title}</h3>
        <div className="hc-an-card-sub">{sub}</div>
      </div>
      {legend ? <div className="hc-legend-line">{legend}</div> : null}
      {children}
    </div>
  );
}

const line = (color: string, label: string) => (
  <span key={label}>
    <span className="hc-legend-swatch" style={{ background: color }} />
    {label}
  </span>
);

function AnalyticsViewInner({
  id,
  data,
  onPick,
  formatHM,
}: {
  id: ResponderId;
  data: AnalyticsSnapshot | undefined;
  onPick: (id: ResponderId) => void;
  formatHM: (t: number) => string;
}) {
  const header = (
    <header className="hc-an-head">
      <h2 className="hc-an-title">
        <Icon name="barChart" size={18} />
        Performance and fitness <span>{id}</span>
      </h2>
      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
        <span className="hc-label">Responder</span>
        <div className="hc-seg" role="group" aria-label="Responder">
          {RESPONDER_IDS.map((rid) => (
            <button key={rid} type="button" aria-pressed={rid === id} onClick={() => onPick(rid)}>
              {rid}
            </button>
          ))}
        </div>
        <span className="hc-btn" aria-hidden="true" style={{ cursor: "default", color: "var(--hc-blue)", background: "var(--hc-blue-bg)", borderColor: "var(--hc-blue-fill)" }}>
          This session
        </span>
      </div>
    </header>
  );
  if (!data || data.minutes.length === 0) {
    return (
      <div className="hc-analytics">
        {header}
        <div className="hc-card">No minute data for this session yet.</div>
      </div>
    );
  }
  const { summary, minutes } = data;
  const kpis = buildKpis(summary, formatHM);
  const insights = buildInsights(summary, formatHM);
  const sub = `${formatHM(minutes[0].t)}–${formatHM(minutes[minutes.length - 1].t)} · ${minutes.length} min of data`;
  const hrBands = zoneBands(summary.hrMax);
  const hrDomain = [80, Math.max(200, Math.ceil((summary.hr.max ?? 0) / 20) * 20)] as const;
  return (
    <div className="hc-analytics">
      {header}
      <div className="hc-kpis">
        {kpis.map((k) => (
          <div key={k.id} className="hc-kpi">
            <span className="hc-kpi-label">{k.label}</span>
            {k.status ? (
              <span className="hc-kpi-status" data-level={k.status.level}>
                {k.status.text}
              </span>
            ) : null}
            <span className="hc-kpi-value">
              {k.value}
              {k.unit ? <span className="hc-kpi-unit">{k.unit}</span> : null}
            </span>
            {k.sub ? <span className="hc-kpi-sub">{k.sub}</span> : null}
          </div>
        ))}
      </div>
      {insights.length ? (
        <div className="hc-card">
          <div className="hc-card-title" style={{ textTransform: "none", letterSpacing: 0, fontSize: 15, color: "var(--hc-text-strong)" }}>
            <Icon name="lightbulb" size={16} />
            Insights
          </div>
          <ul className="hc-insights">
            {insights.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="hc-an-grid">
        <ChartBox
          title="Heart rate"
          sub={sub}
          legend={[
            line("var(--hc-text-strong)", "1-min average"),
            <span key="mm">
              <span className="hc-legend-box" style={{ background: "var(--hc-gray-fill)", opacity: 0.35 }} />
              min–max in the minute
            </span>,
            <span key="zone">
              <span className="hc-legend-box" style={{ background: "var(--hc-blue-fill)", opacity: 0.25 }} />
              HR zone (Z0–Z5)
            </span>,
          ]}
        >
          <TimeChart
            points={minutes}
            series={HR_SERIES}
            areas={HR_AREA}
            bands={hrBands}
            yDomain={hrDomain}
            formatT={formatHM}
            height={190}
            gapS={90}
            ariaLabel={`Heart rate per minute, ${sub}. Average ${summary.hr.avg ?? "--"} bpm, max ${summary.hr.max ?? "--"} bpm.`}
          />
        </ChartBox>
        <ChartBox title="Time in HR zones" sub={`Minutes per zone · HRmax ${Math.round(summary.hrMax)} bpm`}>
          <ZoneBars zonesS={summary.zonesS} />
        </ChartBox>
        <ChartBox title="Physiological strain" sub={sub} legend={[line("var(--hc-text-strong)", "PSI 1-min average"), line("var(--hc-gray-fill)", "PSI 1-min max")]}>
          <TimeChart
            points={minutes}
            series={PSI_SERIES}
            bands={PSI_BANDS}
            yDomain={PSI_DOMAIN}
            formatT={formatHM}
            height={190}
            gapS={90}
            ariaLabel={`Physiological strain index per minute, ${sub}. Peak ${summary.psi.max ?? "--"}.`}
          />
        </ChartBox>
        <ChartBox
          title="CO exposure"
          sub={`${sub} · dose ${Math.round(summary.co.doseppmMin)} ppm·min`}
          legend={[line("var(--hc-orange-fill)", "CO 1-min average"), line("#f0a77a", "CO 1-min max"), line("var(--hc-blue-fill)", "15-min TWA")]}
        >
          <TimeChart
            points={minutes}
            series={CO_SERIES}
            refLines={CO_LINES}
            yDomain={CO_DOMAIN}
            formatT={formatHM}
            height={190}
            gapS={90}
            ariaLabel={`CO per minute, ${sub}. Peak ${summary.co.max ?? "--"} ppm.`}
          />
        </ChartBox>
        <ChartBox
          title="Heat exposure"
          sub={`${sub} · ${fmtDurationShort(summary.heat.bandsS.danger + summary.heat.bandsS.extreme_danger)} at 39.4 °C or more`}
          legend={[line("var(--hc-text-strong)", "heat index, 1-min average"), line("var(--hc-gray-fill)", "heat index, 1-min max")]}
        >
          <TimeChart
            points={minutes}
            series={HEAT_SERIES}
            bands={HEAT_BANDS}
            yDomain={HEAT_DOMAIN}
            formatT={formatHM}
            height={190}
            gapS={90}
            ariaLabel={`Heat index per minute, ${sub}. Peak ${summary.heat.max ?? "--"} °C.`}
          />
        </ChartBox>
      </div>
    </div>
  );
}

export const AnalyticsView = memo(AnalyticsViewInner);
