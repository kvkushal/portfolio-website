"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { cn } from "@/lib/utils";
import { createLoop } from "../ui/canvas";
import { BenchButton, Segmented } from "../ui/controls";
import { fmt } from "../ui/format";
import { FALL } from "./detector";
import { BENCH_WIDTH_M, DROP_HEIGHT_M, FallBench, TRACE_MS, type FallUi, type Source } from "./fallBench";
import type { ScenarioId } from "./scenarios";
import { STRAP } from "./strap";

/** iOS 13+ asks for permission before it delivers motion and orientation events. */
interface PermissionEventCtor {
  requestPermission?: () => Promise<"granted" | "denied">;
}

const noopSubscribe = () => () => {};
function useSensorDevice(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => typeof window.DeviceMotionEvent !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );
}

const TRACE_H = 220;
const TRACE_TOP = 8;
const TRACE_BOTTOM = TRACE_H - 18;
const yOfG = (g: number) => TRACE_BOTTOM - (g / 6) * (TRACE_BOTTOM - TRACE_TOP);

const SCENARIOS: { id: ScenarioId; label: string; expect: string }[] = [
  { id: "turn", label: "3 g + turn", expect: "fall" },
  { id: "knock3", label: "3 g knock", expect: "no fall" },
  { id: "knock4", label: "4 g knock", expect: "fall" },
];

type SensorState = "idle" | "asking" | "denied" | "on" | "nodata";

