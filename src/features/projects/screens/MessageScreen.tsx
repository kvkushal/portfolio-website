"use client";

import { Fragment, useRef } from "react";
import { cn } from "@/lib/utils";
import { useLoop } from "../mini/loop";
import { easeOut, span } from "../mini/math";
import { formatWeights, SAMPLE_POSTINGS, scorePosting, VERDICT_BANDS, type Scored, type Verdict } from "../mini/scam-model";
import { ScreenSurface } from "./Surface";

/**
 * SCREEN_MESSAGE (1600 × 900): ScamShield on the pit wall. A sample job
 * message is read by the three layers, the weights for that message are
 * chosen by the project's rules (30/30/40 by default, 50/25/25 with two or
 * more critical flags, 25/50/25 when the domain score is above 70), the total
 * lands in a verdict band and is stamped. Four samples cycle, one per rule.
 */

const SAMPLES: readonly Scored[] = SAMPLE_POSTINGS.map(scorePosting);
const SECONDS = 8.5;

const LAYERS = [
  { name: "Heuristic scorer", detail: "50+ indicators" },
  { name: "Domain validator", detail: "visits the URLs" },
  { name: "LLM", detail: "via OpenRouter" },
] as const;

const TONE: Record<Verdict, { text: string; border: string; bar: string }> = {
  SAFE: { text: "text-p2", border: "border-p2", bar: "bg-p2/45" },
  SUSPICIOUS: { text: "text-p1", border: "border-p1", bar: "bg-p1/45" },
  SCAM: { text: "text-p0", border: "border-p0", bar: "bg-p0/45" },
};

function ruleLine(s: Scored): string {
  if (s.critical >= 2) return `${s.critical} critical flags, so the heuristics weigh most`;
  if (s.posting.scores[1] > 70) return "Domain score above 70, so the domain check weighs most";
  return "Default weights";
}

