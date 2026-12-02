import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { profile } from "@/content/profile";
import { SITE_URL } from "@/lib/utils";

/**
 * Share card for the home page: the name, the role and the hero's timing strip
 * (three real numbers), on the site's night background. Fonts are small OFL
 * subsets kept in src/features/home/og/fonts (Satori needs TTF or OTF).
 */

export const alt = `${profile.name}, ${profile.role}. ${profile.heroStats
  .map((s) => `${s.label}: ${s.value}${s.unit ? ` ${s.unit}` : ""}`)
  .join("; ")}.`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const fontDir = join(process.cwd(), "src/features/home/og/fonts");
const [serif, sans, sansMedium, mono] = await Promise.all(
  ["instrument-serif-italic.ttf", "geist-regular.ttf", "geist-medium.ttf", "geist-mono.ttf"].map((file) =>
    readFile(join(fontDir, file)),
  ),
);

const NIGHT = "#0a0b0d";
const PAPER = "#ecedee";
const MIST = "#9aa1a9";
const ASH = "#80868d";
const RULE = "#23272e";
const SIGNAL = "#ff5a1f";

export default function OpengraphImage() {
  const host = new URL(SITE_URL).host;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: NIGHT,
        color: PAPER,
        padding: "64px 72px 56px",
        fontFamily: "Geist",
      }}
    >
      {/* Label row */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontFamily: "Geist Mono",
          fontSize: 19,
          letterSpacing: 2.6,
          color: MIST,
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ width: 10, height: 10, background: SIGNAL, marginRight: 16 }} />
          {`${profile.role} · ${profile.location}`.toUpperCase()}
        </div>
        <div style={{ display: "flex", color: ASH }}>{host.toUpperCase()}</div>
      </div>

      {/* The name over a timing line */}
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontFamily: "Instrument Serif", fontStyle: "italic", fontSize: 210, lineHeight: 0.95, letterSpacing: -4 }}>
          {profile.name}
        </div>
        <div style={{ display: "flex", height: 2, background: RULE, marginTop: 36 }}>
          <div style={{ width: 210, height: 2, background: SIGNAL }} />
        </div>
      </div>

      {/* Timing strip */}
      <div style={{ display: "flex" }}>
        {profile.heroStats.map((s, i) => (
          <div
            key={s.label}
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              paddingLeft: i === 0 ? 0 : 28,
              borderLeft: i === 0 ? "none" : `2px solid ${RULE}`,
            }}
          >
            <div style={{ fontFamily: "Geist Mono", fontSize: 16, letterSpacing: 2, color: ASH }}>
              {s.label.toUpperCase()}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", marginTop: 12 }}>
              <div style={{ fontWeight: 500, fontSize: 52, letterSpacing: -1.5 }}>{s.value}</div>
              {s.unit ? (
                <div style={{ fontFamily: "Geist Mono", fontSize: 18, color: MIST, marginLeft: 12 }}>
                  {s.unit.toUpperCase()}
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Instrument Serif", data: serif, style: "italic", weight: 400 },
        { name: "Geist", data: sans, style: "normal", weight: 400 },
        { name: "Geist", data: sansMedium, style: "normal", weight: 500 },
        { name: "Geist Mono", data: mono, style: "normal", weight: 400 },
      ],
    },
  );
}
