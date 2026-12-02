"use client";

import { useRef } from "react";
import { useLoop } from "../mini/loop";
import { easeOut, span } from "../mini/math";
import { ScreenSurface } from "./Surface";

/**
 * SCREEN_PHONE (390 × 844): the DetectAI app on the phone in the stand. It
 * keeps the app's own dark Material look (lavender accent, Image and Text
 * tabs, the result ring, bottom navigation) from the project's screenshots.
 * An image check runs to 67% "Real Image" with low confidence, then a text
 * check to 76% "AI-Generated", as in those screenshots.
 */

const ACCENT = "#aab4ff";
const CYCLE = 9;
const RING_R = 82;
const RING_C = 2 * Math.PI * RING_R;

const IMAGE_CHECKS = [
  { title: "No camera metadata", body: "Missing the EXIF data that photos from cameras and phones carry." },
  { title: "Unusual dimensions", body: "Non-standard dimensions, typical of real camera sensors." },
  { title: "Low resolution", body: "Low resolution, common in AI-generated images." },
  { title: "Uncertain", body: "Modern AI images can look real. Consider other evidence." },
] as const;

/** The first sentence of the paragraph checked in the project's screenshots. */
const TEXT_QUOTE =
  '"Bengaluru, historically known as Bangalore, has a past that blends ancient roots with rapid modern change."';

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-[26px] w-[26px]" aria-hidden="true">
      <circle cx="12" cy="12" r="4.2" fill="none" stroke="#f2f2f2" strokeWidth="1.8" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return (
          <line
            key={i}
            x1={12 + Math.cos(a) * 7}
            y1={12 + Math.sin(a) * 7}
            x2={12 + Math.cos(a) * 9.6}
            y2={12 + Math.sin(a) * 9.6}
            stroke="#f2f2f2"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}

function NavIcon({ kind }: { kind: "detect" | "history" | "profile" }) {
  const common = { fill: "none", stroke: "#e6e6e6", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" className="h-[24px] w-[24px]" aria-hidden="true">
      {kind === "detect" ? (
        <>
          <path d="M4 11.5 12 5l8 6.5V20H4z" {...common} />
          <rect x="10" y="14" width="4" height="4" rx="0.6" {...common} />
        </>
      ) : kind === "history" ? (
        <>
          <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" {...common} />
          <path d="M4 4.5v3h3" {...common} />
          <path d="M12 8v4.3l3 1.8" {...common} />
        </>
      ) : (
        <>
          <circle cx="12" cy="8.5" r="3.6" {...common} />
          <path d="M5 20c.8-3.6 3.6-5.6 7-5.6s6.2 2 7 5.6" {...common} />
        </>
      )}
    </svg>
  );
}

