"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { chapterById } from "@/content/chapters";
import type { FaqEntry } from "@/content/chip/faq";
import { profile } from "@/content/profile";
import { projectBySlug } from "@/content/projects";
import type { ChapterId } from "@/content/types";
import { cn } from "@/lib/utils";
import { COPY, ERROR_COPY } from "./copy";
import { RadioText } from "./format";
import type { RadioAction } from "./protocol";
import type { ChipTurn, Turn, UserTurn } from "./store";
import { useReveal } from "./useReveal";

const SCENARIO_NAMES: Record<string, string> = {
  fall: "Fall",
  "co-leak": "CO leak",
  "heat-stress": "Heat stress",
  "link-loss": "Link loss",
  calm: "Calm shift",
};

export function sourceLabel(id: ChapterId): string {
  const chapter = chapterById[id];
  if (chapter.p) return `P${chapter.p} ${chapter.label}`;
  if (id === "radio") return "Contact";
  if (id === "hero" || id === "boot") return "Intro";
  return chapter.label;
}

function actionLabel(action: RadioAction): string {
  switch (action.name) {
    case "flyTo":
      return `Moved to ${sourceLabel(action.args.chapter)}`;
    case "openProject":
      return `Opened the ${projectBySlug[action.args.slug].title} write-up`;
    case "startHaloScenario":
      return `${SCENARIO_NAMES[action.args.scenario] ?? action.args.scenario} scenario`;
    case "openResume":
      return "Opened the resume";
    case "openContact":
      return "Moved to the contact section";
  }
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

function Stamp({ at }: { at: number }) {
  return (
    <time dateTime={new Date(at).toISOString()} className="label tabular text-ash">
      {clock.format(at)}
    </time>
  );
}

function Callsign({ children, tone }: { children: ReactNode; tone: "chip" | "you" }) {
  return <span className={cn("label", tone === "chip" ? "text-paper" : "text-mist")}>{children}</span>;
}

function Entry({
  id,
  at,
  callsign,
  children,
}: {
  id?: string;
  at?: number;
  callsign: ReactNode;
  children: ReactNode;
}) {
  // Phones: the time sits after the callsign. Wider panels: its own column, like a radio log.
  return (
    <li data-turn={id} className="py-3 first:pt-1 sm:grid sm:grid-cols-[4.25rem_minmax(0,1fr)] sm:gap-x-3">
      <div className="hidden pt-[0.2rem] sm:block">{at ? <Stamp at={at} /> : null}</div>
      <div className="min-w-0">
        <div className="mb-1.5 flex items-center gap-2">
          {callsign}
          {at ? (
            <span className="sm:hidden">
              <span className="label text-rule-strong" aria-hidden="true">
                ·{" "}
              </span>
              <Stamp at={at} />
            </span>
          ) : null}
        </div>
        {children}
      </div>
    </li>
  );
}

function UserEntry({ turn }: { turn: UserTurn }) {
  return (
    <Entry id={turn.id} at={turn.at} callsign={<Callsign tone="you">You</Callsign>}>
      <p className="text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-paper/80 [overflow-wrap:anywhere]">
        {turn.text}
      </p>
    </Entry>
  );
}

function ChipCallsign({ live }: { live: boolean }) {
  return (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-[1px] transition-colors duration-300",
          live ? "bg-signal shadow-[0_0_6px_var(--color-signal)]" : "bg-rule-strong",
        )}
      />
      <Callsign tone="chip">Chip</Callsign>
    </>
  );
}

function Waiting({ slow }: { slow: boolean }) {
  return (
    <p className="label flex items-center gap-2 text-ash" role="status">
      <span className="inline-flex gap-1" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-1 rounded-[1px] bg-mist motion-safe:animate-pulse"
            style={{ animationDelay: `${i * 160}ms` }}
          />
        ))}
      </span>
      {slow ? COPY.slow : COPY.waiting}
    </p>
  );
}