function Highlighted({ text, phrases }: { text: string; phrases: readonly string[] }) {
  if (!phrases.length) return <>{text}</>;
  const escaped = phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(${escaped.join("|")})`, "g"));
  return (
    <>
      {parts.map((part, i) =>
        phrases.includes(part) ? (
          <mark
            key={i}
            data-flag
            className="rounded-[3px] bg-transparent text-[#f2f3f4] underline decoration-transparent decoration-2 underline-offset-[6px] transition-[text-decoration-color] duration-300"
          >
            {part}
          </mark>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function MessageScreen({ active }: { active: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const panes = useRef<(HTMLDivElement | null)[]>([]);
  const shown = useRef(-1);

  const frame = (t: number) => {
    const n = Math.floor(t / SECONDS);
    const which = n % SAMPLES.length;
    const u = t - n * SECONDS;
    if (shown.current !== which) {
      shown.current = which;
      panes.current.forEach((p, i) => p?.toggleAttribute("hidden", i !== which));
    }
    const pane = panes.current[which];
    if (!pane) return;
    const sample = SAMPLES[which];
    pane.style.opacity = (span(u, 0, 0.45) * (1 - span(u, SECONDS - 0.5, SECONDS - 0.05))).toFixed(3);

    pane.querySelectorAll<HTMLElement>("[data-flag]").forEach((el, i) => {
      el.style.textDecorationColor = u > 1 + i * 0.25 ? "var(--color-signal)" : "transparent";
    });
    pane.querySelectorAll<HTMLElement>("[data-reason]").forEach((el, i) => {
      el.style.opacity = span(u, 1.1 + i * 0.25, 1.4 + i * 0.25).toFixed(3);
    });
    pane.querySelectorAll<HTMLElement>("[data-layer]").forEach((el, i) => {
      const p = easeOut(span(u, 1.2 + i * 0.5, 2.3 + i * 0.5));
      const bar = el.querySelector<HTMLElement>("[data-bar]");
      if (bar) bar.style.transform = `scaleX(${((sample.posting.scores[i] / 100) * p).toFixed(4)})`;
      const finding = el.querySelector<HTMLElement>("[data-finding]");
      if (finding) finding.style.opacity = span(u, 1.6 + i * 0.5, 2.0 + i * 0.5).toFixed(3);
    });
    const weights = pane.querySelector<HTMLElement>("[data-weights]");
    if (weights) weights.style.opacity = span(u, 3.2, 3.6).toFixed(3);
    const marker = pane.querySelector<HTMLElement>("[data-marker]");
    if (marker) marker.style.left = `${(sample.score * easeOut(span(u, 3.6, 4.6))).toFixed(2)}%`;
    const stamp = pane.querySelector<HTMLElement>("[data-stamp]");
    if (stamp) {
      const s = span(u, 4.6, 4.95);
      stamp.style.opacity = s.toFixed(3);
      stamp.style.transform = `rotate(-6deg) scale(${(1.35 - 0.35 * easeOut(s)).toFixed(3)})`;
    }
    const confidence = pane.querySelector<HTMLElement>("[data-confidence]");
    if (confidence) confidence.style.opacity = span(u, 5, 5.4).toFixed(3);
  };

  useLoop(root, frame, { active, stillAt: 6.5 });

  return (
    <ScreenSurface
      name="SCREEN_MESSAGE"
      label="ScamShield scoring a sample job message with three layers, weighting them and stamping a verdict."
      className="bg-[#0b0d10] font-sans text-[#eceded]"
    >
      <div ref={root} className="absolute inset-0 flex flex-col px-14 py-11">
        <header className="flex items-baseline justify-between border-b border-[#23272e] pb-6">
          <p className="text-[34px] leading-none font-semibold tracking-[-0.01em]">
            ScamShield <span className="font-normal text-[#9aa1a9]">· job scam detector for India</span>
          </p>
          <p className="font-mono text-[16px] tracking-[0.12em] text-[#5e656d] uppercase">Sample messages</p>
        </header>

        <div className="relative flex-1">
          {SAMPLES.map((s, si) => (
            <div
              key={s.posting.id}
              ref={(el) => void (panes.current[si] = el)}
              hidden={si !== 0}
              className="absolute inset-0 grid grid-cols-[600px_minmax(0,1fr)] gap-14 pt-9"
            >
              <section>
                <p className="font-mono text-[16px] tracking-[0.12em] text-[#5e656d] uppercase">{s.posting.channel}</p>
                <div className="mt-4 rounded-[14px] rounded-tl-[4px] border border-[#2a2f37] bg-[#14171c] px-8 py-7">
                  <p className="text-[29px] leading-[1.45] text-[#c9cdd2]">
                    <Highlighted text={s.posting.text} phrases={s.posting.flags.map((f) => f.phrase)} />
                  </p>
                </div>
                <ul className="mt-6 flex flex-wrap gap-2.5">
                  {s.posting.flags.map((f) => (
                    <li
                      key={f.phrase}
                      data-reason
                      className={cn(
                        "rounded-[4px] border px-3 py-1.5 font-mono text-[16px] opacity-0",
                        f.critical ? "border-p0/70 text-p0" : "border-[#343a43] text-[#9aa1a9]",
                      )}
                    >
                      {f.reason}
                      {f.critical ? " · critical" : ""}
                    </li>
                  ))}
                  {s.posting.flags.length === 0 ? (
                    <li data-reason className="rounded-[4px] border border-[#343a43] px-3 py-1.5 font-mono text-[16px] text-[#9aa1a9] opacity-0">
                      No scam indicators found
                    </li>
                  ) : null}
                </ul>
              </section>

              <section className="flex min-w-0 flex-col">
                <div className="space-y-6">
                  {LAYERS.map((layer, i) => (
                    <div key={layer.name} data-layer className="rounded-[6px] border border-[#23272e] bg-[#111317] px-7 py-5">
                      <div className="flex items-baseline justify-between gap-4">
                        <p className="text-[24px] leading-none font-medium">
                          {layer.name} <span className="text-[18px] font-normal text-[#5e656d]">{layer.detail}</span>
                        </p>
                        <p className="tabular font-mono text-[20px] text-[#9aa1a9]">× {Math.round(s.weights[i] * 100)}%</p>
                      </div>
                      <div className="mt-4 h-[6px] overflow-hidden rounded-full bg-[#23272e]">
                        <span data-bar className="block h-full w-full origin-left rounded-full bg-[#eceded]"
                          style={{ transform: "scaleX(0)" }} />
                      </div>
                      <p data-finding className="mt-3 truncate text-[18px] text-[#9aa1a9] opacity-0">
                        {i === 0
                          ? s.posting.flags.length
                            ? s.posting.flags.map((f) => f.reason).join(", ")
                            : "No indicators"
                          : i === 1
                            ? s.posting.domain
                            : s.posting.llm}
                      </p>
                    </div>
                  ))}
                </div>

                <p data-weights className="mt-6 font-mono text-[18px] text-[#9aa1a9] opacity-0">
                  {ruleLine(s)}: <span className="text-[#eceded]">{formatWeights(s.weights)}</span>
                </p>

                <div className="mt-auto grid grid-cols-[minmax(0,1fr)_auto] items-end gap-10">
                  <div>
                    <div className="grid grid-cols-[25fr_35fr_40fr] font-mono text-[15px] tracking-[0.12em] text-[#5e656d] uppercase">
                      {VERDICT_BANDS.map((b, i) => (
                        <span key={b.verdict} className={cn(i === 1 && "text-center", i === 2 && "text-right")}>
                          {b.verdict}
                        </span>
                      ))}
                    </div>
                    <div className="relative mt-2 h-[22px]">
                      <div className="absolute inset-x-0 top-[9px] flex h-[4px] gap-[3px]">
                        {VERDICT_BANDS.map((b) => (
                          <span
                            key={b.verdict}
                            className={cn("h-full rounded-full", TONE[b.verdict].bar)}
                            style={{ width: `${b.to - b.from + (b.from === 0 ? 0 : 1)}%` }}
                          />
                        ))}
                      </div>
                      <span data-marker className="absolute top-0 h-[22px] w-[3px] -translate-x-1/2 rounded-full bg-[#eceded]" style={{ left: "0%" }} />
                    </div>
                    <div className="tabular relative mt-2 h-5 font-mono text-[15px] text-[#5e656d]">
                      {[0, 25, 60, 100].map((v) => (
                        <span
                          key={v}
                          className={cn("absolute", v === 0 ? "left-0" : v === 100 ? "right-0" : "-translate-x-1/2")}
                          style={v === 0 || v === 100 ? undefined : { left: `${v}%` }}
                        >
                          {v}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      data-stamp
                      className={cn(
                        "inline-block rounded-[6px] border-[3px] px-5 py-2 font-mono text-[44px] leading-none font-semibold tracking-[0.12em] opacity-0",
                        TONE[s.verdict].text,
                        TONE[s.verdict].border,
                      )}
                    >
                      {s.verdict}
                    </span>
                    <p data-confidence className="mt-4 font-mono text-[17px] text-[#9aa1a9] opacity-0">
                      Confidence {s.confidence.toLowerCase()}
                    </p>
                  </div>
                </div>
              </section>
            </div>
          ))}
        </div>

        <footer className="mt-6 flex justify-between border-t border-[#23272e] pt-5 font-mono text-[15px] text-[#5e656d]">
          <span>Sample messages written for this site. Scoring rules from the ScamShield README.</span>
          <span>Confidence from the spread between layers: under 20 points high, under 40 medium</span>
        </footer>
      </div>
    </ScreenSurface>
  );
}
