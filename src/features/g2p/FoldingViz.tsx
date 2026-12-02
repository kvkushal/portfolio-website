"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { gsap } from "@/lib/motion/gsap";
import { useSite } from "@/lib/store";
import { cn } from "@/lib/utils";
import { INVENTORY, inventorySymbol } from "./data/inventory";
import { FAMILIES, foldInventory, foldSymbol, RULES, rulesIn, type FamilyId } from "./data/rules";
import { frameAt, LAYOUTS, mergesPerFamily, type Frame, type FoldLayout, type LayoutKind } from "./fold-plan";
import { scriptClass } from "./fonts";

export interface FoldingVizProps {
  /** 0..1. Scrubs the fold: the four families fold in order. */
  progress?: number;
  /**
   * Polled every frame instead of `progress`. Use it for scroll-driven
   * progress so the parent never re-renders per frame.
   */
  getProgress?: () => number;
  /** Loop the fold gently while the component is on screen. */
  autoplay?: boolean;
  /** Pauses autoplay when false. Defaults to true. */
  active?: boolean;
  /** Inventory symbols to mark with their class, e.g. the ones a word folded. */
  highlight?: readonly string[];
  /** Show the "Phoneme inventory" title. Turn off inside a titled panel. Default true. */
  showTitle?: boolean;
  className?: string;
}

const TOTAL = INVENTORY.length;
const MERGES = mergesPerFamily();
const C_REST = [52, 58, 67] as const; // rule-strong #343a43
const C_ACCENT = [255, 90, 31] as const; // signal #ff5a1f
function mix(t: number): string {
  const c = (i: 0 | 1 | 2) => Math.round(C_REST[i] + (C_ACCENT[i] - C_REST[i]) * t);
  return `rgb(${c(0)} ${c(1)} ${c(2)})`;
}

/** Autoplay cycle in seconds: fold, hold, fade out, fade back in at the start, rest. */
const LOOP = { fold: 9.5, hold: 2.8, fadeOut: 0.45, fadeIn: 0.45, rest: 0.8 };
const LOOP_TOTAL = LOOP.fold + LOOP.hold + LOOP.fadeOut + LOOP.fadeIn + LOOP.rest;

