"use client";

import { useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { gsap } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";
import { EXAMPLES, exampleById, LANGUAGES } from "./data/examples";
import { ExamplePicker } from "./ExamplePicker";
import { Arrow, FoldingViz } from "./FoldingViz";
import { WordToPhonemes, type WordToPhonemesHandle } from "./WordToPhonemes";

export interface RadioConsoleProps {
  /** Pauses every animation when false (chapter off screen). Default true. */
  active?: boolean;
  className?: string;
}

/**
 * Team-radio console for the G2P chapter. Pick a channel (an example word)
 * and press the talk key: the console turns the word into phonemes, folds
 * them, and plays a synthetic waveform of the word. The folding screen loops
 * the 57 -> 39 map and marks the rules the current word used.
 */
export function RadioConsole({ active = true, className }: RadioConsoleProps) {
  const [exampleId, setExampleId] = useState(EXAMPLES[0].id);
  const [transmitting, setTransmitting] = useState(false);
  const example = exampleById(exampleId) ?? EXAMPLES[0];
  const lang = LANGUAGES[example.lang];
  const channel = EXAMPLES.indexOf(example) + 1;
  const highlight = useMemo(() => example.changes.map((c) => c.rule.from), [example]);

  const w2pRef = useRef<WordToPhonemesHandle>(null);
  const meterRef = useRef<MeterHandle>(null);
  const titleId = useId();
  const onLevel = useCallback((level: number) => meterRef.current?.set(level), []);

  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        "@container relative rounded-sm border border-rule-strong bg-panel text-paper",
        "shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_40px_80px_-40px_rgb(0_0_0/0.9)]",
        className,
      )}
    >
      <Screws />

      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 border-b border-rule px-5 py-3 @[48rem]:px-7">
        <div className="flex items-center gap-3">
          <Lamp on={transmitting} />
          <h3 id={titleId} className="label text-paper">
            Team radio <span className="text-mist">· P2 G2P</span>
          </h3>
        </div>
        <p className="label text-mist">
          Samsung R&amp;D<span className="hidden @[34rem]:inline"> Institute India</span> · team project
        </p>
      </header>

      {/*
        Narrow: one column. Medium: the word screen beside the controls, folding
        below at full width. Wide: word screen and controls on the left,
        folding on the right.
      */}
      <div
        className={cn(
          "grid gap-4 p-3 @[30rem]:gap-5 @[30rem]:p-5 @[48rem]:gap-6 @[48rem]:p-7",
          "@[48rem]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] @[48rem]:[grid-template-areas:'decode_side'_'fold_fold']",
          "@[80rem]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] @[80rem]:grid-rows-[auto_1fr] @[80rem]:gap-7 @[80rem]:[grid-template-areas:'decode_fold'_'side_fold']",
        )}
      >
        <div className="min-w-0 @[48rem]:[grid-area:decode]">
          <Screen title="Text to phonemes" status={<TxStatus on={transmitting} />}>
            <WordToPhonemes
              ref={w2pRef}
              exampleId={exampleId}
              onExampleChange={setExampleId}
              showPicker={false}
              active={active}
              onLevel={onLevel}
              onTransmitChange={setTransmitting}
            />
            <p className="mt-4 border-t border-rule pt-3 text-xs leading-relaxed text-mist/80">
              Words and phonemes come from the project lexicon. The waveform is drawn for illustration.
            </p>
          </Screen>
        </div>

        <div className="flex min-w-0 flex-col gap-4 @[30rem]:gap-5 @[48rem]:[grid-area:side]">
          <div className="@container">
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 @[28rem]:grid-cols-[auto_minmax(0,1fr)_auto]">
              <ChannelReadout channel={channel} langTag={lang.tag} transmitting={transmitting} />
              <TalkKey
                transmitting={transmitting}
                onPress={() => w2pRef.current?.transmit()}
                className="@[28rem]:order-3 @[28rem]:w-[7.5rem]"
              />
              <LevelMeter ref={meterRef} active={active} className="col-span-2 @[28rem]:order-2 @[28rem]:col-span-1" />
            </div>
          </div>

          <div>
            <p className="label mb-2.5 text-mist">Channels</p>
            <ExamplePicker variant="keys" value={exampleId} onChange={setExampleId} label="Channel, one example word each" />
          </div>
        </div>

        <div className="min-w-0 @[48rem]:[grid-area:fold]">
          <Screen
            title="Phoneme folding"
            status={
              <span className="font-mono text-[11px] text-mist tabular" aria-hidden="true">
                57
                <Arrow />
                39
              </span>
            }
          >
            <FoldingViz autoplay active={active} highlight={highlight} showTitle={false} className="mx-auto" />
          </Screen>
        </div>
      </div>

      <dl className="grid border-t border-rule @[40rem]:grid-cols-3">
        <Readout value="1.4M" label="Parameters" note="One Transformer shared by Hindi, Gujarati and Marathi" />
        <Readout value="0.03%" label="Phoneme error rate" note="On 5,476 test words; 0.08% after folding" />
        <Readout
          value={
            <>
              57
              <Arrow className="mx-2 inline-block h-[0.45em] w-[0.75em] align-[0.12em]" />
              39
            </>
          }
          label="Phoneme classes"
          note="19 folding rules, a 31.6% smaller inventory"
        />
      </dl>
    </section>
  );
}