function ContactButtons() {
  const link =
    "inline-flex items-center gap-1.5 rounded-xs border border-rule-strong px-2.5 py-1.5 text-[0.8125rem] text-paper transition-colors hover:border-mist hover:bg-panel-2";
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <a className={link} href={`mailto:${profile.email}`}>
        {COPY.email}
      </a>
      <a className={link} href={profile.resumeHref} target="_blank" rel="noopener noreferrer">
        {COPY.resume}
      </a>
    </div>
  );
}

interface ChipEntryProps {
  turn: ChipTurn;
  reduced: boolean;
  onSource: (id: ChapterId) => void;
  onAction: (action: RadioAction) => void;
  onRevealed: (turn: ChipTurn) => void;
}

const ChipEntry = memo(function ChipEntry({ turn, reduced, onSource, onAction, onRevealed }: ChipEntryProps) {
  const visible = useReveal(turn, reduced);
  const revealedHere = useRef(false);

  useEffect(() => {
    if (!turn.revealed) {
      revealedHere.current = true;
      return;
    }
    if (revealedHere.current) {
      revealedHere.current = false;
      onRevealed(turn);
    }
  }, [turn, onRevealed]);

  const speaking = !turn.revealed && turn.status !== "waiting" && turn.status !== "error";

  if (turn.status === "error" && turn.error) {
    const copy = ERROR_COPY[turn.error];
    return (
      <Entry at={turn.at} callsign={<ChipCallsign live={false} />}>
        <div
          className={cn(
            "border-l-2 pl-3",
            turn.error === "rate-limited" ? "border-p1" : turn.error === "radio-offline" ? "border-p0" : "border-rule-strong",
          )}
        >
          <p
            className={cn(
              "label mb-1.5",
              turn.error === "rate-limited" ? "text-p1" : turn.error === "radio-offline" ? "text-p0" : "text-mist",
            )}
          >
            {copy.status}
          </p>
          <p className="text-[0.9375rem] leading-relaxed text-paper">{copy.text}</p>
          {copy.contact ? <ContactButtons /> : null}
        </div>
      </Entry>
    );
  }

  const text = turn.text.slice(0, visible);
  const settled = turn.revealed && turn.status !== "waiting";

  return (
    <Entry at={turn.at} callsign={<ChipCallsign live={speaking} />}>
      {turn.status === "waiting" && !turn.text ? (
        <Waiting slow={turn.slow === true} />
      ) : (
        <RadioText text={text} className="text-[0.9375rem] leading-relaxed text-paper [overflow-wrap:anywhere]" />
      )}

      {settled && turn.status === "stopped" ? <p className="label mt-2 text-ash">{COPY.stopped}</p> : null}
      {settled && turn.truncated ? <p className="label mt-2 text-ash">{COPY.truncated}</p> : null}

      {settled && turn.actions.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {turn.actions.map((action, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="label text-ash">Action</span>
              <span className="text-[0.8125rem] text-mist">{actionLabel(action)}</span>
              <button
                type="button"
                onClick={() => onAction(action)}
                className="label rounded-xs px-1.5 py-1 text-mist underline decoration-rule-strong underline-offset-4 transition-colors hover:text-paper hover:decoration-signal"
              >
                {COPY.repeatAction}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {settled && (turn.sources.length > 0 || turn.origin === "faq" || turn.model) ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {turn.sources.length > 0 ? <span className="label text-ash">Source</span> : null}
          {turn.sources.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onSource(id)}
              className="label rounded-xs border border-rule px-2 py-1 text-mist transition-colors hover:border-rule-strong hover:text-paper"
            >
              {sourceLabel(id)}
            </button>
          ))}
          <span className="ml-auto font-mono text-[0.6875rem] text-ash">
            {turn.origin === "faq" ? "pre-written answer" : turn.model}
          </span>
        </div>
      ) : null}
    </Entry>
  );
});

