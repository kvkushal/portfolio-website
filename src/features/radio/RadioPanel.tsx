"use client";

import { usePathname } from "next/navigation";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { faqFor, type FaqEntry } from "@/content/chip/faq";
import { profile } from "@/content/profile";
import { isProjectSlug } from "@/content/projects";
import type { ChapterId } from "@/content/types";
import { Chip, useChipBrain } from "@/features/chip";
import { dispatch } from "@/lib/actions";
import { useSite } from "@/lib/store";
import { cn } from "@/lib/utils";
import { askFaq, ask, movesPage, stopAnswer } from "./controller";
import { COPY, ERROR_COPY, MODE_COPY, SIGNAL_COPY } from "./copy";
import { MAX_MESSAGE_CHARS, RADIO_MODES, toPageAction, type RadioAction, type RadioErrorCode } from "./protocol";
import { radioSignal, type SignalMode } from "./signal";
import { useRadio, type ChipTurn } from "./store";
import { sourceLabel, Transcript } from "./Transcript";
import { useDialogFocus, useIsSheet, useKeyboardInset, useSheetDrag } from "./usePanelBehaviour";
import { Waveform } from "./Waveform";

/** The chapter questions are about: the project page you are on, else the home chapter in view. */
function useContextChapter(): ChapterId {
  const pathname = usePathname();
  const chapter = useSite((s) => s.chapter);
  const slug = /^\/work\/([^/?#]+)/.exec(pathname ?? "")?.[1];
  return slug && isProjectSlug(slug) ? slug : chapter;
}

function useSignalMode(): SignalMode {
  return useSyncExternalStore(
    radioSignal.subscribe,
    () => radioSignal.mode,
    () => "standby",
  );
}

function StatusLed({ error, mode }: { error: RadioErrorCode | null; mode: SignalMode }) {
  const tone =
    error === "radio-offline" ? "bg-p0" : error === "rate-limited" ? "bg-p1" : mode === "waiting" ? "bg-signal" : "bg-p2";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-[1px]",
        tone,
        mode === "waiting" && !error && "motion-safe:animate-pulse",
      )}
    />
  );
}

/** A live Chip for the phone sheet, which covers the docked one. */
function SheetChip() {
  const brain = useChipBrain();
  return <Chip brain={brain} size={40} />;
}