/* --------------------------------------------------------------- hardware */

function Lamp({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-1.5 shrink-0 rounded-full transition-[background-color,box-shadow] duration-150",
        on ? "bg-signal shadow-[0_0_8px_var(--color-signal)]" : "bg-rule-strong",
        className,
      )}
    />
  );
}

function Screws() {
  const spots = ["left-2 top-2", "right-2 top-2", "left-2 bottom-2", "right-2 bottom-2"];
  const turn = [35, -20, 70, 10];
  return (
    <>
      {spots.map((pos, i) => (
        <span
          key={pos}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute hidden size-2 items-center justify-center rounded-full border border-rule-strong bg-panel-2 @[30rem]:flex",
            pos,
          )}
        >
          <span className="h-px w-1.5 bg-rule-strong" style={{ transform: `rotate(${turn[i]}deg)` }} />
        </span>
      ))}
    </>
  );
}

function Screen({ title, status, children }: { title: string; status?: ReactNode; children: ReactNode }) {
  return (
    <div className="h-full min-w-0 rounded-sm border border-rule bg-night shadow-[inset_0_2px_0_rgb(0_0_0/0.55)]">
      <div className="flex items-center justify-between gap-4 border-b border-rule px-3 py-2.5 @[30rem]:px-4">
        <p className="label text-mist">{title}</p>
        {status}
      </div>
      <div className="p-3 @[30rem]:p-5">{children}</div>
    </div>
  );
}

function TxStatus({ on }: { on: boolean }) {
  return (
    <span className="flex items-center gap-2" aria-hidden="true">
      <span className={cn("label transition-colors", on ? "text-signal" : "text-mist/80")}>TX</span>
      <Lamp on={on} />
    </span>
  );
}

function ChannelReadout({ channel, langTag, transmitting }: { channel: number; langTag: string; transmitting: boolean }) {
  return (
    <div
      className="flex min-w-[5.75rem] flex-col justify-between gap-1 rounded-sm border border-rule bg-night px-3 py-2 shadow-[inset_0_2px_0_rgb(0_0_0/0.55)]"
      aria-hidden="true"
    >
      <span className="label flex justify-between gap-3 text-mist/80">
        CH <span className={cn("transition-colors", transmitting ? "text-signal" : "text-mist/80")}>TX</span>
      </span>
      <span className="font-mono text-[1.75rem] leading-none text-paper tabular">{String(channel).padStart(2, "0")}</span>
      <span className="font-mono text-[10px] leading-none text-mist">{langTag}</span>
    </div>
  );
}

interface MeterHandle {
  set: (level: number) => void;
}

const SEGMENTS = 24;
const HOT = 19;

