"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Bench controls. Each one wraps a native input (radio, range, number) so
 * keyboard use, screen readers and form semantics come from the browser;
 * the styling sits on top.
 */

export interface SegmentOption<T extends string | number> {
  value: T;
  label: ReactNode;
  /** Accessible name when the label is terse (e.g. "4/5"). */
  ariaLabel?: string;
}

export function Segmented<T extends string | number>(props: {
  label: string;
  value: T;
  options: ReadonlyArray<SegmentOption<T>>;
  onChange: (value: T) => void;
  className?: string;
  /** Visually hide the legend (it stays available to screen readers). */
  hideLabel?: boolean;
  size?: "sm" | "md";
}) {
  const name = useId();
  const { label, value, options, onChange, className, hideLabel, size = "md" } = props;
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className={cn("label mb-2 text-mist/80", hideLabel && "sr-only")}>{label}</legend>
      <div className="flex rounded-xs border border-rule bg-night/40">
        {options.map((o, i) => (
          <label
            key={String(o.value)}
            className={cn(
              "relative flex flex-1 cursor-pointer select-none items-center justify-center whitespace-nowrap font-mono tabular text-mist transition-colors",
              size === "sm" ? "h-8 px-2 text-xs" : "h-9 px-2.5 text-[13px]",
              i > 0 && "border-l border-rule",
              "hover:text-paper",
              "has-[:checked]:bg-panel-2 has-[:checked]:text-paper",
              "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-signal after:opacity-0 has-[:checked]:after:opacity-100",
              "has-[:focus-visible]:z-10 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-signal",
            )}
          >
            <input
              type="radio"
              name={name}
              value={String(o.value)}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              aria-label={o.ariaLabel}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const THUMB = 16;

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  /** Text for the readout and for aria-valuetext. */
  format?: (value: number) => string;
  className?: string;
  /** Marks under the track, as fractions of the range with a label. */
  marks?: ReadonlyArray<{ value: number; label: string }>;
}) {
  const id = useId();
  const { label, value, min, max, step = 1, onChange, format = (v) => String(v), className, marks } = props;
  const p = max > min ? (Math.min(max, Math.max(min, value)) - min) / (max - min) : 0;
  const at = (q: number) => `calc(${THUMB / 2}px + (100% - ${THUMB}px) * ${q})`;
  const text = format(value);
  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="label text-mist/80">
          {label}
        </label>
        <output htmlFor={id} className="font-mono text-[13px] tabular text-paper">
          {text}
        </output>
      </div>
      <div className="relative mt-1.5 h-6">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.currentTarget.value))}
          aria-valuetext={text}
          className={cn(
            "peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer appearance-none bg-transparent opacity-0",
            "[&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-moz-range-thumb]:size-4",
          )}
        />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-rule-strong" />
        <div
          className="pointer-events-none absolute left-0 top-1/2 h-[2px] -translate-y-1/2 bg-signal"
          style={{ width: at(p) }}
        />
        {marks?.map((m) => {
          const q = (m.value - min) / (max - min);
          return (
            <div
              key={m.label}
              aria-hidden
              className="pointer-events-none absolute top-1/2 h-2 w-px -translate-y-1/2 bg-ash"
              style={{ left: at(q) }}
            />
          );
        })}
        <div
          className={cn(
            "pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-paper bg-night transition-transform",
            "peer-hover:scale-110 peer-active:scale-110",
            "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-signal",
          )}
          style={{ left: at(p) }}
        />
      </div>
      {marks && marks.length > 0 ? (
        <div aria-hidden className="relative h-4">
          {marks.map((m) => {
            const q = (m.value - min) / (max - min);
            return (
              <span
                key={m.label}
                className="absolute top-0 -translate-x-1/2 whitespace-nowrap font-mono text-[10px] tracking-wide text-mist/80"
                style={{ left: at(q) }}
              >
                {m.label}
              </span>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function NumberField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
  decrementLabel: string;
  incrementLabel: string;
  className?: string;
}) {
  const id = useId();
  const { label, value, min, max, step = 1, unit, onChange, decrementLabel, incrementLabel, className } = props;
  // A draft lets people type freely; the value commits when it parses and is in range.
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const commit = (raw: string) => {
    const v = Number(raw);
    if (raw.trim() !== "" && Number.isFinite(v)) onChange(clamp(v));
    setDraft(null);
  };
  const btn =
    "flex w-9 shrink-0 items-center justify-center text-mist transition-colors hover:bg-panel-2 hover:text-paper disabled:cursor-not-allowed disabled:opacity-35 focus-visible:z-10";
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="label mb-2 block text-mist/80">
        {label}
      </label>
      <div className="flex h-9 items-stretch rounded-xs border border-rule bg-night/40">
        <button type="button" aria-label={decrementLabel} className={btn} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M1 5h8" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
        <div className="relative flex min-w-0 flex-1 items-center border-x border-rule">
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={step}
            value={draft ?? String(value)}
            onChange={(e) => {
              const raw = e.currentTarget.value;
              setDraft(raw);
              const v = Number(raw);
              if (raw.trim() !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(clamp(v));
            }}
            onBlur={(e) => commit(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit(e.currentTarget.value);
            }}
            className="h-full w-full min-w-0 appearance-none bg-transparent px-2 text-center font-mono text-[13px] tabular text-paper outline-none [appearance:textfield] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          {unit ? <span className="pointer-events-none pr-2.5 font-mono text-[11px] text-mist/80">{unit}</span> : null}
        </div>
        <button type="button" aria-label={incrementLabel} className={btn} disabled={value >= max} onClick={() => onChange(clamp(value + step))}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M1 5h8M5 1v8" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export function Switch(props: { label: string; checked: boolean; onChange: (checked: boolean) => void; className?: string }) {
  const { label, checked, onChange, className } = props;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn("group inline-flex items-center gap-2.5 text-left", className)}
    >
      <span
        aria-hidden
        className={cn(
          "relative h-4 w-7 shrink-0 rounded-full border transition-colors",
          checked ? "border-signal bg-signal/20" : "border-rule-strong bg-night",
        )}
      >
        <span
          className={cn(
            "absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full transition-[left,background-color]",
            checked ? "left-[13px] bg-signal" : "left-[2px] bg-mist",
          )}
        />
      </span>
      <span className="label text-mist group-hover:text-paper">{label}</span>
    </button>
  );
}

export function BenchButton(props: {
  children: ReactNode;
  onClick: () => void;
  variant?: "primary" | "quiet";
  className?: string;
  disabled?: boolean;
  ariaPressed?: boolean;
  title?: string;
}) {
  const { children, onClick, variant = "quiet", className, disabled, ariaPressed, title } = props;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={ariaPressed}
      title={title}
      className={cn(
        "inline-flex h-9 items-center justify-center gap-2 rounded-xs border px-3.5 font-mono text-[12px] uppercase tracking-[0.08em] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        variant === "primary"
          ? "border-signal bg-signal text-night hover:brightness-110"
          : "border-rule-strong text-paper hover:border-mist hover:bg-panel-2",
        className,
      )}
    >
      {children}
    </button>
  );
}
