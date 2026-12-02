"use client";

import { useRef } from "react";
import { VizFrame } from "./Frame";
import { useLoop } from "./loop";
import { easeOut, span } from "./math";

/**
 * P3 DetectAI: the API routes a check to its detectors and the ensemble
 * fills the app's confidence ring. Images go to the two image detectors and
 * text to the text detector, so each check lights only its own lanes. The
 * two results are the ones in the project's screenshots: an image at 67%
 * "Real image" with low confidence, and a text at 76% "AI-generated".
 */

const DETECTORS = [
  { id: "text", name: "chatgpt-detector-roberta", input: "text" },
  { id: "img-a", name: "AI-image-detector", input: "image" },
  { id: "img-b", name: "sdxl-detector", input: "image" },
] as const;

const CHECKS = [
  {
    input: "image",
    endpoint: "POST /analyze-image",
    fills: { text: 0, "img-a": 0.62, "img-b": 0.72 },
    percent: 67,
    verdict: "Real image",
    note: "Confidence low",
  },
  {
    input: "text",
    endpoint: "POST /analyze",
    fills: { text: 0.76, "img-a": 0, "img-b": 0 },
    percent: 76,
    verdict: "AI-generated",
    note: "Formulaic structure",
  },
] as const;

const CHECK_SECONDS = 5.4;
const RING_R = 42;
const RING_C = 2 * Math.PI * RING_R;

export function DetectViz({ active, className }: { active?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const bars = useRef<Record<string, HTMLSpanElement | null>>({});
  const lanes = useRef<Record<string, HTMLDivElement | null>>({});
  const ring = useRef<SVGCircleElement>(null);
  const percent = useRef<HTMLSpanElement>(null);
  const verdict = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLSpanElement>(null);
  const endpoint = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const last = useRef({ check: -1, pct: "" });

  const frame = (t: number) => {
    const n = Math.floor(t / CHECK_SECONDS);
    const check = CHECKS[n % CHECKS.length];
    const u = t - n * CHECK_SECONDS;
    if (last.current.check !== n % CHECKS.length) {
      last.current.check = n % CHECKS.length;
      if (input.current) input.current.textContent = check.input === "image" ? "Image" : "Text";
      if (endpoint.current) endpoint.current.textContent = check.endpoint;
      if (verdict.current) verdict.current.textContent = check.verdict;
      if (note.current) note.current.textContent = check.note;
      for (const d of DETECTORS) lanes.current[d.id]?.setAttribute("data-used", d.input === check.input ? "1" : "0");
    }

    DETECTORS.forEach((d, i) => {
      const used = d.input === check.input;
      const fill = used ? check.fills[d.id] * easeOut(span(u, 0.5 + i * 0.18, 1.6 + i * 0.18)) : 0;
      const el = bars.current[d.id];
      if (el) el.style.transform = `scaleX(${fill.toFixed(4)})`;
    });

    const ringP = easeOut(span(u, 1.9, 3.0));
    const pct = Math.round(check.percent * ringP);
    ring.current?.setAttribute("stroke-dashoffset", (RING_C * (1 - (check.percent / 100) * ringP)).toFixed(2));
    const pctText = `${pct}`;
    if (pctText !== last.current.pct && percent.current) percent.current.textContent = pctText;
    last.current.pct = pctText;
    const label = span(u, 2.8, 3.2);
    if (verdict.current) verdict.current.style.opacity = label.toFixed(3);
    if (note.current) note.current.style.opacity = label.toFixed(3);
    if (body.current) body.current.style.opacity = (1 - span(u, CHECK_SECONDS - 0.45, CHECK_SECONDS - 0.05)).toFixed(3);
  };

  useLoop(root, frame, { active, stillAt: 3.6 });

  return (
    <VizFrame
      className={className}
      title={
        <>
          DetectAI · <span ref={input}>Image</span> check
        </>
      }
      tag="From the app"
      description="DetectAI routes an image to its two image detectors and fills the confidence ring to 67%, Real image, confidence low; a text goes to the text detector and reads 76%, AI-generated."
      footer={
        <>
          <span ref={endpoint} className="normal-case tracking-normal">
            POST /analyze-image
          </span>
          <span>2 to 4 s per check</span>
        </>
      }
    >
      <div ref={root} className="absolute inset-0">
        <div ref={body} className="grid h-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4">
          <div className="flex flex-col gap-3">
            {DETECTORS.map((d) => (
              <div
                key={d.id}
                ref={(el) => void (lanes.current[d.id] = el)}
                data-used="1"
                className="group"
              >
                {/* An unused detector dims its text to mist and its bar to 35%, keeping the text readable. */}
                <div className="flex items-baseline justify-between gap-2 font-mono text-[11px] leading-tight">
                  <span className="truncate text-paper transition-colors duration-300 group-data-[used=0]:text-mist">{d.name}</span>
                  <span className="label shrink-0 text-ash">{d.input}</span>
                </div>
                <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-rule transition-opacity duration-300 group-data-[used=0]:opacity-35">
                  <span
                    ref={(el) => void (bars.current[d.id] = el)}
                    className="block h-full w-full origin-left bg-paper"
                    style={{ transform: "scaleX(0)" }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col items-center">
            <div className="relative grid aspect-square w-[clamp(84px,28cqi,132px)] place-items-center">
              <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90">
                <circle cx={50} cy={50} r={RING_R} fill="none" stroke="var(--color-rule)" strokeWidth={6} />
                <circle
                  ref={ring}
                  cx={50}
                  cy={50}
                  r={RING_R}
                  fill="none"
                  stroke="var(--color-signal)"
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeDasharray={RING_C.toFixed(2)}
                  strokeDashoffset={RING_C.toFixed(2)}
                />
              </svg>
              <span className="tabular font-mono text-[clamp(18px,7cqi,28px)] leading-none font-light">
                <span ref={percent}>0</span>%
              </span>
            </div>
            <span ref={verdict} className="mt-2 block font-mono text-[11px] leading-tight text-paper opacity-0">
              Real image
            </span>
            <span ref={note} className="block font-mono text-[11px] leading-tight text-mist opacity-0">
              Confidence low
            </span>
          </div>
        </div>
      </div>
    </VizFrame>
  );
}
