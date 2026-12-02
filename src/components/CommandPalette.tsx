"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { dispatch, type PageAction } from "@/lib/actions";
import { getLenis } from "@/lib/motion/SmoothScroll";
import { useSite } from "@/lib/store";
import { cn } from "@/lib/utils";
import "./components.css";
import { track } from "@/lib/telemetry";
import {
  GROUP_ORDER,
  GROUP_SINGULAR,
  HELP_LINES,
  buildItems,
  filterItems,
  parseCommand,
  pingFooter,
  pingIntervalMs,
  pingReply,
  type PaletteItem,
  type TerminalCommand,
} from "./palette-commands";

/**
 * ⌘K / Ctrl+K command palette: jump to chapters and case studies, open the
 * resume or the team radio, toggle sound, and a few terminal commands
 * (ping kushal, halo --demo, help). ARIA combobox with a listbox; the dialog
 * traps focus and gives it back on close.
 */
export function CommandPalette() {
  const open = useSite((s) => s.paletteOpen);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const site = useSite.getState();
        site.setPaletteOpen(!site.paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return open ? <PaletteDialog /> : null;
}

interface LogLine {
  id: number;
  text: string;
  tone: "in" | "out" | "dim" | "err";
}

const MAX_LOG = 14;
let logSeq = 0;

function PaletteDialog() {
  const soundOn = useSite((s) => s.soundOn);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [log, setLog] = useState<LogLine[]>([]);
  const items = useMemo(() => buildItems({ soundOn }), [soundOn]);
  const results = useMemo(() => filterItems(items, query), [items, query]);
  const grouped = query.trim() === "";
  const activeIndex = results.length === 0 ? -1 : Math.min(active, results.length - 1);

  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (item: PaletteItem) => `${baseId}-${item.id}`;
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);

  // Open: remember focus, hold the page still. Close: undo both.
  useEffect(() => {
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timersAtMount = timers.current;
    inputRef.current?.focus();
    const lenis = getLenis();
    const html = document.documentElement;
    const overflow = html.style.overflow;
    if (lenis) lenis.stop();
    else html.style.overflow = "hidden";
    return () => {
      if (lenis) lenis.start();
      else html.style.overflow = overflow;
      for (const t of timersAtMount) window.clearTimeout(t);
      if (back && document.contains(back)) back.focus({ preventScroll: true });
    };
  }, []);

  // Keep the active option in view.
  useEffect(() => {
    if (activeIndex < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const close = () => useSite.getState().setPaletteOpen(false);

  const print = (lines: Omit<LogLine, "id">[]) =>
    setLog((cur) => [...cur, ...lines.map((l) => ({ ...l, id: ++logSeq }))].slice(-MAX_LOG));

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  const runAction = (action: PageAction) => {
    close();
    // Let the dialog unmount (scroll unlocked, focus restored) before the page moves.
    requestAnimationFrame(() => dispatch(action));
  };

  const runTerminal = (command: TerminalCommand, typed: string) => {
    if (command === "clear") {
      setLog([]);
      return;
    }
    print([{ text: `› ${typed}`, tone: "in" }]);
    if (command === "help") {
      print(HELP_LINES.map((text) => ({ text, tone: "dim" as const })));
    } else if (command === "ping") {
      // Each reply waits one HALO packet's time on air.
      const gap = pingIntervalMs();
      print([{ text: "PING kushal: 56 data bytes", tone: "out" }]);
      for (let seq = 1; seq <= 3; seq++) later(() => print([{ text: pingReply(seq), tone: "out" }]), gap * seq);
      later(() => print([{ text: pingFooter(), tone: "dim" }]), gap * 3 + 120);
    } else if (command === "halo-demo") {
      print([{ text: "halo: replaying a fall on the command center", tone: "out" }]);
      // Make sure the simulator is loaded so it can take the scenario, then move to HALO.
      void import("@/features/halo-sim").then(() => {
        later(() => runAction({ type: "startHaloScenario", scenario: "fall" }), 350);
      });
    }
  };

  const run = (item: PaletteItem) => {
    const r = item.run;
    track("palette_command", { kind: r.kind, label: item.label.slice(0, 40) });
    if (r.kind === "action") runAction(r.action);
    else if (r.kind === "sound") {
      useSite.getState().setSoundOn(r.on);
      print([{ text: r.on ? "sound: on" : "sound: off", tone: "dim" }]);
    } else runTerminal(r.command, item.label);
    setQuery("");
    setActive(0);
  };

  const submit = () => {
    const typed = query.trim();
    const command = parseCommand(typed);
    if (command) {
      runTerminal(command, typed);
      setQuery("");
      setActive(0);
      return;
    }
    const item = activeIndex >= 0 ? results[activeIndex] : undefined;
    if (item) {
      run(item);
      return;
    }
    if (typed) {
      print([
        { text: `› ${typed}`, tone: "in" },
        { text: `command not found: ${typed.split(/\s+/)[0]}. Type help for the list.`, tone: "err" },
      ]);
      setQuery("");
    }
  };

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const n = results.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (n === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((activeIndex + step + n) % n);
    } else if (e.key === "Home" && n > 0) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && n > 0) {
      e.preventDefault();
      setActive(n - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  // Escape closes; Tab cycles inside the dialog.
  const onDialogKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== "Tab") return;
    const focusables = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>("input, button, [href], [tabindex]:not([tabindex='-1'])") ?? [],
    ).filter((el) => !el.hasAttribute("disabled"));
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const option = (item: PaletteItem, index: number) => {
    const isActive = index === activeIndex;
    return (
      <div
        key={item.id}
        id={optionId(item)}
        role="option"
        aria-selected={isActive}
        data-index={index}
        onMouseMove={() => {
          if (!isActive) setActive(index);
        }}
        onClick={() => run(item)}
        className={cn(
          "relative flex cursor-pointer items-center justify-between gap-4 px-4 py-2.5 text-sm transition-colors",
          isActive ? "bg-panel-2 text-paper" : "text-mist",
        )}
      >
        <span aria-hidden="true" className={cn("absolute inset-y-1.5 left-0 w-0.5", isActive ? "bg-signal" : "bg-transparent")} />
        <span className={cn("truncate", item.group === "Commands" && "font-mono text-[0.8125rem]")}>{item.label}</span>
        <span className="label shrink-0 text-ash">
          {grouped ? item.hint : [GROUP_SINGULAR[item.group], item.hint].filter(Boolean).join(" · ")}
        </span>
      </div>
    );
  };

  let index = 0;
  return (
    <div className="fixed inset-0" style={{ zIndex: "var(--z-palette)" }}>
      <div aria-hidden="true" className={cn("absolute inset-0 bg-night/75", "kv-backdrop-in")} onClick={close} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${baseId}-title`}
        onKeyDown={onDialogKey}
        className={cn(
          "relative mx-auto mt-[12vh] flex max-h-[76vh] w-[min(38rem,calc(100vw-1.5rem))] flex-col overflow-hidden",
          "rounded-sm border border-rule-strong bg-panel shadow-[0_40px_90px_-30px_rgb(0_0_0/0.9)]",
          "kv-palette-in",
          // What a visitor types is echoed in the log; keep it out of session replay.
          "ph-no-capture",
        )}
      >
        <h2 id={`${baseId}-title`} className="visually-hidden">
          Command palette
        </h2>
        <div className="flex items-center gap-3 border-b border-rule px-4">
          <span aria-hidden="true" className="font-mono text-signal">
            ›
          </span>
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex >= 0 ? optionId(results[activeIndex]) : undefined}
            aria-label="Jump to a chapter or type a command"
            placeholder="Jump to a chapter, or type help"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKey}
            className="h-14 min-w-0 flex-1 bg-transparent font-mono text-sm text-paper outline-none placeholder:text-ash"
          />
          <button
            type="button"
            onClick={close}
            className="label rounded-xs border border-rule px-1.5 py-1 text-ash transition-colors hover:text-paper"
          >
            Esc<span className="visually-hidden"> to close</span>
          </button>
        </div>

        <div
          role="log"
          aria-live="polite"
          aria-label="Command output"
          className={cn("border-rule font-mono text-xs leading-relaxed", log.length > 0 && "border-b px-4 py-3")}
        >
          {log.map((line) => (
            <p
              key={line.id}
              className={cn(
                "break-words whitespace-pre-wrap",
                line.tone === "in" && "text-paper",
                line.tone === "out" && "text-mist",
                line.tone === "dim" && "text-ash",
                line.tone === "err" && "text-p1",
              )}
            >
              {line.text}
            </p>
          ))}
        </div>

        <div ref={listRef} id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto py-1.5">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-mist">No match. Press Enter to run it as a command.</p>
          ) : grouped ? (
            GROUP_ORDER.map((group) => {
              const inGroup = results.filter((r) => r.group === group);
              if (inGroup.length === 0) return null;
              return (
                <div key={group} role="group" aria-label={group} className="py-1">
                  <div role="presentation" className="label px-4 pt-2 pb-1.5 text-ash">
                    {group}
                  </div>
                  {inGroup.map((item) => option(item, index++))}
                </div>
              );
            })
          ) : (
            results.map((item, i) => option(item, i))
          )}
        </div>

        <div className="label flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule px-4 py-2.5 text-ash">
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> move
          </span>
          <span>
            <Kbd>↵</Kbd> run
          </span>
          <span>
            <Kbd>Esc</Kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-grid min-w-[1.4em] place-items-center rounded-xs border border-rule px-1 font-mono text-[0.625rem] text-mist">
      {children}
    </kbd>
  );
}
