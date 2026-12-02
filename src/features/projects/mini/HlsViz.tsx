"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";
import { StatusChip, VizFrame } from "./Frame";
import { pollAt, simClock, type StreamProfile } from "./hls-model";
import { useLoop } from "./loop";
import { span } from "./math";

/**
 * P6 HLS Monitor: each poll reads the playlist's media sequence. While it
 * advances the stream is healthy; when it stops for three polls the playlist
 * is stale, the score takes its penalty at once, and after the sequence moves
 * again the penalty decays. One simulated poll per second stands for 7 s.
 */

const PROFILE: StreamProfile = { start: 48210, offset: 0, healthy: false };
const POLL_VISUAL = 1;
const HISTORY = 16;

export function HlsViz({ active, className }: { active?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const seq = useRef<HTMLSpanElement>(null);
  const seqNote = useRef<HTMLSpanElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  const health = useRef<HTMLSpanElement>(null);
  const chipOk = useRef<HTMLSpanElement>(null);
  const chipStale = useRef<HTMLSpanElement>(null);
  const line = useRef<SVGPolylineElement>(null);
  const staleBars = useRef<(SVGRectElement | null)[]>([]);
  const lastPoll = useRef(-1);

  const frame = (t: number) => {
    const k = Math.floor(t / POLL_VISUAL);
    const within = t - k * POLL_VISUAL;
    const poll = pollAt(k, PROFILE);
    if (seq.current) {
      const flash = poll.advanced > 0 ? 1 - span(within, 0.05, 0.5) : 0;
      seq.current.style.color = poll.stale ? "var(--color-p1)" : flash > 0.02 ? "var(--color-signal)" : "var(--color-paper)";
    }
    if (k === lastPoll.current) return;
    lastPoll.current = k;

    if (seq.current) seq.current.textContent = String(poll.sequence);
    if (seqNote.current) seqNote.current.textContent = poll.stale ? "no change" : `+${poll.advanced}`;
    if (clock.current) clock.current.textContent = simClock(k);
    if (health.current) {
      health.current.textContent = String(poll.health);
      health.current.style.color = poll.health < 70 ? "var(--color-p1)" : "var(--color-paper)";
    }
    chipOk.current?.toggleAttribute("hidden", poll.stale);
    chipStale.current?.toggleAttribute("hidden", !poll.stale);

    const points: string[] = [];
    for (let i = 0; i < HISTORY; i++) {
      const idx = k - (HISTORY - 1 - i);
      const p = idx >= 0 ? pollAt(idx, PROFILE) : null;
      const x = (i / (HISTORY - 1)) * 100;
      const y = p ? 4 + (1 - p.health / 100) * 52 : 4;
      points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
      const bar = staleBars.current[i];
      if (bar) bar.setAttribute("opacity", p?.stale ? "1" : "0");
    }
    line.current?.setAttribute("points", points.join(" "));
  };

  useLoop(root, frame, { active, stillAt: 9.2 });

  return (
    <VizFrame
      className={className}
      title="HLS Monitor · stream 1"
      tag="SIM"
      description="A simulated HLS stream polled every 7 seconds. The playlist's media sequence counter advances on each poll; when it stops for three polls the stream is flagged stale and its health score drops, then recovers as the penalty decays."
      footer={
        <>
          <span>Poll every 7 s · t+<span ref={clock}>00:00</span></span>
          <span>Score 0 to 100, decays</span>
        </>
      }
    >
      <div ref={root} className="absolute inset-0 flex flex-col gap-3 px-4 pt-3 pb-3">
        <div className="flex items-baseline justify-between gap-3 font-mono text-[11.5px] leading-none">
          <span className="truncate text-ash">
            #EXT-X-MEDIA-SEQUENCE:
            <span ref={seq} className="tabular text-paper">
              48211
            </span>
          </span>
          <span ref={seqNote} className="shrink-0 text-mist">
            +1
          </span>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-end gap-5">
          <div>
            <span className="label block text-ash">Health</span>
            <span ref={health} className="tabular mt-1 block font-mono text-[clamp(28px,13cqi,52px)] leading-none font-light">
              100
            </span>
            <span className="label mt-2 block">
              <span ref={chipOk}>
                <StatusChip tone="p2">Healthy</StatusChip>
              </span>
              <span ref={chipStale} hidden>
                <StatusChip tone="p1">Stale</StatusChip>
              </span>
            </span>
          </div>
          <svg viewBox="0 0 100 60" preserveAspectRatio="none" className="h-full min-h-[40px] w-full self-stretch" aria-hidden="true">
            {Array.from({ length: HISTORY }, (_, i) => (
              <rect
                key={i}
                ref={(el) => void (staleBars.current[i] = el)}
                x={(i / (HISTORY - 1)) * 100 - 100 / (HISTORY - 1) / 2}
                width={100 / (HISTORY - 1)}
                y={0}
                height={60}
                className={cn("fill-p1/12")}
                opacity={0}
              />
            ))}
            <line x1={0} x2={100} y1={4} y2={4} stroke="var(--color-rule)" vectorEffect="non-scaling-stroke" />
            <line x1={0} x2={100} y1={56} y2={56} stroke="var(--color-rule)" vectorEffect="non-scaling-stroke" />
            <polyline
              ref={line}
              points="0,4 100,4"
              fill="none"
              stroke="var(--color-paper)"
              strokeWidth={1.5}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      </div>
    </VizFrame>
  );
}