function Suggestions({
  entries,
  label,
  disabled,
  onPick,
}: {
  entries: readonly FaqEntry[];
  label: string;
  disabled: boolean;
  onPick: (entry: FaqEntry) => void;
}) {
  if (entries.length === 0) return null;
  return (
    <li className="py-3">
      <p className="label mb-2.5 text-ash">
        {COPY.suggested} · {label}
      </p>
      <ul className="grid gap-1.5">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(entry)}
              className="group flex w-full items-center justify-between gap-3 rounded-xs border border-rule bg-night/40 px-3 py-2.5 text-left text-[0.875rem] text-paper transition-colors hover:border-rule-strong hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{entry.question}</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 12 12"
                className="size-3 shrink-0 text-ash transition-[color,transform] duration-200 group-hover:translate-x-0.5 group-hover:text-signal"
              >
                <path d="M1 6h9M6.5 2.5 10 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </li>
  );
}

export interface TranscriptProps {
  turns: readonly Turn[];
  suggestions: readonly FaqEntry[];
  suggestionsLabel: string;
  busy: boolean;
  reduced: boolean;
  onFaq: (entry: FaqEntry) => void;
  onSource: (id: ChapterId) => void;
  onAction: (action: RadioAction) => void;
  onRevealed: (turn: ChipTurn) => void;
}

/** The radio log. Follows new text down unless the visitor has scrolled up to read. */
export function Transcript({
  turns,
  suggestions,
  suggestionsLabel,
  busy,
  reduced,
  onFaq,
  onSource,
  onAction,
  onRevealed,
}: TranscriptProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLOListElement>(null);

  // The latest question sits at the top of the log while its answer grows below it.
  // Scrolling by hand stops the follow until the next question.
  const following = useRef(true);
  const anchorId = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) if (turns[i].kind === "user") return turns[i].id;
    return null;
  }, [turns]);
  const anchor = useRef<string | null>(null);

  useLayoutEffect(() => {
    anchor.current = anchorId;
    following.current = true;
  }, [anchorId]);

  useLayoutEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner) return;
    let programmatic = false;
    const follow = () => {
      if (!following.current) return;
      const target = anchor.current ? inner.querySelector<HTMLElement>(`[data-turn="${anchor.current}"]`) : null;
      const max = el.scrollHeight - el.clientHeight;
      const top = target ? Math.min(max, target.offsetTop - 4) : max;
      if (Math.abs(el.scrollTop - top) > 1) {
        programmatic = true;
        el.scrollTop = top;
      }
    };
    const onScroll = () => {
      if (programmatic) {
        programmatic = false;
        return;
      }
      following.current = false;
    };
    const observer = new ResizeObserver(follow);
    observer.observe(inner);
    observer.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    follow();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", onScroll);
    };
  }, []);

  useLayoutEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner || !anchorId) return;
    const target = inner.querySelector<HTMLElement>(`[data-turn="${anchorId}"]`);
    if (target) el.scrollTop = Math.min(el.scrollHeight - el.clientHeight, target.offsetTop - 4);
  }, [anchorId]);

  return (
    <div
      ref={scroller}
      tabIndex={0}
      aria-label="Radio log"
      className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 [scrollbar-color:var(--color-rule-strong)_transparent] [scrollbar-width:thin] focus-visible:outline-offset-[-2px] sm:px-5"
    >
      <ol ref={content} className="divide-y divide-rule/70 pb-2">
        <Entry callsign={<ChipCallsign live={false} />}>
          <p className="text-[0.9375rem] leading-relaxed text-paper">{COPY.greeting}</p>
        </Entry>
        {turns.map((turn) =>
          turn.kind === "user" ? (
            <UserEntry key={turn.id} turn={turn} />
          ) : (
            <ChipEntry
              key={turn.id}
              turn={turn}
              reduced={reduced}
              onSource={onSource}
              onAction={onAction}
              onRevealed={onRevealed}
            />
          ),
        )}
        {busy ? null : <Suggestions entries={suggestions} label={suggestionsLabel} disabled={false} onPick={onFaq} />}
      </ol>
    </div>
  );
}