function loopState(t: number): { p: number; opacity: number } {
  let x = t % LOOP_TOTAL;
  if (x < LOOP.fold) return { p: x / LOOP.fold, opacity: 1 };
  x -= LOOP.fold;
  if (x < LOOP.hold) return { p: 1, opacity: 1 };
  x -= LOOP.hold;
  if (x < LOOP.fadeOut) return { p: 1, opacity: 1 - x / LOOP.fadeOut };
  x -= LOOP.fadeOut;
  if (x < LOOP.fadeIn) return { p: 0, opacity: x / LOOP.fadeIn };
  return { p: 0, opacity: 1 };
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

function formatDelta(count: number): string {
  const pct = ((TOTAL - count) / TOTAL) * 100;
  return pct === 0 ? "" : `−${pct.toFixed(1)}%`;
}

interface TokenNodes {
  g: SVGGElement;
  rect: SVGRectElement;
  sym: SVGTextElement;
  letter: SVGTextElement;
  relabel?: SVGTextElement;
}

type Register = (kind: LayoutKind, symbol: string, part: keyof TokenNodes, node: SVGElement | null) => void;

/* ------------------------------------------------------------------ chart */

const CLASSES = foldInventory(INVENTORY.map((s) => s.symbol));
const COUNT = new Intl.NumberFormat("en-US");

/** Hover text: the symbol, its letter, how often the lexicon uses it, its fold. */
function tokenTitle(symbol: string): string {
  const sym = inventorySymbol(symbol);
  if (!sym) return symbol;
  const letter = sym.letter.replace("◌", "");
  const base = `${symbol} ${letter} · ${COUNT.format(sym.count)} occurrences in the lexicon`;
  const rule = RULES.find((r) => r.from === symbol);
  if (rule) return `${base} · folds into ${rule.to}`;
  const cls = CLASSES.find((c) => c.label === symbol);
  return cls && cls.members.length > 1 ? `${base} · class ${cls.members.join(", ")}` : base;
}

interface ChartProps {
  layout: FoldLayout;
  initialP: number;
  /** Class labels to mark. */
  marked: ReadonlySet<string>;
  register: Register;
  className?: string;
}

const PAD = 6;

const FoldChart = memo(function FoldChart({ layout, initialP, marked, register, className }: ChartProps) {
  const { spec, kind } = layout;
  const frame = frameAt(layout, initialP);
  // Deeper members first so each class target paints on top of its stack.
  const ordered = [...layout.tokens].sort(
    (a, b) => a.line - b.line || a.classLabel.localeCompare(b.classLabel) || b.depth - a.depth,
  );
  const symSize = kind === "wide" ? 12.5 : 11.5;
  const letterSize = kind === "wide" ? 14 : 13;

  return (
    <svg
      viewBox={`${-PAD} ${-PAD} ${layout.width + PAD * 2} ${layout.height + PAD * 2}`}
      className={cn("h-auto w-full overflow-visible", className)}
      style={{ maxWidth: (layout.width + PAD * 2) * (kind === "wide" ? 1.12 : 1.2) }}
      aria-hidden="true"
      focusable="false"
    >
      {layout.labels.map((l) => (
        <text
          key={l.text}
          data-row-label={l.families.join(" ")}
          x={l.x}
          y={l.y}
          dominantBaseline="middle"
          className="label fill-mist/80 transition-[fill] duration-300 data-on:fill-paper"
          style={{ fontSize: kind === "wide" ? 10 : 9.5 }}
        >
          {l.text}
        </text>
      ))}
      {ordered.map((tok) => {
        const sym = inventorySymbol(tok.symbol);
        const f = frame.tokens.get(tok.symbol);
        if (!sym || !f) return null;
        // Signs on a dotted circle need more size to read.
        const isSign = sym.letter.startsWith("◌");
        return (
          <g key={tok.symbol} ref={(n) => register(kind, tok.symbol, "g", n)} transform={`translate(${f.x} ${f.y})`}>
            <title>{tokenTitle(tok.symbol)}</title>
            <rect
              ref={(n) => register(kind, tok.symbol, "rect", n)}
              width={spec.chipW}
              height={spec.chipH}
              rx={2}
              className="fill-panel-2"
              stroke={mix(f.accent)}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <text
              ref={(n) => register(kind, tok.symbol, "sym", n)}
              x={spec.chipW / 2}
              y={spec.chipH * 0.36}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-paper font-mono"
              style={{ fontSize: symSize }}
              opacity={f.text * (1 - f.relabel)}
            >
              {tok.symbol}
            </text>
            {tok.symbol === "ee" ? (
              <text
                ref={(n) => register(kind, tok.symbol, "relabel", n)}
                x={spec.chipW / 2}
                y={spec.chipH * 0.36}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-paper font-mono"
                style={{ fontSize: symSize }}
                opacity={f.relabel}
              >
                e
              </text>
            ) : null}
            <text
              ref={(n) => register(kind, tok.symbol, "letter", n)}
              x={spec.chipW / 2}
              y={spec.chipH * (isSign ? 0.76 : 0.72)}
              textAnchor="middle"
              dominantBaseline="middle"
              className={cn("fill-mist", scriptClass(sym.script))}
              style={{ fontSize: isSign ? letterSize + 2 : letterSize }}
              opacity={f.text}
            >
              {sym.letter}
            </text>
            {tok.depth === 0 && marked.has(tok.classLabel) ? (
              <circle cx={spec.chipW - 5} cy={5} r={2.25} className="fill-signal" />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
});

/* ------------------------------------------------------------------- viz */

type Mode = "static" | "driven" | "auto";

/**
 * The 57-symbol inventory folding into 39 classes. The four rule families
 * fold in order as progress goes from 0 to 1; each folded symbol tucks under
 * its class and the row closes up. Under reduced motion it shows the final
 * classes with a toggle to compare against the 57 symbols.
 */
export function FoldingViz({
  progress,
  getProgress,
  autoplay = false,
  active = true,
  highlight,
  showTitle = true,
  className,
}: FoldingVizProps) {
  const reduced = useSite((s) => s.reducedMotion);
  const driven = getProgress !== undefined || progress !== undefined;
  const mode: Mode = reduced ? "static" : driven ? "driven" : autoplay ? "auto" : "static";
  const [view, setView] = useState<"before" | "after">("after");
  const [initialP] = useState(() =>
    getProgress ? 0 : progress !== undefined ? clamp01(progress) : autoplay ? 0 : 1,
  );
  const initialFrame = useMemo(() => frameAt(LAYOUTS.wide, initialP), [initialP]);

  const highlightKey = (highlight ?? []).join(" ");
  const marked = useMemo(
    () => new Set(highlightKey.split(" ").filter(Boolean).map(foldSymbol)),
    [highlightKey],
  );
  const markedRules = useMemo(() => new Set(highlightKey.split(" ").filter(Boolean)), [highlightKey]);

  const titleId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const chartsRef = useRef<HTMLDivElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const unitRef = useRef<HTMLSpanElement>(null);
  const deltaRef = useRef<HTMLSpanElement>(null);
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const nodes = useRef<Record<LayoutKind, Map<string, Partial<TokenNodes>>>>({ wide: new Map(), narrow: new Map() });
  const lastP = useRef(-1);
  const lastStates = useRef("");
  const visible = useRef(true);
  /** Which chart is displayed; mirrors the @[30rem] query on the figure. */
  const shown = useRef<LayoutKind | "both">("both");

  const register = useCallback<Register>((kind, symbol, part, node) => {
    if (!node) return;
    const map = nodes.current[kind];
    map.set(symbol, { ...map.get(symbol), [part]: node });
  }, []);

  const writeStates = useCallback((frame: Frame, force: boolean) => {
    const root = rootRef.current;
    const states = frame.rules.join() + FAMILIES.map((f) => frame.families[f.id]).join();
    if (!root || (!force && states === lastStates.current)) return;
    lastStates.current = states;
    root.querySelectorAll<HTMLElement>("[data-rule]").forEach((el) => {
      el.dataset.state = frame.rules[Number(el.dataset.rule)];
    });
    root.querySelectorAll<HTMLElement>("[data-family]").forEach((el) => {
      el.dataset.state = frame.families[el.dataset.family as FamilyId];
    });
    root.querySelectorAll<SVGTextElement>("[data-row-label]").forEach((el) => {
      const on = (el.dataset.rowLabel ?? "")
        .split(" ")
        .some((f) => f && frame.families[f as FamilyId] === "active");
      if (on) el.dataset.on = "";
      else delete el.dataset.on;
    });
  }, []);

  const apply = useCallback(
    (p: number, force = false) => {
      if (!force && Math.abs(p - lastP.current) < 1e-5) return;
      lastP.current = p;
      let frame: Frame | null = null;
      const kinds: readonly LayoutKind[] = shown.current === "both" ? ["wide", "narrow"] : [shown.current];
      for (const kind of kinds) {
        frame = frameAt(LAYOUTS[kind], p);
        for (const [symbol, f] of frame.tokens) {
          const n = nodes.current[kind].get(symbol);
          if (!n?.g || !n.rect || !n.sym || !n.letter) continue;
          n.g.setAttribute("transform", `translate(${f.x.toFixed(2)} ${f.y.toFixed(2)})`);
          n.rect.setAttribute("stroke", mix(f.accent));
          n.sym.setAttribute("opacity", (f.text * (1 - f.relabel)).toFixed(3));
          n.letter.setAttribute("opacity", f.text.toFixed(3));
          n.relabel?.setAttribute("opacity", f.relabel.toFixed(3));
        }
      }
      if (!frame) return;
      if (countRef.current) countRef.current.textContent = String(frame.count);
      if (unitRef.current) unitRef.current.textContent = frame.count === TOTAL ? "symbols" : "classes";
      if (deltaRef.current) deltaRef.current.textContent = formatDelta(frame.count);
      if (summaryRef.current) summaryRef.current.style.opacity = clamp01((p - 0.92) / 0.05).toFixed(3);
      writeStates(frame, force);
    },
    [writeStates],
  );

  // Static: show the chosen view. Reduced motion swaps without movement.
  useLayoutEffect(() => {
    if (mode !== "static") return;
    if (chartsRef.current) chartsRef.current.style.opacity = "1";
    const target = view === "after" ? 1 : 0;
    if (reduced || lastP.current < 0) {
      apply(target, true);
      return;
    }
    const proxy = { p: lastP.current };
    const tween = gsap.to(proxy, { p: target, duration: 1.6, ease: "none", onUpdate: () => apply(proxy.p) });
    return () => {
      tween.kill();
    };
  }, [mode, view, reduced, apply]);

  // Driven by the progress prop.
  useLayoutEffect(() => {
    if (mode !== "driven" || getProgress || progress === undefined) return;
    if (chartsRef.current) chartsRef.current.style.opacity = "1";
    apply(clamp01(progress));
  }, [mode, progress, getProgress, apply]);

  // Only the displayed chart is updated each frame.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !("ResizeObserver" in window)) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const ro = new ResizeObserver(([entry]) => {
      const next: LayoutKind = entry.contentRect.width >= 30 * rem ? "wide" : "narrow";
      if (next === shown.current) return;
      shown.current = next;
      if (lastP.current >= 0) apply(lastP.current, true);
    });
    ro.observe(root);
    return () => ro.disconnect();
  }, [apply]);

  // Marks re-render the charts; put the current frame back on the nodes.
  useLayoutEffect(() => {
    if (lastP.current >= 0) apply(lastP.current, true);
  }, [marked, apply]);

  // Autoplay or getProgress: one ticker, paused off screen and in hidden tabs.
  useEffect(() => {
    if (mode === "static" || (mode === "driven" && !getProgress)) return;
    const root = rootRef.current;
    const charts = chartsRef.current;
    let io: IntersectionObserver | null = null;
    if (root && "IntersectionObserver" in window) {
      io = new IntersectionObserver(([entry]) => {
        visible.current = entry.isIntersecting;
      });
      io.observe(root);
    }
    let t = 0;
    const tick = (_time: number, deltaMs: number) => {
      if (document.hidden || !visible.current) return;
      if (getProgress) {
        apply(clamp01(getProgress()));
        return;
      }
      if (!active) return;
      t += Math.min(deltaMs, 100) / 1000;
      const s = loopState(t);
      apply(s.p);
      if (charts) charts.style.opacity = s.opacity.toFixed(3);
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      io?.disconnect();
      if (charts) charts.style.opacity = "1";
    };
  }, [mode, getProgress, active, apply]);

  return (
    <figure ref={rootRef} aria-labelledby={titleId} className={cn("@container max-w-[56rem]", className)}>
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-5">
        <div>
          <p id={titleId} className={cn("label text-mist", !showTitle && "visually-hidden")}>
            Phoneme inventory
          </p>
          <p className={cn("text-sm text-mist", showTitle && "mt-1.5")}>19 folding rules in 4 families</p>
        </div>
        <div className="flex items-end gap-3" aria-hidden="true">
          <span ref={countRef} className="font-mono text-[2.5rem] leading-[0.78] text-paper tabular">
            {initialFrame.count}
          </span>
          <span className="flex flex-col gap-1.5">
            <span ref={deltaRef} className="h-3 font-mono text-xs leading-none text-signal tabular">
              {formatDelta(initialFrame.count)}
            </span>
            <span ref={unitRef} className="label leading-none text-mist">
              {initialFrame.count === TOTAL ? "symbols" : "classes"}
            </span>
          </span>
        </div>
      </header>

      <div className="flex flex-col gap-x-7 gap-y-6 @[38rem]:flex-row">
        <div className="min-w-0 flex-1 @[38rem]:max-w-[38rem]">
          <div ref={chartsRef}>
            <FoldChart
              layout={LAYOUTS.wide}
              initialP={initialP}
              marked={marked}
              register={register}
              className="hidden @[30rem]:block"
            />
            <FoldChart
              layout={LAYOUTS.narrow}
              initialP={initialP}
              marked={marked}
              register={register}
              className="block @[30rem]:hidden"
            />
          </div>
          <p
            ref={summaryRef}
            className="mt-4 font-mono text-xs text-mist tabular"
            style={{ opacity: initialP >= 0.97 ? 1 : 0 }}
            aria-hidden="true"
          >
            39 classes: 22 singletons, 16 pairs, 1 triple
          </p>
        </div>

        <ol className="grid content-start gap-x-6 gap-y-5 border-t border-rule pt-5 @[26rem]:grid-cols-2 @[38rem]:w-52 @[38rem]:shrink-0 @[38rem]:grid-cols-1 @[38rem]:border-t-0 @[38rem]:border-l @[38rem]:pt-0 @[38rem]:pl-6 @[60rem]:w-64">
          {FAMILIES.map((fam, fi) => (
            <li key={fam.id} data-family={fam.id} data-state="pending" className="group/fam">
              <p className="flex items-baseline justify-between gap-3">
                <span className="text-[13px] text-mist transition-colors duration-300 group-data-[state=active]/fam:text-paper">
                  <span className="mr-2 font-mono text-[11px] tabular">{fi + 1}</span>
                  {fam.label}
                </span>
                <span className="font-mono text-[11px] text-mist tabular">&minus;{MERGES[fam.id]}</span>
              </p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {rulesIn(fam.id).map((r) => (
                  <li
                    key={r.from}
                    data-rule={RULES.indexOf(r)}
                    data-state="pending"
                    data-mark={markedRules.has(r.from) ? "" : undefined}
                    className={cn(
                      "rounded-xs border px-1.5 py-0.5 font-mono text-[11px] leading-4 whitespace-nowrap transition-colors duration-200",
                      "border-rule text-mist/80",
                      "data-[state=active]:border-signal data-[state=active]:text-signal",
                      "data-[state=done]:border-rule-strong data-[state=done]:text-paper",
                      "data-mark:shadow-[inset_0_-2px_0_var(--color-signal)]",
                    )}
                  >
                    {r.from}
                    <Arrow />
                    {r.to}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>

      {mode === "static" ? (
        <div className="mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Compare the inventories">
          <span className="label mr-1 text-mist">Show</span>
          {(["before", "after"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "rounded-xs border px-2.5 py-1 font-mono text-xs transition-colors",
                view === v
                  ? "border-signal text-paper"
                  : "border-rule text-mist hover:border-rule-strong hover:text-paper",
              )}
            >
              {v === "before" ? "57 symbols" : "39 classes"}
            </button>
          ))}
        </div>
      ) : null}

      <FoldTable />
    </figure>
  );
}

/**
 * Small arrow drawn in SVG: the mono font's subset has no arrow glyph, and a
 * fallback font would not match. Pass className to replace the default size.
 */
export function Arrow({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 12 8"
      className={cn("inline-block", className ?? "mx-1 h-[0.55em] w-[0.85em] align-[0.05em]")}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M0.5 4h10M7.5 1l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.7" />
    </svg>
  );
}

/** The same content as a table for screen readers. */
function FoldTable() {
  return (
    <table className="visually-hidden">
      <caption>
        Phoneme folding: 19 rules fold 57 symbols into 39 classes (22 singletons, 16 pairs and 1 triple), a cut of
        31.6%.
      </caption>
      <thead>
        <tr>
          <th scope="col">Family</th>
          <th scope="col">Symbol</th>
          <th scope="col">Folds into</th>
        </tr>
      </thead>
      <tbody>
        {RULES.map((r) => {
          const from = inventorySymbol(r.from);
          return (
            <tr key={r.from}>
              <td>{FAMILIES.find((f) => f.id === r.family)?.label}</td>
              <td>
                {r.from}
                {from ? ` (${from.letter.replace("◌", "")})` : ""}
              </td>
              <td>{r.to}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
