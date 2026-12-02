"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { createLoop, type Loop } from "../ui/canvas";
import { BenchButton, Slider, Switch } from "../ui/controls";
import { fmt, signed } from "../ui/format";
import { PPG, type BeatVerdict } from "./pipeline";
import { PpgBench, WINDOW_S, layoutFor, type BeatMark, type Layout, type Readout } from "./ppgBench";
import { SYNTH } from "./synth";

type HrState = "calibrating" | "locked" | "motion" | "holding" | "lost";
type OutKey = "bpm" | "state" | "truth" | "err" | "est" | "q" | "win" | "counts" | "rawScale" | "live";

const STATE_TEXT: Record<HrState, string> = {
  calibrating: "Calibrating",
  locked: "Locked",
  motion: "Held · motion",
  holding: "Holding last value",
  lost: "No value",
};

const REASON: Record<BeatVerdict, string> = {
  accepted: "Counted",
  reference: "Counted, reference beat (first after a restart)",
  restart: "Counted, restart (interval too long, a beat was probably missed)",
  motion: "Rejected: motion gate open (activity above 150 mg)",
  artifact: "Rejected: amplitude 2.5 times off the recent median",
  refractory: "Rejected: inside the 0.27 s refractory period",
  early: "Rejected: interval more than 30 % shorter than the median",
};

function hrState(r: Readout): HrState {
  const rep = r.report;
  if (!rep || rep.heartRate < 0) return "calibrating";
  if (rep.motionFlag) return "motion";
  if (rep.heartRate === 0) return "lost";
  return rep.published ? "locked" : "holding";
}