export function FallDetectorTool() {
  const sensorDevice = useSensorDevice();
  const [picked, setPicked] = useState<Source | null>(null);
  const source: Source = picked ?? (sensorDevice ? "phone" : "strap");
  const [sensors, setSensors] = useState<SensorState>("idle");
  const [bench, setBench] = useState({ w: 600, h: 320 });
  const [replaying, setReplaying] = useState<ScenarioId | null>(null);

  const benchElRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLSpanElement>(null);
  const engine = useRef<FallBench | null>(null);
  const els = useRef<FallUi>({
    strap: null,
    shadow: null,
    lamps: [null, null, null],
    values: [null, null, null],
    stillBar: null,
    verdict: null,
    detail: null,
    latch: null,
    latchHold: null,
    latchMove: null,
    live: null,
    peak: null,
    replay: null,
  });
  const lastMotion = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const benchEl = benchElRef.current;
    if (!canvas || !ctx || !benchEl) return;
    const b = new FallBench(els.current);
    engine.current = b;
    b.onReplayEnd = () => setReplaying(null);
    const size = () => {
      const r = benchEl.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        b.resizeBench(r.width, r.height);
        setBench({ w: r.width, h: r.height });
      }
    };
    size();
    const loop = createLoop(
      canvas,
      (dt) => b.tick(dt),
      () => b.draw(canvas, ctx),
    );
    const ro = new ResizeObserver(() => {
      size();
      loop.redraw();
    });
    ro.observe(benchEl);
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      loop.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.setSource(source);
  }, [source]);

  // Phone sensors.
  useEffect(() => {
    if (source !== "phone" || sensors !== "on") return;
    const deg = Math.PI / 180;
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const r = e.rotationRate;
      lastMotion.current = e.timeStamp;
      engine.current?.feed({
        t: e.timeStamp,
        ax: a.x,
        ay: a.y,
        az: a.z,
        gx: (r?.beta ?? 0) * deg,
        gy: (r?.gamma ?? 0) * deg,
        gz: (r?.alpha ?? 0) * deg,
      });
    };
    const onOrient = (e: DeviceOrientationEvent) => {
      const beta = e.beta ?? 0;
      const gamma = e.gamma ?? 0;
      if (phoneRef.current) phoneRef.current.style.transform = `rotate(${gamma}deg)`;
      if (tiltRef.current) tiltRef.current.textContent = `tilt ${fmt(beta, 0)}° front-back · ${fmt(gamma, 0)}° side`;
    };
    window.addEventListener("devicemotion", onMotion);
    window.addEventListener("deviceorientation", onOrient);
    lastMotion.current = 0;
    const watchdog = window.setTimeout(() => {
      if (lastMotion.current === 0) setSensors("nodata");
    }, 1500);
    return () => {
      window.removeEventListener("devicemotion", onMotion);
      window.removeEventListener("deviceorientation", onOrient);
      window.clearTimeout(watchdog);
    };
  }, [source, sensors]);

  const startSensors = () => {
    const motion = window.DeviceMotionEvent as unknown as PermissionEventCtor | undefined;
    const orient = window.DeviceOrientationEvent as unknown as PermissionEventCtor | undefined;
    if (motion?.requestPermission) {
      setSensors("asking");
      // Both requests start inside the tap; iOS shows one prompt for the two.
      const asks = [motion.requestPermission(), orient?.requestPermission?.() ?? Promise.resolve("granted" as const)];
      Promise.all(asks)
        .then(([m]) => setSensors(m === "granted" ? "on" : "denied"))
        .catch(() => setSensors("denied"));
    } else {
      setSensors("on");
    }
  };

  const toWorld = (e: ReactPointerEvent<HTMLElement>) => {
    const r = benchElRef.current?.getBoundingClientRect();
    const b = engine.current;
    if (!r || !b) return null;
    return { x: (e.clientX - r.left) / b.scale, y: (r.bottom - e.clientY) / b.scale };
  };

  const onStrapDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const b = engine.current;
    const p = toWorld(e);
    if (!b || !p || b.busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    b.sim.startGrab(p.x, p.y);
  };
  const onStrapMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const b = engine.current;
    if (!b?.sim.grab) return;
    const p = toWorld(e);
    if (p) b.sim.moveGrab(p.x, p.y);
  };
  const onStrapUp = () => engine.current?.sim.release();

  const runScenario = (id: ScenarioId) => {
    engine.current?.startReplay(id);
    setReplaying(id);
  };

  const scale = bench.w / BENCH_WIDTH_M;
  const heightCm = (bench.h / scale) * 100;
  const rulerTicks: number[] = [];
  for (let cm = 10; cm < heightCm - 2; cm += 10) rulerTicks.push(cm);

  return (
    <div className="overflow-hidden rounded-sm border border-rule bg-panel">
      <div className="grid lg:grid-cols-12">
        {/* Input: virtual strap or this phone */}
        <div className="flex flex-col gap-4 border-b border-rule p-5 md:p-6 lg:col-span-5 lg:border-r lg:border-b-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <Segmented<Source>
              label="Input"
              value={source}
              options={[
                { value: "strap", label: "Virtual strap" },
                { value: "phone", label: "Phone sensors" },
              ]}
              onChange={(v) => setPicked(v)}
              size="sm"
              className="w-full sm:w-auto"
            />
            <p className="font-mono text-[11px] text-mist/80">{source === "strap" ? "MPU6050 model · 100 Hz" : "DeviceMotion · ~60 Hz"}</p>
          </div>

          <div ref={benchElRef} className="relative h-[280px] overflow-hidden rounded-xs border border-rule bg-night/70 md:h-[320px]">
            {source === "strap" ? (
              <>
                {/* Height scale */}
                <div aria-hidden className="absolute inset-y-0 left-0 w-10 border-r border-rule/60">
                  {rulerTicks.map((cm) => (
                    <span key={cm} className="absolute right-0 flex items-center gap-1" style={{ bottom: (cm / 100) * scale - 5 }}>
                      <span className="font-mono text-[9px] text-mist/80">{cm}</span>
                      <span className="h-px w-2 bg-rule-strong" />
                    </span>
                  ))}
                  <span className="absolute top-2 left-2 font-mono text-[9px] text-mist/80">cm</span>
                </div>
                <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-rule-strong" />
                <div
                  ref={(el) => {
                    els.current.shadow = el;
                  }}
                  aria-hidden
                  className="pointer-events-none absolute bottom-0 left-0 h-[5px] translate-y-1/2 rounded-[50%] bg-black blur-[3px]"
                />
                <div
                  ref={(el) => {
                    els.current.strap = el;
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Virtual arm strap. Drag it and let go, or press Enter to lift it ${DROP_HEIGHT_M * 100} centimetres and drop it.`}
                  onPointerDown={onStrapDown}
                  onPointerMove={onStrapMove}
                  onPointerUp={onStrapUp}
                  onPointerCancel={onStrapUp}
                  onLostPointerCapture={onStrapUp}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      engine.current?.drop();
                    }
                  }}
                  className="absolute top-0 left-0 cursor-grab touch-none select-none rounded-xs will-change-transform active:cursor-grabbing"
                  style={{ width: STRAP.LENGTH * scale, height: STRAP.THICKNESS * scale }}
                >
                  <StrapDrawing />
                </div>
                <p className="pointer-events-none absolute top-3 right-3 left-14 font-mono text-[11px] leading-snug text-mist/80">
                  Drag the strap and let go. A drop from about 11&nbsp;cm or higher gives at least {FALL.LONG_FF_MS}&nbsp;ms of free fall.
                </p>
                <p
                  ref={(el) => {
                    els.current.replay = el;
                  }}
                  hidden
                  className="pointer-events-none absolute right-3 bottom-3 left-14 font-mono text-[11px] text-signal"
                />
              </>
            ) : (
              <PhonePanel sensors={sensors} onStart={startSensors} phoneRef={phoneRef} tiltRef={tiltRef} onUseStrap={() => setPicked("strap")} />
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {source === "strap" ? (
              <BenchButton onClick={() => engine.current?.drop()} disabled={replaying !== null}>
                Drop from {DROP_HEIGHT_M * 100} cm
              </BenchButton>
            ) : null}
            <BenchButton
              onClick={() => {
                engine.current?.resetDetector();
                if (source === "strap") engine.current?.sim.place();
              }}
            >
              Reset
            </BenchButton>
          </div>
        </div>

        {/* Trace and stages */}
        <div className="min-w-0 p-5 md:p-6 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-4">
            <p className="label text-mist/80">Acceleration |a|, g · last {TRACE_MS / 1000} s</p>
          </div>
          <div className="relative">
            <span
              ref={(el) => {
                els.current.peak = el;
              }}
              hidden
              aria-hidden
              className="pointer-events-none absolute -top-0.5 left-0 z-10 whitespace-nowrap rounded-xs bg-panel px-1 font-mono text-[10px] text-paper"
            />
            <canvas
              ref={canvasRef}
              className="block w-full"
              style={{ height: TRACE_H }}
              role="img"
              aria-label="Acceleration magnitude over the last 8 seconds, with the 2.5 g impact line, the 3.5 g line, the 0.5 g free-fall line and the 1 g band for stillness."
            />
            <div aria-hidden className="pointer-events-none absolute inset-0 font-mono text-[10px] text-mist/80">
              {[
                { g: FALL.STRONG_G, t: `${FALL.STRONG_G} g strong impact` },
                { g: FALL.IMPACT_G, t: `${FALL.IMPACT_G} g impact` },
                { g: 1, t: `still: 1 g ± ${FALL.STILL_ACCEL_TOL_G}` },
                { g: FALL.FREEFALL_G, t: `${FALL.FREEFALL_G} g free fall` },
              ].map((l) => (
                <span key={l.t} className="absolute left-5 -translate-y-full bg-panel/80 px-1 leading-tight" style={{ top: yOfG(l.g) - 1 }}>
                  {l.t}
                </span>
              ))}
              {[0, 2, 4, 6].map((g) => (
                <span key={g} className="absolute left-1 -translate-y-1/2 leading-none" style={{ top: yOfG(g) }}>
                  {g}
                </span>
              ))}
              <span className="absolute bottom-0 left-1">−{TRACE_MS / 1000} s</span>
              <span className="absolute right-1 bottom-0">now</span>
            </div>
          </div>

          <ol className="mt-5 grid gap-2 sm:grid-cols-3">
            {[
              { n: 1, title: "Impact or free fall", rule: `> ${FALL.IMPACT_G} g, or < ${FALL.FREEFALL_G} g for ${FALL.FREEFALL_MIN_MS} ms` },
              { n: 2, title: `Still for ${FALL.STILL_MS / 1000} s`, rule: `1 g ± ${FALL.STILL_ACCEL_TOL_G}, rotation < ${FALL.STILL_GYRO_TOL} rad/s, within ${FALL.CONFIRM_TIMEOUT_MS / 1000} s` },
              { n: 3, title: "Evidence", rule: `turn ≥ ${FALL.ORIENT_DEG}°, peak ≥ ${FALL.STRONG_G} g, or free fall ≥ ${FALL.LONG_FF_MS} ms` },
            ].map((s, i) => (
              <li
                key={s.n}
                ref={(el) => {
                  els.current.lamps[i] = el;
                }}
                data-state="off"
                className={cn(
                  "group/lamp relative flex flex-col rounded-xs border p-3 transition-colors sm:min-h-[8rem]",
                  "border-rule text-mist/80",
                  "data-[state=wait]:border-signal/50 data-[state=wait]:text-paper",
                  "data-[state=met]:border-signal data-[state=met]:bg-signal/10 data-[state=met]:text-paper",
                  "data-[state=fail]:border-rule-strong data-[state=fail]:text-mist",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] tabular">0{s.n}</span>
                  <span aria-hidden className="hidden size-4 items-center justify-center rounded-full bg-signal text-night group-data-[state=met]/lamp:flex">
                    <svg width="9" height="9" viewBox="0 0 9 9">
                      <path d="M1 4.6l2.2 2.2L8 1.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
                    </svg>
                  </span>
                  <span aria-hidden className="hidden font-mono text-[11px] text-mist group-data-[state=fail]/lamp:block">
                    not met
                  </span>
                </div>
                <p className="mt-2 text-[14px] font-medium">{s.title}</p>
                <p className="mt-1 font-mono text-[10.5px] leading-snug text-mist/80">{s.rule}</p>
                <p
                  ref={(el) => {
                    els.current.values[i] = el;
                  }}
                  className="mt-auto pt-2 font-mono text-[12px] leading-snug whitespace-pre-line tabular"
                >
                  --
                </p>
                {i === 1 ? (
                  <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden rounded-b-xs">
                    <span
                      ref={(el) => {
                        els.current.stillBar = el;
                      }}
                      className="block h-full origin-left scale-x-0 bg-signal"
                    />
                  </span>
                ) : null}
              </li>
            ))}
          </ol>

          <div className="mt-4 rounded-xs border border-rule bg-night/50 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p
                ref={(el) => {
                  els.current.verdict = el;
                }}
                data-state="idle"
                className="font-mono text-lg tracking-tight uppercase text-mist data-[state=fall]:text-p0 data-[state=ok]:text-p2 data-[state=wait]:text-signal data-[state=no]:text-paper"
              >
                Watching
              </p>
              <div
                ref={(el) => {
                  els.current.latch = el;
                }}
                hidden
                className="w-full max-w-[16rem] space-y-1.5"
              >
                <Meter label={`Hold ${FALL.HOLD_MS / 1000} s`} barRef={(el) => (els.current.latchHold = el)} />
                <Meter label={`Moving ${FALL.CLEAR_MS / 1000} s`} barRef={(el) => (els.current.latchMove = el)} />
              </div>
            </div>
            <p
              ref={(el) => {
                els.current.detail = el;
              }}
              className="mt-1 text-[13px] leading-relaxed text-mist"
            >
              Waiting for an impact above {FALL.IMPACT_G} g or a free fall below {FALL.FREEFALL_G} g.
            </p>
            <p
              ref={(el) => {
                els.current.live = el;
              }}
              role="status"
              aria-live="polite"
              className="sr-only"
            />
          </div>
        </div>
      </div>

      {/* HALO's own test cases */}
      <div className="flex flex-col gap-3 border-t border-rule p-5 md:flex-row md:items-center md:justify-between md:p-6">
        <div>
          <p className="label text-mist/80">Replay HALO&apos;s test data</p>
          <p className="mt-1 text-[13px] text-mist">The synthetic movements from the capstone report&apos;s fall test, at 100 samples a second.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {SCENARIOS.map((s) => (
            <BenchButton key={s.id} onClick={() => runScenario(s.id)} disabled={replaying !== null} ariaPressed={replaying === s.id}>
              {s.label}
              <span className="text-mist/80 normal-case">→ {s.expect}</span>
            </BenchButton>
          ))}
        </div>
      </div>
    </div>
  );
}

function Meter({ label, barRef }: { label: string; barRef: (el: HTMLSpanElement | null) => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 font-mono text-[10px] text-mist/80 uppercase">{label}</span>
      <span className="relative h-1 flex-1 overflow-hidden rounded-full bg-rule">
        <span ref={barRef} className="absolute inset-0 origin-left scale-x-0 bg-p0" />
      </span>
    </div>
  );
}

/** Side view of the arm strap: band, buckle and the sensor housing. 1 unit = 1 mm. */
function StrapDrawing() {
  return (
    <svg viewBox="0 0 200 36" className="block h-full w-full overflow-visible" aria-hidden>
      <rect x="2" y="25" width="196" height="7" rx="3" className="fill-rule stroke-rule-strong" strokeWidth="0.8" />
      {[158, 168, 178, 188].map((x) => (
        <circle key={x} cx={x} cy="28.5" r="1.3" className="fill-night" />
      ))}
      <rect x="3" y="22.5" width="14" height="12" rx="2.5" fill="none" className="stroke-mist" strokeWidth="1.4" />
      <rect x="54" y="3" width="92" height="23" rx="4.5" className="fill-panel-2 stroke-ash" strokeWidth="1" />
      <line x1="60" y1="8.5" x2="140" y2="8.5" className="stroke-rule-strong" strokeWidth="0.8" />
      <rect x="94" y="13" width="12" height="9" rx="1" fill="none" className="stroke-mist" strokeWidth="0.9" />
      <line x1="100" y1="13" x2="100" y2="4.5" className="stroke-signal" strokeWidth="1.2" />
      <path d="M97.6 7.2L100 3.6l2.4 3.6z" className="fill-signal" />
    </svg>
  );
}

function PhonePanel({
  sensors,
  onStart,
  phoneRef,
  tiltRef,
  onUseStrap,
}: {
  sensors: SensorState;
  onStart: () => void;
  phoneRef: RefObject<HTMLDivElement | null>;
  tiltRef: RefObject<HTMLSpanElement | null>;
  onUseStrap: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
      <div ref={phoneRef} aria-hidden className="relative h-24 w-12 rounded-[10px] border-2 border-mist transition-transform duration-75">
        <span className="absolute top-1.5 left-1/2 h-1 w-4 -translate-x-1/2 rounded-full bg-rule-strong" />
        <span className="absolute inset-x-1.5 top-4 bottom-4 rounded-[3px] bg-rule" />
      </div>
      {sensors === "on" ? (
        <>
          <p className="font-mono text-[12px] text-paper">
            <span ref={tiltRef}>Waiting for sensor data</span>
          </p>
          <p className="max-w-[30ch] text-[13px] text-mist">Hold the phone, then drop it onto a bed or a sofa. Its accelerometer stands in for the strap&apos;s MPU6050.</p>
        </>
      ) : sensors === "denied" ? (
        <>
          <p className="max-w-[32ch] text-[13px] text-mist">Motion access was declined. You can allow it in the browser settings, or use the virtual strap.</p>
          <BenchButton onClick={onUseStrap}>Use the virtual strap</BenchButton>
        </>
      ) : sensors === "nodata" ? (
        <>
          <p className="max-w-[32ch] text-[13px] text-mist">This device sends no motion data. The virtual strap runs the same detector.</p>
          <BenchButton onClick={onUseStrap}>Use the virtual strap</BenchButton>
        </>
      ) : (
        <>
          <p className="max-w-[32ch] text-[13px] text-mist">The detector can read this phone&apos;s accelerometer and gyroscope. Nothing leaves the page.</p>
          <BenchButton variant="primary" onClick={onStart} disabled={sensors === "asking"}>
            {sensors === "asking" ? "Waiting for permission" : "Use motion sensors"}
          </BenchButton>
        </>
      )}
    </div>
  );
}
