"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import { gsap } from "@/lib/motion/gsap";
import { useSite } from "@/lib/store";
import { cn } from "@/lib/utils";
import { EXAMPLES, exampleById, LANGUAGES, type G2PExample } from "./data/examples";
import { family, type FoldingRule } from "./data/rules";
import { ExamplePicker } from "./ExamplePicker";
import { Arrow } from "./FoldingViz";
import { scriptClass } from "./fonts";
import { Scope, type ScopeHandle } from "./Scope";
import { synthesize } from "./synth";

export interface WordToPhonemesHandle {
  /** Run the conversion for the current word again. */
  transmit: () => void;
}

export interface WordToPhonemesProps {
  className?: string;
  /** Controlled word id (see EXAMPLES). */
  exampleId?: string;
  defaultExampleId?: string;
  onExampleChange?: (id: string) => void;
  /** Show the built-in word list. Default true. */
  showPicker?: boolean;
  /** When false, nothing animates and the final state shows. Default true. */
  active?: boolean;
  /** Synthetic speech level 0..1, called every frame while the waveform plays. */
  onLevel?: (level: number) => void;
  /** True while the waveform plays. */
  onTransmitChange?: (transmitting: boolean) => void;
  ref?: Ref<WordToPhonemesHandle>;
}

const SCRAMBLE_CHARS = "abcdeghijklmnopqrstuwxyz";

/** Put every token back to its final text (ScrambleText does not revert). */
function restoreTokens(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>("[data-final]").forEach((el) => {
    const text = el.querySelector("[data-text]");
    const final = el.dataset.final ?? "";
    if (text && text.textContent !== final) text.textContent = final;
  });
}

/** Changes in a word, one entry per distinct rule. */
function distinctRules(example: G2PExample): FoldingRule[] {
  const seen = new Map<string, FoldingRule>();
  for (const c of example.changes) seen.set(c.rule.from, c.rule);
  return [...seen.values()];
}

/*
 * The side-by-side gloss needs room; below that width the word shows as a
 * table, one syllable per row. Widths are estimates of the rendered tokens.
 */
const tokenWidth = (symbol: string) => Math.max(24, symbol.length * 7.3 + 9);
const rowWidth = (symbols: readonly string[]) =>
  symbols.reduce((w, s) => w + tokenWidth(s), 0) + 4 * Math.max(0, symbols.length - 1);

function glossWidth(example: G2PExample): number {
  const columns = example.segments.map((s) => Math.max(rowWidth(s.phonemes), rowWidth(s.folded), 30));
  // 12 px of padding between columns, a 1 px rule, the label column and its gap.
  const padding = 12 * Math.max(0, columns.length - 1) + 6 + columns.length;
  return columns.reduce((a, b) => a + b, 0) + padding + 74 + 12;
}

/** Static class names so Tailwind sees them. min = container width in rem. */
const GLOSS_BREAKPOINTS = [
  { min: 16, gloss: "@[16rem]:flex", table: "@[16rem]:hidden" },
  { min: 17, gloss: "@[17rem]:flex", table: "@[17rem]:hidden" },
  { min: 18, gloss: "@[18rem]:flex", table: "@[18rem]:hidden" },
  { min: 19, gloss: "@[19rem]:flex", table: "@[19rem]:hidden" },
  { min: 20, gloss: "@[20rem]:flex", table: "@[20rem]:hidden" },
  { min: 21, gloss: "@[21rem]:flex", table: "@[21rem]:hidden" },
  { min: 22, gloss: "@[22rem]:flex", table: "@[22rem]:hidden" },
  { min: 23, gloss: "@[23rem]:flex", table: "@[23rem]:hidden" },
  { min: 24, gloss: "@[24rem]:flex", table: "@[24rem]:hidden" },
  { min: 25, gloss: "@[25rem]:flex", table: "@[25rem]:hidden" },
  { min: 26, gloss: "@[26rem]:flex", table: "@[26rem]:hidden" },
  { min: 27, gloss: "@[27rem]:flex", table: "@[27rem]:hidden" },
  { min: 28, gloss: "@[28rem]:flex", table: "@[28rem]:hidden" },
  { min: 29, gloss: "@[29rem]:flex", table: "@[29rem]:hidden" },
  { min: 30, gloss: "@[30rem]:flex", table: "@[30rem]:hidden" },
  { min: 31, gloss: "@[31rem]:flex", table: "@[31rem]:hidden" },
  { min: 32, gloss: "@[32rem]:flex", table: "@[32rem]:hidden" },
  { min: 34, gloss: "@[34rem]:flex", table: "@[34rem]:hidden" },
  { min: 36, gloss: "@[36rem]:flex", table: "@[36rem]:hidden" },
] as const;

