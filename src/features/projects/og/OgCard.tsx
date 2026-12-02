import type { Project } from "@/content/types";

/**
 * The share card for a project page, rendered by next/og (Satori). Satori
 * supports flexbox and inline styles only, so this is plain JSX with style
 * objects. Dark site palette, P-number, title, kicker and the one-liner, and a
 * telemetry trace along the bottom.
 */

export const OG_SIZE = { width: 1200, height: 630 } as const;

const C = {
  night: "#0a0b0d",
  rule: "#23272e",
  ruleStrong: "#343a43",
  paper: "#ecedee",
  mist: "#9aa1a9",
  ash: "#5e656d",
  signal: "#ff5a1f",
} as const;

/** A fixed, hand-made trace: flat, a pulse, flat. */
const TRACE =
  "M0 40 L520 40 L548 40 L560 12 L572 66 L584 28 L594 46 L606 40 L1000 40 L1012 32 L1020 48 L1030 40 L1104 40";

export function OgCard({ project, total }: { project: Project; total: number }) {
  const long = project.title.length > 12;
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: C.night,
        color: C.paper,
        padding: "56px 64px 44px",
        fontFamily: "Geist",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 20, letterSpacing: 3, color: C.mist }}>
          KUSHAL KV · CASE STUDY
        </div>
        <div style={{ display: "flex", fontFamily: "Geist Mono", fontSize: 20, letterSpacing: 3, color: C.ash }}>
          {`P${project.p} / ${String(total).padStart(2, "0")}`}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", marginTop: 64 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div
            style={{
              display: "flex",
              fontFamily: "Geist Mono",
              fontSize: 22,
              color: C.signal,
              border: `2px solid ${C.signal}`,
              borderRadius: 3,
              padding: "4px 10px",
            }}
          >
            {`P${project.p}`}
          </div>
          <div style={{ display: "flex", marginLeft: 20, fontFamily: "Geist Mono", fontSize: 22, letterSpacing: 3, color: C.mist }}>
            {project.kicker.toUpperCase()}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 26,
            fontSize: long ? 84 : 112,
            lineHeight: 0.95,
            letterSpacing: long ? -3 : -4,
            fontWeight: 600,
          }}
        >
          {project.title}
        </div>
        <div style={{ display: "flex", marginTop: 28, maxWidth: 1040, fontSize: 28, lineHeight: 1.38, color: "#c9cdd2" }}>
          {project.oneLiner}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
        <svg width="1072" height="80" viewBox="0 0 1104 80" style={{ display: "flex" }}>
          <path d={TRACE} fill="none" stroke={C.ruleStrong} strokeWidth="2" />
          <circle cx="1104" cy="40" r="5" fill={C.signal} />
        </svg>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 12,
            fontFamily: "Geist Mono",
            fontSize: 18,
            color: C.ash,
            letterSpacing: 1,
          }}
        >
          <div style={{ display: "flex" }}>{`kushalkv.vercel.app/work/${project.slug}`}</div>
        </div>
      </div>
    </div>
  );
}