export function PhoneScreen({ active }: { active: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<{ image: HTMLSpanElement | null; text: HTMLSpanElement | null }>({ image: null, text: null });
  const views = useRef<{ image: HTMLDivElement | null; text: HTMLDivElement | null }>({ image: null, text: null });
  const shown = useRef<"image" | "text" | null>(null);

  const frame = (time: number) => {
    const n = Math.floor(time / CYCLE);
    const mode = n % 2 === 0 ? "image" : "text";
    const u = time - n * CYCLE;
    if (shown.current !== mode) {
      shown.current = mode;
      for (const key of ["image", "text"] as const) {
        views.current[key]?.toggleAttribute("hidden", key !== mode);
        tabs.current[key]?.setAttribute("data-on", key === mode ? "1" : "0");
      }
    }
    const view = views.current[mode];
    if (!view) return;
    view.style.opacity = (span(u, 0, 0.35) * (1 - span(u, CYCLE - 0.4, CYCLE - 0.05))).toFixed(3);
    const input = view.querySelector<HTMLElement>("[data-input]");
    const analyzing = view.querySelector<HTMLElement>("[data-analyzing]");
    const result = view.querySelector<HTMLElement>("[data-result]");
    const showResult = u > 2.4;
    input?.toggleAttribute("hidden", showResult);
    result?.toggleAttribute("hidden", !showResult);
    if (analyzing) {
      analyzing.style.opacity = u > 1.0 && u < 2.4 ? "1" : "0";
      const bar = analyzing.querySelector<HTMLElement>("[data-progress]");
      if (bar) bar.style.transform = `translateX(${(((u * 1.6) % 1) * 260 - 120).toFixed(1)}px)`;
    }
    if (showResult && result) {
      const target = Number(result.dataset.percent ?? "0");
      const p = easeOut(span(u, 2.5, 3.7));
      const ring = result.querySelector<SVGCircleElement>("[data-ring]");
      ring?.setAttribute("stroke-dashoffset", (RING_C * (1 - (target / 100) * p)).toFixed(2));
      const num = result.querySelector<HTMLElement>("[data-num]");
      if (num) num.textContent = `${Math.round(target * p)}%`;
      result.querySelectorAll<HTMLElement>("[data-item]").forEach((el, i) => {
        el.style.opacity = span(u, 3.5 + i * 0.25, 3.9 + i * 0.25).toFixed(3);
      });
    }
  };

  useLoop(root, frame, { active, stillAt: 6.5 });

  const ringFor = (percent: number, label: string) => (
    <div className="flex flex-col items-center pt-8">
      <div className="relative grid h-[200px] w-[200px] place-items-center">
        <svg viewBox="0 0 200 200" className="absolute inset-0 -rotate-90">
          <circle cx={100} cy={100} r={RING_R} fill="none" stroke="#e0e0e0" strokeWidth={14} />
          <circle
            data-ring
            cx={100}
            cy={100}
            r={RING_R}
            fill="none"
            stroke={ACCENT}
            strokeWidth={14}
            strokeLinecap="round"
            strokeDasharray={`${RING_C.toFixed(2)}`}
            strokeDashoffset={(RING_C * (1 - percent / 100)).toFixed(2)}
          />
        </svg>
        <span data-num className="tabular text-[42px] font-light text-[#e8e8e8]">
          {percent}%
        </span>
      </div>
      <p className="mt-5 text-[20px] font-medium text-[#f0f0f0]">{label}</p>
    </div>
  );

  return (
    <ScreenSurface
      name="SCREEN_PHONE"
      label="DetectAI app on a phone: an image check reads 67 percent, Real Image, low confidence; a text check reads 76 percent, AI-Generated."
      className="flex flex-col bg-[#121212] font-sans text-[#e8e8e8]"
    >
      <div ref={root} className="flex h-full flex-col">
        <div className="flex items-center justify-between px-6 pt-12 pb-4">
          <span className="text-[24px] text-[#f2f2f2]">DetectAI</span>
          <SunIcon />
        </div>
        <div className="grid grid-cols-2 border-b border-[#2c2c2c] text-[17px] font-medium">
          {(["image", "text"] as const).map((key) => (
            <span
              key={key}
              ref={(el) => void (tabs.current[key] = el)}
              data-on={key === "image" ? "1" : "0"}
              className="relative pt-2 pb-3 text-center text-[#bdbdbd] data-[on=1]:text-[#aab4ff] data-[on=1]:after:absolute data-[on=1]:after:inset-x-[38%] data-[on=1]:after:bottom-0 data-[on=1]:after:h-[3px] data-[on=1]:after:rounded-t-full data-[on=1]:after:bg-[#aab4ff]"
            >
              {key === "image" ? "Image" : "Text"}
            </span>
          ))}
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          <div ref={(el) => void (views.current.image = el)} className="absolute inset-0 px-6">
            <div data-input hidden className="pt-8">
              <div className="grid aspect-[4/3] place-items-center rounded-[14px] border border-[#2e2e2e] bg-[#1c1c1c]">
                <svg viewBox="0 0 48 48" className="h-14 w-14" aria-hidden="true">
                  <rect x="6" y="10" width="36" height="28" rx="3" fill="none" stroke="#8a8a8a" strokeWidth="2" />
                  <circle cx="17" cy="20" r="3.4" fill="none" stroke="#8a8a8a" strokeWidth="2" />
                  <path d="M9 34l10-9 7 6 5-4 8 7" fill="none" stroke="#8a8a8a" strokeWidth="2" strokeLinejoin="round" />
                </svg>
              </div>
              <p className="mt-3 text-[15px] text-[#9e9e9e]">photo.jpg · JPG, PNG or WebP up to 10 MB</p>
              <div className="mt-6 rounded-full bg-[#aab4ff] py-3.5 text-center text-[17px] font-semibold text-[#1b1d33]">Detect</div>
            </div>
            <div data-analyzing className="absolute inset-x-6 top-[330px] opacity-0">
              <p className="text-center text-[16px] text-[#bdbdbd]">Analyzing…</p>
              <div className="mt-3 h-[4px] overflow-hidden rounded-full bg-[#2c2c2c]">
                <span data-progress className="block h-full w-[120px] rounded-full bg-[#aab4ff]" />
              </div>
            </div>
            <div data-result data-percent="67">
              {ringFor(67, "Real Image")}
              <div className="mt-6 rounded-[14px] border border-[#3a3a3a] bg-[#1e1e1e] px-5 py-4 text-[15px] leading-snug">
                <p className="text-[#e0e0e0]">Analysis:</p>
                <ol className="mt-3 space-y-3">
                  {IMAGE_CHECKS.map((c, i) => (
                    <li key={c.title} data-item>
                      <p className="text-[#f0f0f0]">
                        {i + 1}. {c.title}
                      </p>
                      <p className="pl-4 text-[#bdbdbd]">{c.body}</p>
                    </li>
                  ))}
                </ol>
                <p data-item className="mt-4 text-[#e0e0e0]">
                  Overall Confidence: Low
                </p>
              </div>
            </div>
          </div>

          <div ref={(el) => void (views.current.text = el)} hidden className="absolute inset-0 px-6">
            <div data-input hidden className="pt-8">
              <div className="rounded-[14px] border border-[#2e2e2e] bg-[#1c1c1c] p-4 text-[16px] leading-relaxed text-[#cfcfcf]">
                Bengaluru, historically known as Bangalore, has a past that blends ancient roots with rapid modern change.
              </div>
              <div className="mt-6 rounded-full bg-[#aab4ff] py-3.5 text-center text-[17px] font-semibold text-[#1b1d33]">Detect</div>
            </div>
            <div data-analyzing className="absolute inset-x-6 top-[330px] opacity-0">
              <p className="text-center text-[16px] text-[#bdbdbd]">Analyzing…</p>
              <div className="mt-3 h-[4px] overflow-hidden rounded-full bg-[#2c2c2c]">
                <span data-progress className="block h-full w-[120px] rounded-full bg-[#aab4ff]" />
              </div>
            </div>
            <div data-result data-percent="76">
              {ringFor(76, "AI-Generated")}
              <div className="mt-6 rounded-[14px] border border-[#3a3a3a] bg-[#1e1e1e] px-5 py-4 text-[15px] leading-snug">
                <p className="text-[#e0e0e0]">Reasons:</p>
                <p data-item className="mt-3 text-[#f0f0f0]">
                  1. {TEXT_QUOTE}
                </p>
                <p data-item className="mt-2 pl-4 text-[#bdbdbd]">Formulaic structure.</p>
              </div>
            </div>
          </div>
        </div>

        <nav className="grid grid-cols-3 bg-[#1b1b1b] pt-3 pb-6 text-[14px]">
          {(
            [
              ["detect", "Detect"],
              ["history", "History"],
              ["profile", "Profile"],
            ] as const
          ).map(([kind, label]) => (
            <span key={kind} className="flex flex-col items-center gap-1">
              <span className={kind === "detect" ? "rounded-full bg-[#3a3550] px-5 py-1" : "px-5 py-1"}>
                <NavIcon kind={kind} />
              </span>
              <span className={kind === "detect" ? "font-semibold text-[#f0f0f0]" : "text-[#bdbdbd]"}>{label}</span>
            </span>
          ))}
        </nav>
      </div>
    </ScreenSurface>
  );
}
