"use client";

import { Fragment, useRef } from "react";
import { cn } from "@/lib/utils";
import { VizFrame } from "./Frame";
import { useLoop } from "./loop";
import { easeOut, span } from "./math";
import { formatWeights, SAMPLE_POSTINGS, scorePosting, VERDICT_BANDS, type Verdict } from "./scam-model";

/**
 * P4 ScamShield: a sample posting goes through the three layers, their scores
 * combine with the default 30/30/40 weights, and the total lands in one of the
 * verdict bands and is stamped. Two samples alternate: a work-from-home offer
 * that scores SCAM and a careers-page listing that scores SAFE.
 */

const SAMPLES = [SAMPLE_POSTINGS[0], SAMPLE_POSTINGS[3]].map(scorePosting);
const SAMPLE_SECONDS = 7;
const LAYERS = ["Heuristics", "Domain", "LLM"] as const;

const STAMP_TONE: Record<Verdict, string> = {
  SAFE: "text-p2 border-p2",
  SUSPICIOUS: "text-p1 border-p1",
  SCAM: "text-p0 border-p0",
};

function Highlighted({ text, phrases }: { text: string; phrases: readonly string[] }) {
  if (!phrases.length) return <>{text}</>;
  const pattern = new RegExp(`(${phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return (
    <>
      {text.split(pattern).map((part, i) =>
        phrases.includes(part) ? (
          <mark key={i} data-flag className="bg-transparent text-paper underline decoration-transparent decoration-1 underline-offset-[3px]">
            {part}
          </mark>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function ScamViz({ active, className }: { active?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const panes = useRef<(HTMLDivElement | null)[]>([]);
  const bars = useRef<(HTMLSpanElement | null)[][]>([]);
  const markers = useRef<(HTMLSpanElement | null)[]>([]);
  const stamps = useRef<(HTMLSpanElement | null)[]>([]);
  const shownSample = useRef(-1);

  const frame = (t: number) => {
    const n = Math.floor(t / SAMPLE_SECONDS);
    const which = n % SAMPLES.length;
    const u = t - n * SAMPLE_SECONDS;
    if (shownSample.current !== which) {
      shownSample.current = which;
      panes.current.forEach((pane, i) => pane?.toggleAttribute("hidden", i !== which));
    }
    const sample = SAMPLES[which];
    const pane = panes.current[which];
    if (!pane) return;

    const fade = span(u, 0, 0.4) * (1 - span(u, SAMPLE_SECONDS - 0.5, SAMPLE_SECONDS - 0.05));
    pane.style.opacity = fade.toFixed(3);

    const flagOn = u > 1.0;
    pane.querySelectorAll<HTMLElement>("[data-flag]").forEach((el) => {
      el.style.textDecorationColor = flagOn ? "var(--color-signal)" : "transparent";
    });

    sample.posting.scores.forEach((score, i) => {
      const p = easeOut(span(u, 0.7 + i * 0.4, 1.6 + i * 0.4));
      const el = bars.current[which]?.[i];
      if (el) el.style.transform = `scaleX(${((score / 100) * p).toFixed(4)})`;
    });

    const m = easeOut(span(u, 2.7, 3.6));
    const marker = markers.current[which];
    if (marker) marker.style.left = `${(sample.score * m).toFixed(2)}%`;

    const stamp = stamps.current[which];
    if (stamp) {
      const s = span(u, 3.6, 3.9);
      stamp.style.opacity = s.toFixed(3);
      stamp.style.transform = `rotate(-7deg) scale(${(1.3 - 0.3 * easeOut(s)).toFixed(3)})`;
    }
  };

  useLoop(root, frame, { active, stillAt: 5 });

  return (
    <VizFrame
      className={className}
      title="ScamShield · sample posting"
      tag="Sample"
      description="ScamShield scores a sample job message with three layers: heuristics, domain checks and an LLM, weighted 30, 30 and 40 percent. A work-from-home offer lands in the SCAM band; a careers-page listing lands in SAFE."
      footer={
        <>
          <span>Weights {formatWeights(SAMPLES[0].weights)}</span>
          <span>Confidence {SAMPLES[0].confidence.toLowerCase()}</span>
        </>
      }
    >
      <div ref={root} className="absolute inset-0">
        {SAMPLES.map((sample, si) => (
          <div
            key={sample.posting.id}
            ref={(el) => void (panes.current[si] = el)}
            hidden={si !== 0}
            className="absolute inset-0 flex flex-col justify-between gap-2.5 px-4 py-3"
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <p className="label text-ash">{sample.posting.channel}</p>
                <span
                  ref={(el) => void (stamps.current[si] = el)}
                  className={cn(
                    "rounded-xs border-[1.5px] px-1.5 py-px font-mono text-[clamp(12px,4.6cqi,17px)] leading-tight font-semibold tracking-[0.14em] opacity-0",
                    STAMP_TONE[sample.verdict],
                  )}
                  style={{ transform: "rotate(-7deg)" }}
                >
                  {sample.verdict}
                </span>
              </div>
              <p className="mt-1.5 line-clamp-3 font-mono text-[11.5px] leading-[1.45] text-mist">
                <Highlighted text={sample.posting.text} phrases={sample.posting.flags.map((f) => f.phrase)} />
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {LAYERS.map((layer, i) => (
                <div key={layer} className="min-w-0">
                  <span className="label block truncate text-mist">{layer}</span>
                  <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-rule">
                    <span
                      ref={(el) => {
                        bars.current[si] ??= [];
                        bars.current[si][i] = el;
                      }}
                      className="block h-full w-full origin-left bg-paper"
                      style={{ transform: "scaleX(0)" }}
                    />
                  </div>
                  <span className="tabular mt-1 block font-mono text-[11px] text-ash">
                    weight {Math.round(sample.weights[i] * 100)}%
                  </span>
                </div>
              ))}
            </div>

            <div>
              <div className="label mb-1.5 grid grid-cols-[25fr_35fr_40fr] text-ash">
                {VERDICT_BANDS.map((band, i) => (
                  <span key={band.verdict} className={cn("truncate", i === 1 && "text-center", i === 2 && "text-right")}>
                    {band.verdict.toLowerCase()}
                  </span>
                ))}
              </div>
              <div className="relative h-[10px]">
                <div className="absolute inset-x-0 top-1 flex h-[2px] gap-[2px]">
                  {VERDICT_BANDS.map((band) => (
                    <span
                      key={band.verdict}
                      className={cn(
                        "h-full",
                        band.verdict === "SAFE" ? "bg-p2/50" : band.verdict === "SUSPICIOUS" ? "bg-p1/50" : "bg-p0/50",
                      )}
                      style={{ width: `${band.to - band.from + (band.from === 0 ? 0 : 1)}%` }}
                    />
                  ))}
                </div>
                <span
                  ref={(el) => void (markers.current[si] = el)}
                  className="absolute top-0 h-[10px] w-[2px] -translate-x-1/2 bg-paper"
                  style={{ left: "0%" }}
                />
              </div>
              <div className="tabular relative mt-1 h-3 font-mono text-[11px] leading-none text-ash">
                {[0, 25, 60, 100].map((v) => (
                  <span
                    key={v}
                    className={cn("absolute top-0", v === 0 ? "left-0" : v === 100 ? "right-0" : "-translate-x-1/2")}
                    style={v === 0 || v === 100 ? undefined : { left: `${v}%` }}
                  >
                    {v}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </VizFrame>
  );
}