function glossBreakpoint(example: G2PExample) {
  const rem = (glossWidth(example) * 1.02) / 16;
  return GLOSS_BREAKPOINTS.find((b) => b.min >= rem) ?? GLOSS_BREAKPOINTS[GLOSS_BREAKPOINTS.length - 1];
}

/**
 * One example word through the G2P pipeline: the written word, its
 * graphemes, its 57-symbol phonemes as the lexicon lists them, the same
 * phonemes after folding, and a synthetic waveform of the spoken word.
 */
export function WordToPhonemes({
  className,
  exampleId,
  defaultExampleId,
  onExampleChange,
  showPicker = true,
  active = true,
  onLevel,
  onTransmitChange,
  ref,
}: WordToPhonemesProps) {
  const reduced = useSite((s) => s.reducedMotion);
  const [internalId, setInternalId] = useState(defaultExampleId ?? EXAMPLES[0].id);
  const id = exampleId ?? internalId;
  const example = exampleById(id) ?? EXAMPLES[0];
  const lang = LANGUAGES[example.lang];
  const synth = useMemo(() => synthesize(example.segments, example.id), [example]);
  const rules = useMemo(() => distinctRules(example), [example]);
  const bp = glossBreakpoint(example);

  const rootRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef<ScopeHandle>(null);
  const ctxRef = useRef<gsap.Context | null>(null);
  const seen = useRef(false);
  const callbacks = useRef({ onLevel, onTransmitChange });

  useEffect(() => {
    callbacks.current = { onLevel, onTransmitChange };
  }, [onLevel, onTransmitChange]);

  const select = (next: string) => {
    if (exampleId === undefined) setInternalId(next);
    onExampleChange?.(next);
  };

  const stop = useCallback(() => {
    const wasRunning = ctxRef.current !== null;
    ctxRef.current?.revert();
    ctxRef.current = null;
    if (rootRef.current) restoreTokens(rootRef.current);
    if (wasRunning) {
      callbacks.current.onLevel?.(0);
      callbacks.current.onTransmitChange?.(false);
    }
  }, []);

  const settle = useCallback(() => {
    stop();
    scopeRef.current?.setProgress(1);
  }, [stop]);

  const run = useCallback(() => {
    const root = rootRef.current;
    const scope = scopeRef.current;
    if (!root || !scope) return;
    stop();
    if (reduced) {
      // No movement: the word block fades back in and the TX lamp lights for
      // as long as the word would take to say.
      scope.setProgress(1);
      const block = root.querySelector("[data-w2p-block]");
      ctxRef.current = gsap.context(() => {
        const tl = gsap.timeline();
        tl.call(() => callbacks.current.onTransmitChange?.(true));
        if (block) tl.fromTo(block, { autoAlpha: 0.35 }, { autoAlpha: 1, duration: 0.5, ease: "none" }, 0);
        tl.call(() => callbacks.current.onTransmitChange?.(false), [], Math.max(0.5, synth.duration));
      }, root);
      return;
    }

    // Only the layout on screen (gloss or table) animates.
    const layout =
      Array.from(root.querySelectorAll<HTMLElement>("[data-w2p-layout]")).find((el) => el.offsetParent !== null) ??
      root;
    const q = <T extends Element>(scopeEl: Element, sel: string) => Array.from(scopeEl.querySelectorAll<T>(sel));
    const word = q<HTMLElement>(root, "[data-w2p=word]");
    const notes = q<HTMLElement>(root, "[data-w2p=note]");
    const glyphs = q<HTMLElement>(layout, "[data-w2p=glyph]");
    const base = q<HTMLElement>(layout, "[data-w2p=base]");
    const fold = q<HTMLElement>(layout, "[data-w2p=fold]");
    const changed = fold.filter((el) => el.dataset.from !== undefined);

    ctxRef.current = gsap.context(() => {
      const tl = gsap.timeline();

      tl.set(word, { autoAlpha: 0, y: 10 })
        .set(glyphs, { autoAlpha: 0, y: 6 })
        .set([...base, ...fold], { autoAlpha: 0 })
        .set(notes, { autoAlpha: 0, y: 4 })
        .set(changed, { "--on": 0 })
        .call(() => {
          scope.setProgress(0);
        });
      for (const el of changed) {
        const text = el.querySelector("[data-text]");
        if (text) tl.set(text, { textContent: el.dataset.from ?? "" });
      }

      // Text arrives, then its graphemes.
      tl.to(word, { autoAlpha: 1, y: 0, duration: 0.7, ease: "expoOut", stagger: 0.08 }, 0.05);
      tl.to(glyphs, { autoAlpha: 1, y: 0, duration: 0.45, ease: "expoOut", stagger: 0.09 }, 0.3);

      // Phonemes appear one at a time, left to right, the order a Transformer decoder emits them.
      const baseStart = 0.35 + glyphs.length * 0.09 + 0.1;
      base.forEach((el, i) => {
        const at = baseStart + i * 0.055;
        const text = el.querySelector("[data-text]");
        tl.set(el, { autoAlpha: 1 }, at);
        if (text) {
          tl.to(
            text,
            { duration: 0.26, ease: "none", scrambleText: { text: el.dataset.final ?? "", chars: SCRAMBLE_CHARS, speed: 1.4 } },
            at,
          );
        }
      });

      // Folding: copy the row, then flip the symbols a rule changes.
      const foldStart = baseStart + base.length * 0.055 + 0.3;
      tl.to(fold, { autoAlpha: 1, duration: 0.35, ease: "expoOut", stagger: 0.015 }, foldStart);
      const flipStart = foldStart + 0.45;
      changed.forEach((el, i) => {
        const at = flipStart + i * 0.16;
        const text = el.querySelector("[data-text]");
        tl.to(el, { "--on": 1, duration: 0.25, ease: "none" }, at);
        if (text) {
          tl.to(
            text,
            { duration: 0.3, ease: "none", scrambleText: { text: el.dataset.final ?? "", chars: SCRAMBLE_CHARS, speed: 1.4 } },
            at,
          );
        }
      });
      const notesAt = flipStart + changed.length * 0.16 + 0.1;
      tl.to(notes, { autoAlpha: 1, y: 0, duration: 0.45, ease: "expoOut", stagger: 0.08 }, notesAt);

      // Speech: the waveform plays out, each syllable lit as it passes.
      const proxy = { p: 0 };
      const txAt = notesAt + 0.35;
      tl.call(() => callbacks.current.onTransmitChange?.(true), [], txAt);
      tl.to(
        proxy,
        {
          p: 1,
          duration: synth.duration * 1.4,
          ease: "none",
          onUpdate: () => {
            callbacks.current.onLevel?.(scope.setProgress(proxy.p));
          },
        },
        txAt,
      );
      tl.call(() => {
        scope.setProgress(1);
        callbacks.current.onLevel?.(0);
        callbacks.current.onTransmitChange?.(false);
      });
    }, root);
  }, [reduced, stop, synth]);

  useImperativeHandle(ref, () => ({ transmit: run }), [run]);

  // A new word plays once the component has been seen; before that it waits.
  useLayoutEffect(() => {
    if (seen.current && active) run();
    else settle();
  }, [example.id, active, run, settle]);

  // First time on screen: play.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || seen.current || !active) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || seen.current) return;
        seen.current = true;
        io.disconnect();
        run();
      },
      { threshold: 0.4 },
    );
    io.observe(root);
    return () => io.disconnect();
  }, [active, run]);

  useEffect(() => () => ctxRef.current?.revert(), []);

  const summary = `${example.word} (${example.romanisation}, "${example.gloss}"), ${lang.name}. Phonemes: ${example.baseline.join(" ")}. After folding: ${example.folded.join(" ")}.${
    rules.length ? ` Rules: ${rules.map((r) => `${r.from} to ${r.to}`).join(", ")}.` : ""
  }`;
  const script = scriptClass(lang.script);
  const offsets = example.segments.map((_, si) =>
    example.segments.slice(0, si).reduce((n, s) => n + s.phonemes.length, 0),
  );
  const foldedTokens = (si: number) =>
    example.segments[si].folded.map((p, i) => {
      const change = example.changes.find((c) => c.index === offsets[si] + i);
      return <Token key={i} kind="fold" symbol={p} from={change ? change.rule.from : undefined} />;
    });

  return (
    <div ref={rootRef} className={cn("@container", className)}>
      {showPicker ? <ExamplePicker value={example.id} onChange={select} className="mb-6" /> : null}

      <Scope key={example.id} ref={scopeRef} example={example} synth={synth} />

      <div key={`word-${example.id}`} data-w2p-block="" className="mt-5" aria-hidden="true">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <p
            data-w2p="word"
            lang={lang.tag}
            className={cn("text-[2.5rem] leading-[1.15] text-paper @[26rem]:text-[3.25rem]", script)}
          >
            {example.word}
          </p>
          <p data-w2p="word" className="flex items-baseline gap-2.5">
            <span className="font-serif text-xl text-paper/90 italic">{example.romanisation}</span>
            <span className="text-sm text-mist">{example.gloss}</span>
            <span className="label text-mist/80">{lang.name}</span>
          </p>
        </div>

        {/* Gloss: graphemes over their phonemes, one column per syllable. */}
        <div data-w2p-layout="gloss" className={cn("mt-4 hidden gap-3", bp.gloss)}>
          <div className="flex shrink-0 flex-col">
            <span className="label flex h-10 items-center text-mist/80">Graphemes</span>
            <span className="label flex h-8 items-center text-mist/80">Phonemes</span>
            <span className="label flex h-8 items-center text-mist/80">Folded</span>
          </div>
          <div className="flex">
            {example.segments.map((seg, si) => (
              <div key={si} className="flex flex-col border-l border-rule px-1.5 first:border-l-0 first:pl-0">
                <span data-w2p="glyph" lang={lang.tag} className={cn("flex h-10 items-center text-2xl leading-none text-paper", script)}>
                  {seg.text}
                </span>
                <span className="flex h-8 items-center gap-1">
                  {seg.phonemes.map((p, i) => (
                    <Token key={i} kind="base" symbol={p} />
                  ))}
                </span>
                <span className="flex h-8 items-center gap-1">{foldedTokens(si)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Table for narrow screens: one syllable per row. */}
        <div
          data-w2p-layout="table"
          className={cn("mt-4 grid grid-cols-[auto_auto_auto] justify-start gap-x-4", bp.table)}
        >
          <span className="label pb-2 text-mist/80">Graphemes</span>
          <span className="label pb-2 text-mist/80">Phonemes</span>
          <span className="label pb-2 text-mist/80">Folded</span>
          {example.segments.map((seg, si) => (
            <Fragment key={si}>
              <span
                data-w2p="glyph"
                lang={lang.tag}
                className={cn("flex h-10 items-center border-t border-rule text-2xl leading-none text-paper", script)}
              >
                {seg.text}
              </span>
              <span className="flex h-10 items-center gap-1 border-t border-rule">
                {seg.phonemes.map((p, i) => (
                  <Token key={i} kind="base" symbol={p} />
                ))}
              </span>
              <span className="flex h-10 items-center gap-1 border-t border-rule">{foldedTokens(si)}</span>
            </Fragment>
          ))}
        </div>

        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
          {rules.map((r) => (
            <li key={r.from} data-w2p="note" className="flex items-center gap-2 text-[13px] text-mist">
              <span className="font-mono text-[12px] text-signal">
                {r.from}
                <Arrow />
                {r.to}
              </span>
              <span>{family(r.family).label}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="visually-hidden">{summary}</p>
    </div>
  );
}

/** A changed token's accent follows --on (0..1), which the timeline tweens. */
const CHANGED_STYLE = {
  "--on": 1,
  borderColor: "color-mix(in oklab, var(--color-signal) calc(var(--on) * 100%), var(--color-rule))",
  color: "color-mix(in oklab, var(--color-signal) calc(var(--on) * 100%), var(--color-paper))",
} as CSSProperties;

function Token({ kind, symbol, from }: { kind: "base" | "fold"; symbol: string; from?: string }) {
  const changed = from !== undefined;
  return (
    <span
      data-w2p={kind}
      data-final={symbol}
      data-from={from}
      style={changed ? CHANGED_STYLE : undefined}
      className={cn(
        "inline-flex h-6 min-w-6 items-center justify-center rounded-xs border bg-panel-2 px-1 font-mono text-[12px] leading-none",
        !changed && "border-rule text-paper",
      )}
    >
      <span data-text="">{symbol}</span>
    </span>
  );
}
