"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { VizFrame } from "./Frame";
import { useLoop } from "./loop";
import { span } from "./math";
import { TRACK_PATH } from "./track";

/**
 * P8 F1 Race Predictor: a car laps a generic circuit, its trace builds behind
 * it and each of the three sectors is marked as it is completed. A simulated
 * lap; no times are shown.
 */

const LAP = 6.4;
const HOLD = 1.1;
const SECTORS = ["S1", "S2", "S3"] as const;

/** Speed profile: slower through the twisty middle, quick on the straight. */
function lapFraction(u: number): number {
  const p = Math.min(1, Math.max(0, u));
  return p - 0.045 * Math.sin(2 * Math.PI * p);
}

export function F1Viz({ active, className }: { active?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<SVGPathElement>(null);
  const trace = useRef<SVGPathElement>(null);
  const car = useRef<SVGCircleElement>(null);
  const ticks = useRef<(SVGLineElement | null)[]>([]);
  const chips = useRef<(HTMLSpanElement | null)[]>([]);
  const length = useRef(0);

  // Sector boundary ticks across the track at 0, 1/3 and 2/3 of its length.
  useEffect(() => {
    const path = track.current;
    if (!path) return;
    const total = path.getTotalLength();
    length.current = total;
    [0, 1 / 3, 2 / 3].forEach((f, i) => {
      const a = path.getPointAtLength(total * f);
      const b = path.getPointAtLength((total * f + 1) % total);
      const nx = -(b.y - a.y);
      const ny = b.x - a.x;
      const norm = Math.hypot(nx, ny) || 1;
      const el = ticks.current[i];
      if (!el) return;
      el.setAttribute("x1", (a.x + (nx / norm) * 6).toFixed(2));
      el.setAttribute("y1", (a.y + (ny / norm) * 6).toFixed(2));
      el.setAttribute("x2", (a.x - (nx / norm) * 6).toFixed(2));
      el.setAttribute("y2", (a.y - (ny / norm) * 6).toFixed(2));
    });
  }, []);

  const frame = (time: number) => {
    const path = track.current;
    const total = length.current || path?.getTotalLength() || 0;
    if (!path || !total) return;
    const cycle = LAP + HOLD;
    const t = time % cycle;
    const p = lapFraction(t / LAP);
    const pt = path.getPointAtLength(total * p);
    car.current?.setAttribute("cx", pt.x.toFixed(2));
    car.current?.setAttribute("cy", pt.y.toFixed(2));
    if (trace.current) {
      trace.current.style.strokeDasharray = `${total} ${total}`;
      trace.current.style.strokeDashoffset = (total * (1 - p)).toFixed(2);
      trace.current.style.opacity = (1 - span(t, LAP + HOLD - 0.35, LAP + HOLD)).toFixed(3);
    }
    SECTORS.forEach((_, i) => {
      const done = p >= (i + 1) / 3 - 1e-6;
      chips.current[i]?.setAttribute("data-done", done ? "1" : "0");
    });
  };

  useLoop(root, frame, { active, stillAt: LAP + 0.4 });

  return (
    <VizFrame
      className={className}
      title="Lap trace · 3 sectors"
      tag="SIM"
      description="A simulated lap of a generic circuit: the car's trace builds behind it and sectors one, two and three are marked as each is completed."
      footer={
        <>
          <span className="flex gap-1.5">
            {SECTORS.map((s, i) => (
              <span
                key={s}
                ref={(el) => void (chips.current[i] = el)}
                data-done="1"
                className={cn(
                  "rounded-xs border px-1.5 py-0.5 transition-colors duration-300",
                  "border-rule-strong text-ash data-[done=1]:border-signal/70 data-[done=1]:text-signal",
                )}
              >
                {s}
              </span>
            ))}
          </span>
          <span>24 circuits · 2025 calendar</span>
        </>
      }
    >
      <div ref={root} className="absolute inset-0 grid place-items-center px-4 py-3">
        <svg viewBox="16 8 168 106" className="h-full max-h-full w-full" aria-hidden="true">
          <path d={TRACK_PATH} fill="none" stroke="#1d2126" strokeWidth={7} strokeLinejoin="round" />
          <path ref={track} d={TRACK_PATH} fill="none" stroke="var(--color-rule-strong)" strokeWidth={1} />
          <path
            ref={trace}
            d={TRACK_PATH}
            fill="none"
            stroke="var(--color-signal)"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {SECTORS.map((s, i) => (
            <line key={s} ref={(el) => void (ticks.current[i] = el)} stroke="var(--color-paper)" strokeWidth={1.2} />
          ))}
          <circle ref={car} cx={46} cy={104} r={3} fill="var(--color-paper)" />
        </svg>
      </div>
    </VizFrame>
  );
}
