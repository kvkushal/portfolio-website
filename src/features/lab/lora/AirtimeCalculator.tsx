"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BenchButton, NumberField, Segmented, Slider } from "../ui/controls";
import { fmt, niceStep } from "../ui/format";
import {
  BANDWIDTHS_HZ,
  CODING_RATES,
  HALO_BINARY_BYTES,
  HALO_INTERVALS_MS,
  HALO_RADIO,
  HALO_TEXT_BYTES,
  LDRO_SYMBOL_MS,
  MAX_PAYLOAD_BYTES,
  MAX_PREAMBLE,
  MIN_PAYLOAD_BYTES,
  MIN_PREAMBLE,
  SPREADING_FACTORS,
  autoLdro,
  channelOccupancy,
  haloSettings,
  sameRadio,
  timeOnAir,
  type Airtime,
  type BandwidthHz,
  type CodingRate,
  type LdroSetting,
  type LoraSettings,
  type SpreadingFactor,
} from "./airtime";

type Preset = "binary" | "text";

function presetOf(s: LoraSettings): Preset | null {
  if (!sameRadio(s, HALO_RADIO)) return null;
  if (s.payloadBytes === HALO_BINARY_BYTES) return "binary";
  if (s.payloadBytes === HALO_TEXT_BYTES) return "text";
  return null;
}

const PRESET_LABEL: Record<Preset, string> = {
  binary: `Binary packet, ${HALO_BINARY_BYTES} B`,
  text: `Text packet, about ${HALO_TEXT_BYTES} B`,
};

const kHz = (bw: BandwidthHz) => bw / 1000;

