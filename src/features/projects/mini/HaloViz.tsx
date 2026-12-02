"use client";

import { useMemo, useRef } from "react";
import { StatusChip, VizFrame } from "./Frame";
import { buildHaloTrace, HALO_SIGNAL, motionAt } from "./halo-signal";
import { useLoop } from "./loop";

const FS = HALO_SIGNAL.fs;
const LOOP_N = FS * HALO_SIGNAL.loopSeconds;
const COLS = FS * HALO_SIGNAL.sweepSeconds;
const GAP = 14;
const TICKS = 22;

/** Soft-limit large swings so motion reads as motion, not as a clipped square wave. */
const yOf = (v: number) => 56 - 1.15 * Math.tanh(v / 1.15) * 36;
const mod = (a: number, n: number) => ((a % n) + n) % n;

type Mode = "held" | "acquiring" | "locked";

/**
 * P1 HALO: a patient-monitor sweep of the arm strap's band-passed pulse
 * signal. Motion first buries the beats and the rate is held; then clean beats
 * come through, are marked as they are accepted, and the rate locks.
 */
export function HaloViz({ active, className }: { active?: boolean; className?: string }) {
  const trace = useMemo(() => buildHaloTrace(), []);
  const isBeat = useMemo(() => {
    const flags = new Uint8Array(LOOP_N);
    for (const b of trace.beats) flags[b] = 1;
    return flags;
  }, [trace]);

  const root = useRef<HTMLDivElement>(null);
  const livePath = useRef<SVGPathElement>(null);
  const oldPath = useRef<SVGPathElement>(null);
  const cursor = useRef<SVGLineElement>(null);
  const ticks = useRef<(SVGLineElement | null)[]>([]);
  const readout = useRef<HTMLSpanElement>(null);
  const chips = useRef<Record<Mode, HTMLSpanElement | null>>({ held: null, acquiring: null, locked: null });
  const shown = useRef<{ text: string; mode: Mode | null; dim: boolean }>({ text: "", mode: null, dim: false });
  const held = useRef(Number.NaN);

  const frame = (t: number) => {
    const sweep = HALO_SIGNAL.sweepSeconds;
    const sweepStart = Math.floor(t / sweep) * sweep;
    const cur = Math.min(COLS - 1, Math.floor((t - sweepStart) * FS));
    const sample = (time: number) => trace.samples[mod(Math.floor(time * FS + 1e-6), LOOP_N)];

    let live = "";
    for (let i = 0; i <= cur; i++) live += `${i ? "L" : "M"}${i} ${yOf(sample(sweepStart + i / FS)).toFixed(2)}`;
    let old = "";
    if (sweepStart - sweep >= 0) {
      for (let i = cur + GAP; i < COLS; i++) {
        old += `${old ? "L" : "M"}${i} ${yOf(sample(sweepStart - sweep + i / FS)).toFixed(2)}`;
      }
    }
    livePath.current?.setAttribute("d", live || "M0 52");
    oldPath.current?.setAttribute("d", old || "M0 52");
    cursor.current?.setAttribute("x1", String(cur));
    cursor.current?.setAttribute("x2", String(cur));

    // Beat markers on this sweep (bright) and the one before (dim).
    let used = 0;
    const place = (i: number, time: number, opacity: number) => {
      const idx = mod(Math.floor(time * FS + 1e-6), LOOP_N);
      if (!isBeat[idx] || used >= TICKS) return;
      const el = ticks.current[used++];
      if (!el) return;
      el.setAttribute("x1", String(i));
      el.setAttribute("x2", String(i));
      el.setAttribute("opacity", String(opacity));
    };
    for (let i = 0; i <= cur; i++) place(i, sweepStart + i / FS, 1);
    if (sweepStart - sweep >= 0) for (let i = cur + GAP; i < COLS; i++) place(i, sweepStart - sweep + i / FS, 0.35);
    for (let k = used; k < TICKS; k++) ticks.current[k]?.setAttribute("opacity", "0");

    // Readout: held during motion, published once 4 clean beats are in.
    const loopT = mod(t, HALO_SIGNAL.loopSeconds);
    const bpm = trace.bpm[mod(Math.floor(loopT * FS), LOOP_N)];
    let mode: Mode;
    let value = held.current;
    if (motionAt(loopT) > 0.02) mode = "held";
    else if (Number.isNaN(bpm)) mode = "acquiring";
    else {
      mode = "locked";
      value = bpm;
      held.current = bpm;
    }
    const text = Number.isNaN(value) ? "--" : String(Math.round(value));
    const dim = mode !== "locked";
    if (text !== shown.current.text && readout.current) readout.current.textContent = text;
    if (dim !== shown.current.dim && readout.current) readout.current.style.opacity = dim ? "0.45" : "1";
    if (mode !== shown.current.mode) {
      for (const key of Object.keys(chips.current) as Mode[]) chips.current[key]?.toggleAttribute("hidden", key !== mode);
    }
    shown.current = { text, mode, dim };
  };

  useLoop(root, frame, { active, stillAt: 11.6 });

  return (
    <VizFrame
      className={className}
      title="Arm strap · PPG 50 Hz"
      tag="SIM"
      description="Simulated pulse signal from the HALO arm strap, band-passed from 0.5 to 4 Hz. While the arm moves the beats are buried and the heart rate is held; once it is still, clean beats are marked and the rate locks."
      footer={
        <>
          <span>Band-pass 0.5 to 4 Hz</span>
          <span className="flex items-center">
            <span ref={(el) => void (chips.current.held = el)}>
              <StatusChip tone="p1">Motion · held</StatusChip>
            </span>
            <span ref={(el) => void (chips.current.acquiring = el)} hidden>
              <StatusChip tone="ash">Acquiring</StatusChip>
            </span>
            <span ref={(el) => void (chips.current.locked = el)} hidden>
              <StatusChip tone="p2">Locked</StatusChip>
            </span>
          </span>
        </>
      }
    >
      <div ref={root} className="absolute inset-0 flex flex-col">
        <div className="flex items-baseline justify-between px-3 pt-2">
          <span className="label text-ash">Heart rate</span>
          <span className="flex items-baseline gap-1.5">
            <span ref={readout} className="tabular font-mono text-[clamp(22px,9cqi,44px)] leading-none font-light">
              --
            </span>
            <span className="label text-mist">bpm</span>
          </span>
        </div>
        <svg viewBox={`0 0 ${COLS} 100`} preserveAspectRatio="none" className="min-h-0 w-full flex-1">
          {[20, 52, 84].map((y) => (
            <line key={y} x1={0} x2={COLS} y1={y} y2={y} stroke="var(--color-rule)" vectorEffect="non-scaling-stroke" />
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <line
              key={i}
              x1={(i * COLS) / 6}
              x2={(i * COLS) / 6}
              y1={0}
              y2={100}
              stroke="var(--color-rule)"
              strokeDasharray="2 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path ref={oldPath} d="M0 52" fill="none" stroke="var(--color-mist)" strokeOpacity={0.35} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
          <path ref={livePath} d="M0 52" fill="none" stroke="var(--color-paper)" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {Array.from({ length: TICKS }, (_, i) => (
            <line
              key={i}
              ref={(el) => void (ticks.current[i] = el)}
              y1={2}
              y2={8}
              x1={0}
              x2={0}
              opacity={0}
              stroke="var(--color-signal)"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <line ref={cursor} x1={0} x2={0} y1={0} y2={100} stroke="var(--color-signal)" strokeOpacity={0.55} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </VizFrame>
  );
}