function ModeToggle() {
  const mode = useRadio((s) => s.mode);
  const setMode = useRadio((s) => s.setMode);
  return (
    <fieldset className="mt-2.5 sm:mt-3">
      <legend className="visually-hidden">Answer style</legend>
      <div className="grid grid-cols-2 gap-1 rounded-xs border border-rule bg-night/60 p-1">
        {RADIO_MODES.map((m) => (
          <label
            key={m}
            className="cursor-pointer rounded-[2px] px-3 py-1.5 text-mist transition-colors hover:text-paper has-checked:bg-panel-2 has-checked:text-paper has-checked:shadow-[inset_0_0_0_1px_var(--color-rule-strong)] has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-signal"
          >
            <input
              type="radio"
              name="radio-mode"
              value={m}
              checked={mode === m}
              onChange={() => setMode(m)}
              className="visually-hidden"
            />
            <span className="block text-[0.8125rem] leading-tight">{MODE_COPY[m].label}</span>
            <span className="label mt-0.5 block text-[0.625rem] text-ash">{MODE_COPY[m].hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function SendIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 14 14" className="size-3.5">
      <path d="M1.5 7h10M7.5 3 11.5 7l-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 14 14" className="size-3">
      <rect x="2.5" y="2.5" width="9" height="9" fill="currentColor" />
    </svg>
  );
}

/** If the panel ever throws, the page keeps working and the dock still offers the way out. */
function FaultNotice() {
  const open = useSite((s) => s.radioOpen);
  if (!open) return null;
  const link = "rounded-xs border border-rule-strong px-2.5 py-1.5 text-[0.8125rem] text-paper hover:bg-panel-2";
  return (
    <section
      role="dialog"
      aria-label={COPY.title}
      className="fixed right-4 bottom-28 z-(--z-radio) w-[min(22rem,calc(100vw-2rem))] rounded-sm border border-rule bg-panel p-4 text-paper"
    >
      <p className="label text-p0">{ERROR_COPY["radio-offline"].status}</p>
      <p className="mt-2 text-[0.9375rem] leading-relaxed">{ERROR_COPY["radio-offline"].text}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a className={link} href={`mailto:${profile.email}`}>
          {COPY.email}
        </a>
        <a className={link} href={profile.resumeHref} target="_blank" rel="noopener noreferrer">
          {COPY.resume}
        </a>
        <button type="button" className={link} onClick={() => useSite.getState().setRadioOpen(false)}>
          {COPY.close}
        </button>
      </div>
    </section>
  );
}

class RadioBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    radioSignal.hush("down");
    useSite.getState().setChipState("idle");
  }

  render() {
    return this.state.failed ? <FaultNotice /> : this.props.children;
  }
}

export function RadioPanel() {
  return (
    <RadioBoundary>
      <Panel />
    </RadioBoundary>
  );
}

function Panel() {
  const open = useSite((s) => s.radioOpen);
  const reduced = useSite((s) => s.reducedMotion);
  const pathname = usePathname();
  const sheet = useIsSheet();
  const context = useContextChapter();
  const turns = useRadio((s) => s.turns);
  const busy = useRadio((s) => s.busy);
  const signal = useSignalMode();

  const dialogRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const [draft, setDraft] = useState("");
  const [revealedAnnouncement, setRevealedAnnouncement] = useState("");

  const close = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    useSite.getState().setRadioOpen(false);
  }, []);

  useDialogFocus(open, dialogRef, () => (sheet ? headingRef.current : inputRef.current), close);
  useKeyboardInset(sheet && open, dialogRef);
  useSheetDrag(sheet && open, handleRef, dialogRef, close);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const lastChip = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      const turn = turns[i];
      if (turn.kind === "chip") return turn;
    }
    return null;
  }, [turns]);
  const lastError = lastChip?.status === "error" ? (lastChip.error ?? null) : null;

  // Answers are announced once revealed; errors skip the reveal, so they are announced straight away.
  const announcement =
    lastChip?.status === "error" && lastChip.error ? `Chip: ${ERROR_COPY[lastChip.error].text}` : revealedAnnouncement;

  const asked = useMemo(() => new Set(turns.flatMap((t) => (t.kind === "chip" && t.faqId ? [t.faqId] : []))), [turns]);
  const suggestions = useMemo(() => faqFor(context).filter((entry) => !asked.has(entry.id)), [context, asked]);

  const onRevealed = useCallback(
    (turn: ChipTurn) => {
      setRevealedAnnouncement(`Chip: ${turn.text}`);
      if (turn.closeWhenRevealed && sheet && useSite.getState().radioOpen) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = window.setTimeout(close, 700);
      }
    },
    [sheet, close],
  );

  const onSource = useCallback(
    (id: ChapterId) => {
      if (isProjectSlug(id) && pathname !== "/") dispatch({ type: "openProject", slug: id });
      else if (id !== "boot") dispatch({ type: "flyTo", chapter: id });
      if (sheet) close();
    },
    [pathname, sheet, close],
  );

  const onAction = useCallback(
    (action: RadioAction) => {
      dispatch(toPageAction(action));
      if (sheet && movesPage(action)) close();
    },
    [sheet, close],
  );

  const onFaq = useCallback((entry: FaqEntry) => askFaq(entry, { chapter: context, sheet }), [context, sheet]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void ask(text, { chapter: context, sheet });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const nearLimit = draft.length >= MAX_MESSAGE_CHARS - 40;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={close}
        className={cn(
          "fixed inset-0 z-(--z-radio) transition-opacity duration-300",
          sheet ? "touch-none bg-night/60" : "bg-transparent",
          open ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="radio-title"
        aria-describedby="radio-scope"
        tabIndex={-1}
        inert={!open}
        data-lenis-prevent=""
        data-open={open ? "true" : undefined}
        className={cn(
          // ph-no-capture: the chat never appears in analytics or session replay.
          "ph-no-capture fixed z-(--z-radio) flex flex-col overflow-hidden border-rule bg-panel text-paper outline-none",
          // visibility flips after the slide, so the closed panel leaves the page entirely.
          "transition-[transform,opacity,visibility] duration-[460ms] ease-(--ease-out-expo) motion-reduce:transition-opacity",
          sheet
            ? "inset-x-0 bottom-[var(--radio-kb,0px)] h-[min(86dvh,calc(var(--radio-vh,100dvh)-0.5rem))] rounded-t-sm border-t shadow-[0_-24px_48px_-24px_rgba(0,0,0,0.7)]"
            : "top-[max(1.5rem,env(safe-area-inset-top))] right-[max(1.5rem,env(safe-area-inset-right))] bottom-[calc(max(1.25rem,env(safe-area-inset-bottom))+88px+0.75rem)] w-[min(26.5rem,calc(100vw-3rem))] rounded-sm border shadow-[0_32px_64px_-32px_rgba(0,0,0,0.85)]",
          open
            ? "visible translate-x-0 translate-y-0 opacity-100"
            : "invisible",
          open
            ? ""
            : sheet
              ? "pointer-events-none translate-y-full opacity-100 motion-reduce:translate-y-0 motion-reduce:opacity-0"
              : "pointer-events-none translate-x-4 opacity-0 motion-reduce:translate-x-0",
        )}
      >
        <header className="shrink-0 border-b border-rule px-4 pt-3 pb-3 sm:px-5 sm:pt-4">
          {sheet ? (
            <div ref={handleRef} className="-mt-1 mb-1 flex h-5 cursor-grab touch-none items-center justify-center">
              <span className="h-1 w-9 rounded-full bg-rule-strong" />
            </div>
          ) : null}
          <div className="flex items-start gap-3">
            {sheet ? (
              <div className="-ml-1 shrink-0" aria-hidden="true">
                <SheetChip />
              </div>
            ) : null}
            <div className="min-w-0 flex-1">
              <h2
                id="radio-title"
                ref={headingRef}
                tabIndex={-1}
                className="label flex min-h-9 items-center gap-2 whitespace-nowrap text-paper outline-none"
              >
                <StatusLed error={lastError} mode={signal} />
                <span>{COPY.title}</span>
                <span className="truncate text-ash">· {COPY.station}</span>
              </h2>
              <p id="radio-scope" className="mt-0.5 text-[0.75rem] leading-snug text-mist sm:text-[0.8125rem]">
                {COPY.scope}
              </p>
            </div>
            <div className="-mr-2 flex shrink-0 items-center">
              {turns.length > 0 && !busy ? (
                <button
                  type="button"
                  onClick={() => {
                    useRadio.getState().clear();
                    radioSignal.hush();
                  }}
                  className="label hidden h-9 rounded-xs px-2 text-ash transition-colors hover:text-paper sm:block"
                >
                  {COPY.clear}
                </button>
              ) : null}
              <button
                type="button"
                onClick={close}
                aria-label={COPY.close}
                title="Close (Esc)"
                className="flex size-9 items-center justify-center rounded-xs text-mist transition-colors hover:bg-panel-2 hover:text-paper"
              >
                <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3">
                  <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.4" />
                </svg>
              </button>
            </div>
          </div>

          <div className="mt-2 flex items-center gap-3 sm:mt-3">
            <Waveform
              active={open}
              reduced={reduced}
              downTone={lastError === "rate-limited" ? "p1" : "p0"}
              className="min-w-0 flex-1"
            />
            <span className="label min-w-[5.75rem] shrink-0 text-right whitespace-nowrap text-ash tabular" aria-hidden="true">
              {lastError === "rate-limited" && signal === "down" ? SIGNAL_COPY.limited : SIGNAL_COPY[signal]}
            </span>
          </div>

          <ModeToggle />
        </header>

        <Transcript
          turns={turns}
          suggestions={suggestions}
          suggestionsLabel={sourceLabel(context)}
          busy={busy}
          reduced={reduced}
          onFaq={onFaq}
          onSource={onSource}
          onAction={onAction}
          onRevealed={onRevealed}
        />

        <form
          onSubmit={submit}
          className="shrink-0 border-t border-rule bg-panel px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5"
        >
          <label htmlFor="radio-input" className="visually-hidden">
            Message Chip
          </label>
          <div className="flex items-end gap-2">
            <textarea
              id="radio-input"
              ref={inputRef}
              rows={1}
              maxLength={MAX_MESSAGE_CHARS}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={COPY.placeholder}
              enterKeyHint="send"
              aria-describedby="radio-count radio-privacy"
              className="max-h-32 min-h-11 flex-1 resize-none rounded-xs border border-rule bg-night px-3 py-2.5 text-[0.9375rem] leading-snug text-paper transition-colors field-sizing-content placeholder:text-ash hover:border-rule-strong focus:border-signal focus-visible:outline-0"
            />
            {busy ? (
              <button
                type="button"
                onClick={stopAnswer}
                className="flex h-11 shrink-0 items-center gap-2 rounded-xs border border-rule-strong px-3.5 text-[0.875rem] text-paper transition-colors hover:bg-panel-2"
              >
                <StopIcon />
                {COPY.stop}
              </button>
            ) : (
              <button
                type="submit"
                disabled={!draft.trim()}
                className="flex h-11 shrink-0 items-center gap-2 rounded-xs bg-signal px-3.5 text-[0.875rem] font-medium text-night transition-colors hover:bg-[color-mix(in_oklab,var(--color-signal)_88%,white)] disabled:cursor-not-allowed disabled:bg-panel-2 disabled:text-ash"
              >
                {COPY.send}
                <SendIcon />
              </button>
            )}
          </div>
          <div className="mt-2 flex items-start justify-between gap-4">
            <p id="radio-privacy" className="text-[0.6875rem] leading-snug text-ash">
              {COPY.privacy}
            </p>
            <span
              id="radio-count"
              className={cn("label shrink-0 tabular", nearLimit ? "text-p1" : "text-ash")}
              aria-label={`${draft.length} of ${MAX_MESSAGE_CHARS} characters`}
            >
              {draft.length}/{MAX_MESSAGE_CHARS}
            </span>
          </div>
        </form>

        <p className="visually-hidden" aria-live="polite" aria-atomic="true">
          {announcement}
        </p>
      </section>
    </>
  );
}