export function AirtimeCalculator() {
  const [s, setS] = useState<LoraSettings>(() => haloSettings(HALO_BINARY_BYTES));
  const [intervalMs, setIntervalMs] = useState<number>(HALO_INTERVALS_MS.P0);
  const a = useMemo(() => timeOnAir(s), [s]);
  const preset = presetOf(s);
  const ghostPreset: Preset | null = preset === "binary" ? "text" : preset === "text" ? "binary" : null;
  const ghost = useMemo(
    () => (ghostPreset ? timeOnAir(haloSettings(ghostPreset === "binary" ? HALO_BINARY_BYTES : HALO_TEXT_BYTES)) : null),
    [ghostPreset],
  );
  const set = <K extends keyof LoraSettings>(key: K, value: LoraSettings[K]) => setS((prev) => ({ ...prev, [key]: value }));
  const ldroAutoNow = autoLdro(s.sf, s.bandwidthHz);

  return (
    <div className="overflow-hidden rounded-sm border border-rule bg-panel">
      <div className="grid lg:grid-cols-12">
        {/* Controls */}
        <div className="flex flex-col border-b border-rule p-5 md:p-6 lg:col-span-4 lg:border-r lg:border-b-0">
          <div className="flex flex-1 flex-col gap-5">
            <div>
              <p className="label mb-2 text-mist/80" id="lora-presets">
                HALO chest strap
              </p>
              <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="lora-presets">
                {(["binary", "text"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={preset === p}
                    onClick={() => setS(haloSettings(p === "binary" ? HALO_BINARY_BYTES : HALO_TEXT_BYTES))}
                    className={cn(
                      "flex min-h-14 flex-col items-start justify-center rounded-xs border px-3 py-2 text-left transition-colors",
                      preset === p ? "border-signal bg-signal/10" : "border-rule-strong hover:border-mist hover:bg-panel-2",
                    )}
                  >
                    <span className="font-mono text-[12px] text-paper">{p === "binary" ? "Binary" : "Text"}</span>
                    <span className="font-mono text-[11px] text-mist">
                      {p === "binary" ? `${HALO_BINARY_BYTES} B · v2` : `about ${HALO_TEXT_BYTES} B · v1`}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <Slider
              label="Payload"
              value={s.payloadBytes}
              min={MIN_PAYLOAD_BYTES}
              max={MAX_PAYLOAD_BYTES}
              onChange={(v) => set("payloadBytes", v)}
              format={(v) => `${v} B`}
              marks={[
                { value: HALO_BINARY_BYTES, label: "62" },
                { value: HALO_TEXT_BYTES, label: "190" },
              ]}
            />

            <Segmented<SpreadingFactor>
              label="Spreading factor"
              value={s.sf}
              options={SPREADING_FACTORS.map((sf) => ({ value: sf, label: `SF${sf}` }))}
              onChange={(v) => set("sf", v)}
              size="sm"
            />

            <Segmented<BandwidthHz>
              label="Bandwidth"
              value={s.bandwidthHz}
              options={BANDWIDTHS_HZ.map((bw) => ({ value: bw, label: `${kHz(bw)} kHz` }))}
              onChange={(v) => set("bandwidthHz", v)}
              size="sm"
            />

            <Segmented<CodingRate>
              label="Coding rate"
              value={s.codingRate}
              options={CODING_RATES.map((cr) => ({ value: cr, label: `4/${cr + 4}`, ariaLabel: `4 over ${cr + 4}` }))}
              onChange={(v) => set("codingRate", v)}
              size="sm"
            />

            <div className="grid grid-cols-2 gap-4">
              <NumberField
                label="Preamble"
                value={s.preambleLength}
                min={MIN_PREAMBLE}
                max={MAX_PREAMBLE}
                unit="sym"
                onChange={(v) => set("preambleLength", v)}
                decrementLabel="Shorter preamble"
                incrementLabel="Longer preamble"
              />
              <Segmented<"explicit" | "implicit">
                label="Header"
                value={s.explicitHeader ? "explicit" : "implicit"}
                options={[
                  { value: "explicit", label: "Explicit" },
                  { value: "implicit", label: "Implicit" },
                ]}
                onChange={(v) => set("explicitHeader", v === "explicit")}
                size="sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Segmented<"on" | "off">
                label="CRC"
                value={s.crc ? "on" : "off"}
                options={[
                  { value: "on", label: "On" },
                  { value: "off", label: "Off" },
                ]}
                onChange={(v) => set("crc", v === "on")}
                size="sm"
              />
              <Segmented<LdroSetting>
                label="Low data rate opt."
                value={s.ldro}
                options={[
                  { value: "auto", label: "Auto", ariaLabel: `Automatic, currently ${ldroAutoNow ? "on" : "off"}` },
                  { value: "on", label: "On" },
                  { value: "off", label: "Off" },
                ]}
                onChange={(v) => set("ldro", v)}
                size="sm"
              />
            </div>

            <p className="mt-auto border-t border-rule pt-4 text-[12px] leading-relaxed text-mist/80">
              Payload 1 to {MAX_PAYLOAD_BYTES} bytes. Preamble {MIN_PREAMBLE} to {fmt(MAX_PREAMBLE)} symbols, plus the 4.25 the modem adds. Auto
              turns low data rate optimisation on when a symbol lasts longer than {LDRO_SYMBOL_MS}&nbsp;ms, the same rule as the LoRa library on
              the chest strap.
            </p>
          </div>
        </div>

        {/* Output */}
        <div className="flex min-w-0 flex-col gap-8 p-5 md:p-6 lg:col-span-8 lg:p-8">
          <Result a={a} s={s} preset={preset} />
          <Timeline a={a} ghost={ghost} ghostLabel={ghostPreset ? PRESET_LABEL[ghostPreset] : null} />
          <Working a={a} s={s} />
          <Channel a={a} ghost={ghost} ghostLabel={ghostPreset ? PRESET_LABEL[ghostPreset] : null} intervalMs={intervalMs} onInterval={setIntervalMs} />
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="min-w-0">
      <dt className="label text-mist/80">{label}</dt>
      <dd className="mt-1 font-mono text-[15px] tabular text-paper">
        {value}
        {unit ? <span className="ml-1 text-[12px] text-mist">{unit}</span> : null}
      </dd>
    </div>
  );
}

function Result({ a, s, preset }: { a: Airtime; s: LoraSettings; preset: Preset | null }) {
  return (
    <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
      <div aria-live="polite" aria-atomic="true">
        <p className="label text-mist/80">
          Time on air{preset ? <span className="text-mist"> · HALO {preset} packet</span> : null}
        </p>
        <p className="mt-2 flex items-baseline gap-2 leading-none text-paper">
          <span className="font-sans text-[clamp(3rem,7.4vw,5.25rem)] font-medium tracking-[-0.045em] tabular">{fmt(a.totalMs, 2)}</span>
          <span className="font-mono text-xl text-mist">ms</span>
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4 xl:gap-x-7">
        <Stat label="Symbol" value={fmt(a.symbolMs, 3)} unit="ms" />
        <Stat label="Symbols" value={fmt(a.preambleSymbols + a.payloadSymbols, 2)} />
        <Stat label="Bit rate" value={fmt(a.bitRate / 1000, 2)} unit="kbit/s" />
        <Stat label="LDRO" value={a.ldro ? "on" : "off"} unit={s.ldro === "auto" ? "auto" : "forced"} />
      </dl>
    </div>
  );
}

/** Longest packet the Send button will play in real time. */
const MAX_PLAY_MS = 30_000;

function axisFor(maxMs: number) {
  const step = niceStep(maxMs, 5);
  const top = Math.ceil((maxMs * 1.02) / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 1000; v += step) ticks.push(v);
  return { top, ticks, step };
}

function Timeline({ a, ghost, ghostLabel }: { a: Airtime; ghost: Airtime | null; ghostLabel: string | null }) {
  const { top, ticks, step } = axisFor(Math.max(a.totalMs, ghost?.totalMs ?? 0));
  const pct = (ms: number) => `${(ms / top) * 100}%`;
  const totalSymbols = a.preambleSymbols + a.payloadSymbols;
  // A tick per symbol, drawn as a fine scale along the bottom edge of the bar.
  const symbolTicks = totalSymbols <= 420;
  const playRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  const hoverTextRef = useRef<HTMLSpanElement>(null);
  const rafRef = useRef(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const play = () => {
    cancelAnimationFrame(rafRef.current);
    const el = playRef.current;
    const clock = clockRef.current;
    if (!el || !clock) return;
    const total = a.totalMs;
    const start = performance.now();
    setPlaying(true);
    const frame = (now: number) => {
      const t = Math.min(total, now - start);
      el.style.left = pct(t);
      clock.textContent = `${fmt(t, 0)} / ${fmt(total, 0)} ms`;
      if (t < total) rafRef.current = requestAnimationFrame(frame);
      else setPlaying(false);
    };
    rafRef.current = requestAnimationFrame(frame);
  };

  const describe = (t: number): string => {
    if (t <= a.preambleMs) return `preamble symbol ${Math.min(Math.ceil(a.preambleSymbols), Math.floor(t / a.symbolMs) + 1)} of ${fmt(a.preambleSymbols, 2)}`;
    if (t <= a.totalMs) return `payload symbol ${Math.min(a.payloadSymbols, Math.floor((t - a.preambleMs) / a.symbolMs) + 1)} of ${a.payloadSymbols}`;
    if (ghost && t <= ghost.totalMs) return "text packet still on air";
    return "channel idle";
  };

  const onHover = (e: ReactPointerEvent<HTMLDivElement>) => {
    const line = hoverRef.current;
    const text = hoverTextRef.current;
    if (!line || !text) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(r.width, Math.max(0, e.clientX - r.left));
    const t = (x / r.width) * top;
    line.style.left = `${x}px`;
    line.dataset.side = x > r.width * 0.62 ? "left" : "right";
    text.textContent = `${fmt(t, 1)} ms · ${describe(t)}`;
    line.hidden = false;
  };

  const ticksSvg: number[] = [];
  if (symbolTicks) {
    for (let k = 1; k < a.preambleSymbols; k++) ticksSvg.push(k * a.symbolMs);
    for (let k = 1; k < a.payloadSymbols; k++) ticksSvg.push(a.preambleMs + k * a.symbolMs);
  }
  const ghostLonger = ghost !== null && ghost.totalMs > a.totalMs;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-4">
        <p className="label text-mist/80">On air, one packet</p>
        <div className="flex items-center gap-3">
          <span ref={clockRef} aria-hidden className={cn("font-mono text-[12px] tabular text-mist", !playing && "invisible")}>
            0 ms
          </span>
          <BenchButton
            onClick={play}
            disabled={playing || a.totalMs > MAX_PLAY_MS}
            title={a.totalMs > MAX_PLAY_MS ? `Longer than ${MAX_PLAY_MS / 1000} s, too long to play` : "Plays the packet at its real length"}
          >
            <svg width="9" height="10" viewBox="0 0 9 10" aria-hidden>
              <path d="M0 0l9 5-9 5z" fill="currentColor" />
            </svg>
            Send
          </BenchButton>
        </div>
      </div>

      <div
        className="relative touch-pan-y"
        onPointerMove={onHover}
        onPointerDown={onHover}
        onPointerLeave={() => {
          if (hoverRef.current) hoverRef.current.hidden = true;
        }}
      >
        {ghost && ghostLonger ? (
          <div aria-hidden className="absolute inset-y-0 left-0 rounded-xs border border-dashed border-ash" style={{ width: pct(ghost.totalMs) }}>
            {ghostLabel ? (
              <span className="absolute inset-y-0 right-3 hidden items-center font-mono text-[11px] text-mist sm:flex">
                {ghostLabel} · {fmt(ghost.totalMs, 1)} ms
              </span>
            ) : null}
          </div>
        ) : null}
        <div
          className="relative flex h-8"
          role="img"
          aria-label={`Preamble ${fmt(a.preambleSymbols, 2)} symbols, ${fmt(a.preambleMs, 2)} ms, then header and payload ${a.payloadSymbols} symbols, ${fmt(a.payloadMs, 2)} ms.`}
        >
          <div className="h-full shrink-0 rounded-l-xs bg-signal-dim" style={{ width: pct(a.preambleMs) }} />
          <div className="h-full w-[2px] shrink-0 bg-panel" />
          <div className="h-full shrink-0 rounded-r-xs bg-signal" style={{ width: `calc(${pct(a.payloadMs)} - 2px)` }} />
          {symbolTicks ? (
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${top} 32`} preserveAspectRatio="none" aria-hidden>
              {ticksSvg.map((x) => (
                <line key={x} x1={x} x2={x} y1={25} y2={32} className="stroke-night" strokeOpacity={0.5} strokeWidth={1} vectorEffect="non-scaling-stroke" shapeRendering="crispEdges" />
              ))}
            </svg>
          ) : null}
        </div>
        {ghost && !ghostLonger ? (
          <div aria-hidden className="absolute -top-2 -bottom-2 w-0 border-l border-dashed border-paper/70" style={{ left: pct(ghost.totalMs) }}>
            {ghostLabel ? (
              <span className="absolute -top-5 left-1.5 hidden whitespace-nowrap font-mono text-[11px] text-mist sm:block">
                {ghostLabel} · {fmt(ghost.totalMs, 1)} ms
              </span>
            ) : null}
          </div>
        ) : null}
        <div ref={playRef} aria-hidden className={cn("absolute -top-1.5 -bottom-1.5 w-[2px] -translate-x-1/2 bg-paper", !playing && "hidden")} style={{ left: 0 }} />
        <div ref={hoverRef} hidden aria-hidden className="group/hover pointer-events-none absolute -top-1.5 -bottom-1.5 w-px bg-paper/80">
          <span
            ref={hoverTextRef}
            className="absolute top-full mt-1.5 whitespace-nowrap rounded-xs border border-rule-strong bg-night px-2 py-1 font-mono text-[11px] tabular text-paper group-data-[side=left]/hover:right-0 group-data-[side=right]/hover:left-0"
          />
        </div>
      </div>

      {/* Axis */}
      <div aria-hidden className="relative mt-5 h-5 border-t border-rule">
        {ticks.map((v, i) => (
          <span
            key={v}
            className={cn("absolute top-0 flex flex-col", i === 0 ? "items-start" : i === ticks.length - 1 ? "-translate-x-full items-end" : "-translate-x-1/2 items-center")}
            style={{ left: pct(v) }}
          >
            <span className="h-1.5 w-px bg-rule-strong" />
            <span
              className={cn(
                "mt-0.5 whitespace-nowrap font-mono text-[10px] tabular text-mist/80",
                i !== 0 && i !== ticks.length - 1 && (i % 2 === 1 || i === ticks.length - 2) && "max-sm:hidden",
              )}
            >
              {fmt(v, step < 1 ? 1 : 0)}
              {i === ticks.length - 1 ? " ms" : ""}
            </span>
          </span>
        ))}
      </div>

      <ul className="mt-5 flex flex-wrap gap-x-6 gap-y-2 font-mono text-[12px] text-mist">
        <li className="flex items-center gap-2">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[1px] bg-signal-dim" />
          Preamble {fmt(a.preambleSymbols, 2)} sym · {fmt(a.preambleMs, 3)} ms
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[1px] bg-signal" />
          Header and payload {a.payloadSymbols} sym · {fmt(a.payloadMs, 3)} ms
        </li>
        {ghost && ghostLabel ? (
          <li className={cn("flex items-center gap-2", ghostLonger ? "sm:hidden" : "")}>
            <span aria-hidden className="h-2.5 w-2.5 rounded-[1px] border border-dashed border-mist" />
            {ghostLabel} · {fmt(ghost.totalMs, 1)} ms
          </li>
        ) : null}
      </ul>
    </div>
  );
}

function Working({ a, s }: { a: Airtime; s: LoraSettings }) {
  const crc = s.crc ? 1 : 0;
  const ih = s.explicitHeader ? 0 : 1;
  const de = a.ldro ? 1 : 0;
  const rows: { label: string; lines: ReactNode[] }[] = [
    {
      label: "Tsym",
      lines: [
        <>
          2^{s.sf} / {kHz(s.bandwidthHz)} kHz = <b className="font-normal text-paper">{fmt(a.symbolMs, 3)} ms</b>
        </>,
      ],
    },
    {
      label: "Preamble",
      lines: [
        <>
          ({s.preambleLength} + 4.25) × {fmt(a.symbolMs, 3)} = <b className="font-normal text-paper">{fmt(a.preambleMs, 3)} ms</b>
        </>,
      ],
    },
    {
      label: "Payload sym",
      lines: [
        <>
          8 + max(ceil((8·{s.payloadBytes} − 4·{s.sf} + 28 + 16·{crc} − 20·{ih}) / (4·({s.sf} − 2·{de}))) · ({s.codingRate} + 4), 0)
        </>,
        <>
          = 8 + max(ceil({a.numerator} / {a.denominator}), 0) · {s.codingRate + 4} = <b className="font-normal text-paper">{a.payloadSymbols}</b>
        </>,
      ],
    },
    {
      label: "Payload",
      lines: [
        <>
          {a.payloadSymbols} × {fmt(a.symbolMs, 3)} = <b className="font-normal text-paper">{fmt(a.payloadMs, 3)} ms</b>
        </>,
      ],
    },
    {
      label: "Total",
      lines: [
        <>
          {fmt(a.preambleMs, 3)} + {fmt(a.payloadMs, 3)} = <b className="font-normal text-paper">{fmt(a.totalMs, 3)} ms</b>
        </>,
      ],
    },
  ];
  return (
    <details className="group rounded-xs border border-rule bg-night/50" open>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span className="label text-mist/80">
          Working <span className="hidden sm:inline">· Semtech SX1276/77/78 datasheet, 4.1.1.7</span>
          <span className="sm:hidden">· SX127x datasheet 4.1.1.7</span>
        </span>
        <span aria-hidden className="font-mono text-[11px] text-mist/80 transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <dl className="overflow-x-auto px-4 pb-4 font-mono text-[12px] leading-relaxed text-mist">
        {rows.map((r) => (
          <div key={r.label} className="grid gap-x-4 py-1 sm:grid-cols-[7.5rem_max-content]">
            <dt className="text-mist/80">{r.label}</dt>
            <dd>
              {r.lines.map((l, i) => (
                <span key={i} className="block break-words sm:whitespace-nowrap">
                  {l}
                </span>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

const INTERVAL_MARKS = [
  { value: HALO_INTERVALS_MS.P0, label: "P0" },
  { value: HALO_INTERVALS_MS.P1, label: "P1" },
  { value: HALO_INTERVALS_MS.P2, label: "P2" },
];

function Channel({
  a,
  ghost,
  ghostLabel,
  intervalMs,
  onInterval,
}: {
  a: Airtime;
  ghost: Airtime | null;
  ghostLabel: string | null;
  intervalMs: number;
  onInterval: (ms: number) => void;
}) {
  const occ = channelOccupancy(a.totalMs, intervalMs);
  const ghostOcc = ghost ? channelOccupancy(ghost.totalMs, intervalMs) : null;
  const windowMs = Math.max(10_000, intervalMs * 2);
  const overlap = occ >= 1;
  const idleMs = intervalMs - a.totalMs;

  return (
    <div>
      <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-end">
        <Slider
          label="Send interval"
          value={intervalMs}
          min={200}
          max={10_000}
          step={100}
          onChange={onInterval}
          format={(v) => `${fmt(v / 1000, 1)} s`}
          marks={INTERVAL_MARKS}
        />
        <dl className="grid grid-cols-3 gap-4">
          <div className="flex flex-col justify-between">
            <dt className="label text-mist/80">Channel busy</dt>
            <dd className={cn("mt-1 font-mono text-2xl tabular", overlap ? "text-p0" : "text-paper")}>
              {overlap ? "100+" : fmt(occ * 100, 1)}
              <span className="ml-0.5 text-sm text-mist">%</span>
            </dd>
          </div>
          <div className="flex flex-col justify-between">
            <dt className="label text-mist/80">Idle gap</dt>
            <dd className="mt-1 font-mono text-2xl tabular text-paper">
              {idleMs > 0 ? fmt(idleMs, 0) : "0"}
              <span className="ml-0.5 text-sm text-mist">ms</span>
            </dd>
          </div>
          <div className="flex flex-col justify-between">
            <dt className="label text-mist/80">{ghostLabel ? (ghostLabel.startsWith("Text") ? "Text packet" : "Binary packet") : "Max rate"}</dt>
            <dd className="mt-1 font-mono text-2xl tabular text-mist">
              {ghostOcc !== null ? (ghostOcc >= 1 ? "100+" : fmt(ghostOcc * 100, 1)) : fmt(1000 / a.totalMs, 2)}
              <span className="ml-0.5 text-sm text-mist/80">{ghostOcc !== null ? "%" : "/s"}</span>
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-5 space-y-1.5" role="img" aria-label={`Channel over ${fmt(windowMs / 1000, 0)} seconds: busy ${overlap ? "all the time, packets overlap" : `${fmt(occ * 100, 1)} percent`}.`}>
        <ChannelLane airtimeMs={a.totalMs} intervalMs={intervalMs} windowMs={windowMs} tone="signal" label="This packet" />
        {ghost && ghostLabel ? <ChannelLane airtimeMs={ghost.totalMs} intervalMs={intervalMs} windowMs={windowMs} tone="ghost" label={ghostLabel} /> : null}
        <div aria-hidden className="flex gap-3 pt-1 font-mono text-[10px] text-mist/80">
          <span className="hidden w-40 shrink-0 md:block" />
          <span className="flex flex-1 justify-between">
            <span>0 s</span>
            <span>{fmt(windowMs / 1000, 0)} s</span>
          </span>
        </div>
      </div>
      {overlap ? (
        <p className="mt-3 font-mono text-[12px] text-p0">Each packet takes longer than the interval, so the next one is due before it ends.</p>
      ) : null}
    </div>
  );
}

function ChannelLane({
  airtimeMs,
  intervalMs,
  windowMs,
  tone,
  label,
}: {
  airtimeMs: number;
  intervalMs: number;
  windowMs: number;
  tone: "signal" | "ghost";
  label: string;
}) {
  const blocks: number[] = [];
  for (let t = 0; t < windowMs && blocks.length < 400; t += intervalMs) blocks.push(t);
  return (
    <div className="flex flex-col gap-1 md:flex-row md:items-center md:gap-3">
      <span className="w-40 shrink-0 truncate font-mono text-[11px] text-mist">{label}</span>
      <svg className="h-4 w-full min-w-0 md:flex-1" viewBox={`0 0 ${windowMs} 16`} preserveAspectRatio="none" aria-hidden>
        <rect x={0} y={7.5} width={windowMs} height={1} className="fill-rule" />
        {blocks.map((t) => (
          <rect
            key={t}
            x={t}
            y={2}
            width={Math.min(airtimeMs, windowMs - t)}
            height={12}
            className={tone === "signal" ? "fill-signal stroke-panel" : "fill-ash stroke-panel"}
            fillOpacity={tone === "signal" ? 0.95 : 0.55}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </div>
  );
}