/** Segmented level meter. Fast attack, slow release, short peak hold. */
function LevelMeter({ active, className, ref }: { active: boolean; className?: string; ref?: Ref<MeterHandle> }) {
  const barsRef = useRef<HTMLDivElement>(null);
  const state = useRef({ target: 0, shown: 0, peak: 0, peakAge: 0, lit: -1, peakLit: -1 });

  useImperativeHandle(
    ref,
    () => ({
      set(level: number) {
        // RMS to a dB-like scale: -30 dB to 0 dB across the meter.
        const db = 20 * Math.log10(Math.max(level, 1e-4));
        state.current.target = level <= 0 ? 0 : Math.max(0, Math.min(1, (db + 30) / 30));
      },
    }),
    [],
  );

  useEffect(() => {
    const s = state.current;
    const paint = () => {
      const bars = barsRef.current?.children;
      if (!bars) return;
      const lit = Math.round(s.shown * SEGMENTS);
      const peakLit = s.peak > 0.02 ? Math.min(SEGMENTS - 1, Math.round(s.peak * SEGMENTS) - 1) : -1;
      if (lit === s.lit && peakLit === s.peakLit) return;
      s.lit = lit;
      s.peakLit = peakLit;
      for (let i = 0; i < bars.length; i++) {
        const el = bars[i] as HTMLElement;
        el.dataset.on = i < lit || i === peakLit ? (i >= HOT ? "hot" : "on") : "off";
      }
    };
    if (!active) {
      s.target = 0;
      s.shown = 0;
      s.peak = 0;
      paint();
      return;
    }
    const tick = (_t: number, deltaMs: number) => {
      if (s.target === 0 && s.shown === 0 && s.peak === 0) return;
      const dt = Math.min(deltaMs, 100) / 1000;
      s.shown = s.target > s.shown ? s.target : Math.max(s.target, s.shown - dt * 1.6);
      if (s.shown >= s.peak) {
        s.peak = s.shown;
        s.peakAge = 0;
      } else if ((s.peakAge += dt) > 0.6) {
        s.peak = Math.max(s.shown, s.peak - dt * 0.9);
      }
      if (s.shown < 0.002) s.shown = 0;
      if (s.peak < 0.002) s.peak = 0;
      paint();
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
    };
  }, [active]);

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col justify-between gap-2 rounded-sm border border-rule bg-night px-3 py-2 shadow-[inset_0_2px_0_rgb(0_0_0/0.55)]",
        className,
      )}
      aria-hidden="true"
    >
      <span className="label flex justify-between text-mist/80">
        Level <span className="font-mono tracking-normal normal-case">dB</span>
      </span>
      <div ref={barsRef} className="flex h-5 items-stretch gap-0.5 @[28rem]:gap-[3px]">
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span
            key={i}
            data-on="off"
            className={cn(
              "min-w-0 flex-1 rounded-[1px] bg-rule transition-colors duration-75",
              i >= HOT ? "data-[on=hot]:bg-signal" : "data-[on=on]:bg-paper/85",
            )}
          />
        ))}
      </div>
      <span className="flex justify-between font-mono text-[9px] leading-none text-mist/80 tabular">
        <span>−30</span>
        <span>−20</span>
        <span>−10</span>
        <span>0</span>
      </span>
    </div>
  );
}

function TalkKey({
  transmitting,
  onPress,
  className,
}: {
  transmitting: boolean;
  onPress: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label="Push to talk: play the word again"
      className={cn(
        "group/ptt relative flex min-h-[4.5rem] flex-col justify-between rounded-sm border border-rule-strong bg-[#1b1e24] px-3.5 py-2.5 text-left",
        "shadow-[inset_0_1px_0_rgb(255_255_255/0.07),inset_0_-2px_0_rgb(0_0_0/0.35),0_3px_0_rgb(4_5_6),0_12px_20px_-12px_rgb(0_0_0/0.95)]",
        "transition-[transform,box-shadow,border-color] duration-100 hover:border-mist/45",
        "active:translate-y-[3px] active:shadow-[inset_0_1px_0_rgb(255_255_255/0.05),inset_0_-1px_0_rgb(0_0_0/0.35),0_0_0_rgb(4_5_6),0_5px_10px_-8px_rgb(0_0_0/0.95)]",
        className,
      )}
    >
      <span className="flex w-full items-center justify-between gap-3">
        <span className="label text-paper">PTT</span>
        <Lamp on={transmitting} />
      </span>
      <span className="flex items-end justify-between gap-2">
        <span className="text-[13px] leading-tight text-paper/90">Push to talk</span>
        <span className="h-3.5 w-[3px] shrink-0 rounded-[1px] bg-signal/80" aria-hidden="true" />
      </span>
    </button>
  );
}

function Readout({ value, label, note }: { value: ReactNode; label: string; note: string }) {
  return (
    <div className="flex flex-col gap-2 border-rule px-5 py-5 not-first:border-t @[40rem]:not-first:border-t-0 @[40rem]:not-first:border-l @[48rem]:px-7">
      <dt className="label order-2 text-mist">{label}</dt>
      <dd className="order-1 font-mono text-[1.75rem] leading-none text-paper tabular @[48rem]:text-[2rem]">{value}</dd>
      <dd className="order-3 text-[13px] leading-snug text-mist/80">{note}</dd>
    </div>
  );
}
