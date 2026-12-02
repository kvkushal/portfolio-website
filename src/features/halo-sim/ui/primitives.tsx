import type { ReactNode } from "react";
import type { Severity } from "../engine";
import { SEVERITY_NAME, hueVar, type Status, type Tone, type Value, toneText } from "./format";
import { Icon, type IconName } from "./icons";

/** Small building blocks of the dashboard (components/ui.js). Device text is always passed as children. */

export function Panel({
  title,
  icon,
  meta,
  className,
  bodyClassName = "hc-panel-body",
  children,
}: {
  title: string;
  icon?: IconName;
  meta?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <section className={`hc-panel ${className ?? ""}`} aria-label={title}>
      <header className="hc-panel-head">
        <h2 className="hc-panel-title">
          {icon ? <Icon name={icon} size={14} /> : null}
          {title}
        </h2>
        {meta ? <div className="hc-panel-meta">{meta}</div> : null}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function Card({
  title,
  icon,
  meta,
  children,
}: {
  title?: string;
  icon?: IconName;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="hc-card">
      {title || meta ? (
        <div className="hc-card-head">
          <span className="hc-card-title">
            {icon ? <Icon name={icon} size={14} /> : null}
            {title}
          </span>
          {meta ? <span className="hc-card-meta">{meta}</span> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function Row({ label, value, note, color }: { label: string; value: ReactNode; note?: string | null; color?: string }) {
  return (
    <div className="hc-row">
      <span className="hc-row-label">{label}</span>
      <span className="hc-row-value" style={color ? { color } : undefined}>
        {value}
        {note ? <span className="hc-row-note">{note}</span> : null}
      </span>
    </div>
  );
}

export function Badge({ hue, border, children }: { hue: string; border?: string; children: ReactNode }) {
  return (
    <span
      className="hc-badge"
      style={{ color: hueVar(hue, ""), background: hueVar(hue, "-bg"), borderColor: border ?? hueVar(hue, "-fill") }}
    >
      {children}
    </span>
  );
}

export function SevChip({ priority }: { priority: Severity }) {
  return (
    <span className="hc-sev" data-p={priority}>
      P{priority}
    </span>
  );
}

/** A lost link keeps the last priority visible next to the LINK LOST badge. */
export function StatusBadge({ st, age }: { st: Status; age?: string | null }) {
  if (!st.lost) return <Badge hue={st.hue}>{st.label}</Badge>;
  const last = SEVERITY_NAME[st.priority];
  const lastHue = st.priority === 0 ? "red" : st.priority === 1 ? "amber" : "green";
  return (
    <span className="hc-rc-status">
      <Badge hue="gray" border={hueVar(lastHue, "-fill")}>
        LINK LOST{age ? ` · ${age}` : ""}
      </Badge>
      <span className="hc-rc-last" style={{ color: hueVar(lastHue, "") }}>
        last: {last}
      </span>
    </span>
  );
}

/** Value tile in the responder card: label, number with unit, and a note for sentinels. */
export function Tile({ label, v, unit, tone, title }: { label: string; v: Value; unit?: string; tone?: Tone; title?: string }) {
  const note = v.state === "cal" ? null : v.note;
  const color = v.value === null ? "var(--hc-text-dim)" : tone && tone.level > 0 ? toneText(tone) : "var(--hc-text-strong)";
  return (
    <div title={title}>
      <div className="hc-tile-label">{label}</div>
      <div className="hc-tile-value">
        <span className="hc-tile-num" style={{ color }}>
          {v.text}
        </span>
        {v.value !== null && unit ? <span className="hc-tile-unit">{unit}</span> : null}
      </div>
      {note ? (
        <div className="hc-tile-note" style={v.state === "warming" ? { color: "var(--hc-amber)" } : undefined}>
          {note}
        </div>
      ) : null}
    </div>
  );
}

/** Bigger value block for the detail tabs. */
export function Stat({
  label,
  v,
  unit,
  tone,
  big,
  extra,
}: {
  label: string;
  v: Value;
  unit?: string;
  tone?: Tone | null;
  big?: boolean;
  extra?: ReactNode;
}) {
  const color = v.value === null ? "var(--hc-text-dim)" : tone ? toneText(tone) : "var(--hc-text-strong)";
  const note = v.note ?? (tone ? tone.label : null);
  let noteColor = "var(--hc-text-muted)";
  if (v.note) noteColor = v.state === "warming" ? "var(--hc-amber)" : "var(--hc-text-dim)";
  else if (tone && tone.level > 0) noteColor = toneText(tone);
  return (
    <div className="hc-stat">
      <span className="hc-label">{label}</span>
      <span className="hc-stat-num" data-big={big ? "true" : undefined} style={{ color }}>
        {v.text}
        {v.value !== null && unit ? <span className="hc-stat-unit">{unit}</span> : null}
      </span>
      {note ? (
        <span className="hc-stat-note" style={{ color: noteColor }}>
          {note}
        </span>
      ) : null}
      {extra}
    </div>
  );
}

export function Banner({
  tone,
  icon,
  live,
  children,
}: {
  tone: "p0" | "p1" | "info";
  icon?: IconName;
  live?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="hc-banner" data-tone={tone} data-live={live ? "true" : undefined}>
      {icon ? <Icon name={icon} size={16} /> : null}
      <span>{children}</span>
    </div>
  );
}

export function Flag({ state, children }: { state: "ok" | "off" | "warn" | "unknown"; children: ReactNode }) {
  return (
    <span className="hc-flag" data-state={state}>
      {children}
    </span>
  );
}

export interface GaugeZone {
  to: number;
  fill: string;
}

/** Horizontal gauge with coloured zones; the bar takes the colour of the zone its value is in. */
export function BandGauge({
  value,
  max,
  zones,
  ticks,
  label,
  fill,
}: {
  value: number | null;
  max: number;
  zones: readonly GaugeZone[];
  ticks: readonly number[];
  label: string;
  fill?: string;
}) {
  const v = value === null ? 0 : Math.min(Math.max(value, 0), max);
  const zone = value === null ? undefined : zones.find((z) => value <= z.to);
  const valueFill = fill ?? zone?.fill ?? zones[zones.length - 1]?.fill ?? "var(--hc-gray-fill)";
  const segments = zones.map((z, i) => {
    const start = i === 0 ? 0 : Math.min(zones[i - 1].to, max);
    return { to: z.to, fill: z.fill, width: ((Math.min(z.to, max) - start) / max) * 100 };
  });
  return (
    <div className="hc-gauge" role="img" aria-label={label}>
      <div className="hc-gauge-track">
        {segments.map((z) => (
          <div key={z.to} className="hc-gauge-zone" style={{ width: `${Math.max(0, z.width)}%`, background: z.fill }} />
        ))}
        {value !== null ? <div className="hc-gauge-fill" style={{ width: `${(v / max) * 100}%`, background: valueFill }} /> : null}
      </div>
      <div className="hc-gauge-ticks" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} style={{ left: `${(t / max) * 100}%` }}>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title?: string; children?: ReactNode }) {
  return (
    <div className="hc-empty">
      {title ? <div style={{ fontWeight: 600, color: "var(--hc-text-muted)" }}>{title}</div> : null}
      {children ? <div>{children}</div> : null}
    </div>
  );
}
