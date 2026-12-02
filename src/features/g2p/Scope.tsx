"use client";

import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { cn } from "@/lib/utils";
import { LANGUAGES, type G2PExample } from "./data/examples";
import { scriptClass } from "./fonts";
import { levelAt, peaks, type SynthResult } from "./synth";

export interface ScopeHandle {
  /** Move the playhead, 0..1 of the word. Returns the level there (0..1). */
  setProgress: (p: number) => number;
}

interface ScopeProps {
  example: G2PExample;
  synth: SynthResult;
  className?: string;
  ref?: Ref<ScopeHandle>;
}

const COLORS = { dim: "#2b3038", lit: "#c9ccd0" };

function draw(canvas: HTMLCanvasElement, synth: SynthResult, color: string) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const step = Math.max(2, Math.round(dpr * 2));
  const columns = Math.floor(w / step);
  const { min, max } = peaks(synth, columns);
  const mid = h / 2;
  const amp = h * 0.47;
  const bar = Math.max(1, step - Math.max(1, Math.round(dpr * 0.75)));
  ctx.fillStyle = color;
  for (let c = 0; c < columns; c++) {
    const top = mid - max[c] * amp;
    const bottom = mid - min[c] * amp;
    ctx.fillRect(c * step, top, bar, Math.max(dpr, bottom - top));
  }
}

/**
 * Oscilloscope-style view of the synthetic waveform, with the word's
 * syllables under the stretch of signal they cover. The lit layer is clipped
 * to the playhead, so moving the playhead only changes styles; the canvases
 * redraw when the word or the size changes.
 */
export function Scope({ example, synth, className, ref }: ScopeProps) {
  const dimRef = useRef<HTMLCanvasElement>(null);
  const litRef = useRef<HTMLCanvasElement>(null);
  const litWrapRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const spansRef = useRef<HTMLDivElement>(null);
  const lang = LANGUAGES[example.lang];

  useImperativeHandle(
    ref,
    () => ({
      setProgress(p: number) {
        const q = Math.max(0, Math.min(1, p));
        const pct = q * 100;
        if (litWrapRef.current) litWrapRef.current.style.clipPath = `inset(0 ${(100 - pct).toFixed(3)}% 0 0)`;
        if (headRef.current) {
          headRef.current.style.transform = `translateX(${pct.toFixed(3)}cqw)`;
          headRef.current.style.opacity = q > 0 && q < 1 ? "1" : "0";
        }
        const t = q * synth.duration;
        spansRef.current?.querySelectorAll<HTMLElement>("[data-span]").forEach((el, i) => {
          const span = synth.spans[i];
          const live = q > 0 && q < 1 && t >= span.start && t < span.end;
          if (live) el.dataset.live = "";
          else delete el.dataset.live;
        });
        return q > 0 && q < 1 ? levelAt(synth, t) : 0;
      },
    }),
    [synth],
  );

  useEffect(() => {
    const dim = dimRef.current;
    const lit = litRef.current;
    if (!dim || !lit) return;
    const paint = () => {
      draw(dim, synth, COLORS.dim);
      draw(lit, synth, COLORS.lit);
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(dim);
    return () => ro.disconnect();
  }, [synth]);

  return (
    <div className={cn("relative", className)} aria-hidden="true">
      <div className="@container relative h-16">
        <div className="absolute inset-x-0 top-1/2 h-px bg-rule" />
        <canvas ref={dimRef} className="absolute inset-0 h-full w-full" />
        <div ref={litWrapRef} className="absolute inset-0">
          <canvas ref={litRef} className="h-full w-full" />
        </div>
        <div ref={headRef} className="absolute inset-y-0 left-0 w-px bg-signal opacity-0">
          <div className="absolute -top-0.5 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-signal" />
        </div>
      </div>
      <div ref={spansRef} className="relative mt-2 h-5">
        {synth.spans.map((span, i) => {
          const left = (span.start / synth.duration) * 100;
          const width = ((span.end - span.start) / synth.duration) * 100;
          return (
            <span
              key={i}
              data-span={i}
              className="absolute top-0 flex h-full items-center border-l border-rule-strong pl-1.5 text-[13px] leading-none text-mist/80 transition-colors duration-150 data-live:border-signal data-live:text-paper"
              style={{ left: `${left}%`, width: `${width}%` }}
            >
              <span lang={lang.tag} className={scriptClass(lang.script)}>
                {example.segments[i]?.text}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