export function PpgPlayground() {
  const [hr, setHr] = useState(72);
  const [noisePct, setNoisePct] = useState(9);
  const [motion, setMotion] = useState(0);
  const [gating, setGating] = useState(true);
  const [running, setRunning] = useState(true);
  const [layout, setLayout] = useState<Layout>(() => layoutFor(400));

  const params = useRef({ hr: 72, noisePct: 9, motion: 0, gating: true });
  const benchRef = useRef<PpgBench | null>(null);
  const loopRef = useRef<Loop | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  // Readout elements, filled by callback refs and written once per second.
  const els = useRef<Partial<Record<OutKey, HTMLElement | null>>>({});
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const p = params.current;
    const bench = new PpgBench({ heartRateBpm: p.hr, noise: p.noisePct / (SYNTH.NOISE_MAX * 100), motion: p.motion / 100 });
    bench.pipe.motionGating = p.gating;
    benchRef.current = bench;
    let lastState: HrState | null = null;

    const write = (r: Readout) => {
      const o = els.current;
      const rep = r.report;
      const state = hrState(r);
      const value = rep?.heartRate ?? -1;
      if (o.bpm) o.bpm.textContent = value > 0 ? String(value) : value < 0 ? "CAL" : "--";
      if (o.state) {
        o.state.textContent = STATE_TEXT[state];
        o.state.dataset.state = state;
      }
      if (o.truth) o.truth.textContent = fmt(r.trueBpm, 1);
      if (o.err) o.err.textContent = value > 0 ? signed(value - r.trueBpm, 1) : "--";
      if (o.est) o.est.textContent = rep && rep.hrValid ? fmt(rep.hrEstimate, 1) : "--";
      if (o.q) o.q.textContent = rep && rep.hrValid ? fmt(rep.quality, 0) : "--";
      if (o.win) o.win.textContent = rep ? String(rep.beatsInWindow) : "0";
      if (o.counts) {
        const parts = (Object.entries(r.byReason) as [BeatVerdict, number][])
          .filter(([, n]) => n > 0)
          .map(([k, n]) => `${n} ${k}`);
        o.counts.textContent = `${r.counted} counted · ${r.rejected} rejected${parts.length ? ` (${parts.join(", ")})` : ""}`;
      }
      if (state !== lastState && o.live) {
        o.live.textContent =
          state === "locked" ? `Heart rate locked at ${value} beats per minute.` : `Heart rate: ${STATE_TEXT[state].toLowerCase()}.`;
      }
      lastState = state;
    };
    bench.onSecond = write;
    write(bench.readout());

    // The raw lane's range label follows the autoscale; written only when its text changes.
    let scaleText = "";
    const drawAll = () => {
      bench.draw(canvas, ctx);
      const sc = bench.scales();
      const text = `${fmt(sc.rawLo / 1000, 1)}k to ${fmt(sc.rawHi / 1000, 1)}k counts`;
      if (text !== scaleText && els.current.rawScale) {
        scaleText = text;
        els.current.rawScale.textContent = text;
      }
    };
    const loop = createLoop(canvas, (dt) => bench.advance(dt), drawAll);
    loopRef.current = loop;
    loop.redraw();
    const ro = new ResizeObserver(() => {
      setLayout(layoutFor(canvas.clientHeight));
      loop.redraw();
    });
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      loop.dispose();
      loopRef.current = null;
      benchRef.current = null;
    };
  }, []);

  useEffect(() => {
    loopRef.current?.setRunning(running);
  }, [running]);

  const updateSynth = () => {
    const b = benchRef.current;
    if (!b) return;
    const p = params.current;
    b.synth.params = { heartRateBpm: p.hr, noise: p.noisePct / (SYNTH.NOISE_MAX * 100), motion: p.motion / 100 };
    b.pipe.motionGating = p.gating;
  };

  const showTip = (clientX: number) => {
    const b = benchRef.current;
    const tip = tipRef.current;
    const plot = plotRef.current;
    if (!b || !tip || !plot) return;
    const r = plot.getBoundingClientRect();
    const mark: BeatMark | null = b.beatNear(clientX - r.left);
    if (!mark) {
      tip.hidden = true;
      return;
    }
    const pos = b.beatPosition(mark);
    const ibi = mark.ibiS !== undefined ? ` · interval ${fmt(mark.ibiS, 2)} s (${fmt(60 / mark.ibiS, 0)} bpm)` : "";
    tip.textContent = `${REASON[mark.verdict]}${ibi}`;
    tip.style.left = `${Math.min(Math.max(pos.x, 8), r.width - 8)}px`;
    tip.style.top = `${pos.y}px`;
    tip.dataset.side = pos.x > r.width * 0.6 ? "left" : "right";
    tip.hidden = false;
  };

  return (
    <div className="overflow-hidden rounded-sm border border-rule bg-panel">
      <div className="grid lg:grid-cols-12">
        {/* Readouts */}
        <div className="border-b border-rule p-5 md:p-6 lg:col-span-3 lg:border-r lg:border-b-0">
          <p className="label text-mist/80">Heart rate · arm packet value</p>
          <p className="mt-2 flex items-baseline gap-2 leading-none">
            <span ref={(el) => {
                els.current.bpm = el;
              }} className="font-sans text-[clamp(3rem,6vw,4.75rem)] font-medium tracking-[-0.045em] text-paper tabular">
              CAL
            </span>
            <span className="font-mono text-lg text-mist">bpm</span>
          </p>
          <p className="mt-3">
            <span
              ref={(el) => {
                els.current.state = el;
              }}
              data-state="calibrating"
              className={cn(
                "inline-flex items-center gap-2 rounded-xs border px-2 py-1 font-mono text-[11px] uppercase tracking-[0.1em]",
                "border-rule-strong text-mist",
                "data-[state=locked]:border-p2/50 data-[state=locked]:text-p2",
                "data-[state=motion]:border-p1/50 data-[state=motion]:text-p1",
                "data-[state=lost]:border-p0/50 data-[state=lost]:text-p0",
                "before:size-1.5 before:rounded-full before:bg-current",
              )}
            >
              Calibrating
            </span>
          </p>
          <dl className="mt-6 divide-y divide-rule border-y border-rule font-mono text-[13px]">
            <Row label="True rate, last 10 s" unit="bpm">
              <span
                ref={(el) => {
                  els.current.truth = el;
                }}
              >
                --
              </span>
            </Row>
            <Row label="Error" unit="bpm">
              <span
                ref={(el) => {
                  els.current.err = el;
                }}
              >
                --
              </span>
            </Row>
            <Row label="60 / median IBI" unit="bpm">
              <span
                ref={(el) => {
                  els.current.est = el;
                }}
              >
                --
              </span>
            </Row>
            <Row label="Quality, 40 to send" unit="/ 100">
              <span
                ref={(el) => {
                  els.current.q = el;
                }}
              >
                --
              </span>
            </Row>
            <Row label="Intervals in window">
              <span
                ref={(el) => {
                  els.current.win = el;
                }}
              >
                0
              </span>
            </Row>
          </dl>
          <p ref={(el) => {
                els.current.live = el;
              }} role="status" aria-live="polite" className="sr-only" />
        </div>

        {/* Scope */}
        <div className="min-w-0 p-5 md:p-6 lg:col-span-9">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="label text-mist/80">
              IR channel · {PPG.FS} Hz · {WINDOW_S} s sweep
            </p>
            <p className="font-mono text-[11px] text-mist/80">
              <span ref={(el) => {
                els.current.counts = el;
              }}>0 counted · 0 rejected</span>
            </p>
          </div>
          <div
            ref={plotRef}
            className="relative"
            onPointerMove={(e) => showTip(e.clientX)}
            onPointerDown={(e) => showTip(e.clientX)}
            onPointerLeave={() => {
              if (tipRef.current) tipRef.current.hidden = true;
            }}
          >
            <canvas
              ref={canvasRef}
              className="block h-[320px] w-full md:h-[400px]"
              role="img"
              aria-label={`Sweep display of the last ${WINDOW_S} seconds: the raw infrared signal, the band-pass filtered pulse with detected beats, and the arm's motion level against the 150 mg gate.`}
            />
            <LaneLabel top={layout.raw.top} left="IR, raw">
              <span ref={(el) => {
                els.current.rawScale = el;
              }} />
            </LaneLabel>
            <LaneLabel top={layout.filt.top} left="Band-pass 0.5 to 4 Hz, inverted" />
            <LaneLabel top={layout.motion.top} left="Motion, mg">
              gate {PPG.MOTION_GATE_MG} mg
            </LaneLabel>
            <div
              ref={tipRef}
              hidden
              className="pointer-events-none absolute z-10 mt-3 max-w-[18rem] rounded-xs border border-rule-strong bg-night px-2.5 py-1.5 font-mono text-[11px] leading-snug text-paper data-[side=left]:-translate-x-full"
            />
          </div>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[11px] text-mist">
            <li className="flex items-center gap-2">
              <svg width="12" height="12" aria-hidden>
                <circle cx="6" cy="6" r="4" className="fill-paper" />
              </svg>
              Counted beat
            </li>
            <li className="flex items-center gap-2">
              <svg width="12" height="12" aria-hidden>
                <circle cx="6" cy="6" r="4" className="fill-panel stroke-mist" strokeWidth="1.5" />
              </svg>
              Rejected beat
            </li>
            <li className="flex items-center gap-2">
              <svg width="12" height="12" aria-hidden>
                <circle cx="6" cy="6" r="4" className="fill-panel stroke-p1" strokeWidth="1.5" />
              </svg>
              Rejected by the motion gate
            </li>
            <li className="flex items-center gap-2">
              <span aria-hidden className="h-3 w-4 rounded-[1px] bg-p1/15" />
              Gate open
            </li>
          </ul>
        </div>
      </div>

      {/* Controls */}
      <div className="grid gap-6 border-t border-rule p-5 md:grid-cols-2 md:p-6 lg:grid-cols-12 lg:items-end">
        <Slider
          className="lg:col-span-3"
          label="Heart rate"
          value={hr}
          min={40}
          max={180}
          onChange={(v) => {
            setHr(v);
            params.current.hr = v;
            updateSynth();
          }}
          format={(v) => `${v} bpm`}
        />
        <Slider
          className="lg:col-span-3"
          label="Noise, % of pulse"
          value={noisePct}
          min={0}
          max={Math.round(SYNTH.NOISE_MAX * 100)}
          onChange={(v) => {
            setNoisePct(v);
            params.current.noisePct = v;
            updateSynth();
          }}
          format={(v) => `${v} %`}
        />
        <Slider
          className="lg:col-span-2"
          label="Arm motion"
          value={motion}
          min={0}
          max={100}
          step={5}
          onChange={(v) => {
            setMotion(v);
            params.current.motion = v;
            updateSynth();
          }}
          format={(v) => (v === 0 ? "off" : `${v} %`)}
        />
        <div className="flex flex-wrap items-center gap-3 md:col-span-2 lg:col-span-4 lg:justify-end">
          <Switch
            label="Motion gate"
            checked={gating}
            onChange={(v) => {
              setGating(v);
              params.current.gating = v;
              updateSynth();
            }}
          />
          <BenchButton onClick={() => benchRef.current?.synth.injectBurst(Math.max(0.6, params.current.motion / 100))}>Move the arm</BenchButton>
          <BenchButton onClick={() => setRunning((r) => !r)} ariaPressed={!running}>
            {running ? "Pause" : "Run"}
          </BenchButton>
        </div>
      </div>
    </div>
  );
}

function Row({ label, unit, children }: { label: string; unit?: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5">
      <dt className="label text-mist/80">{label}</dt>
      <dd className="whitespace-nowrap tabular text-paper">
        {children}
        {unit ? <span className="ml-1 text-mist/80">{unit}</span> : null}
      </dd>
    </div>
  );
}

function LaneLabel({ top, left, children }: { top: number; left: string; children?: ReactNode }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 flex justify-between gap-3 font-mono text-[10px] text-mist/80" style={{ top: top - 17 }}>
      <span className="uppercase tracking-[0.12em]">{left}</span>
      {children ? <span className="tabular">{children}</span> : null}
    </div>
  );
}
