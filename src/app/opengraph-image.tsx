import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { profile } from "@/content/profile";
import { SITE_URL } from "@/lib/utils";

/**
 * Share card for the home page: the name, the role and where Kushal has
 * interned, on the site's night background. Fonts are small OFL subsets kept
 * in src/features/home/og/fonts (Satori needs TTF or OTF).
 */

export const alt = `${profile.name}, ${profile.role}. ${profile.credentials}, ${profile.location}.`;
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
          PORTFOLIO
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

      {/* The role, then where he has interned */}
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontWeight: 500, fontSize: 46, letterSpacing: -1 }}>{profile.role}</div>
        <div style={{ display: "flex", fontSize: 26, color: MIST, marginTop: 16 }}>
          {`${profile.credentials} · ${profile.location}`}
        </div>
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
