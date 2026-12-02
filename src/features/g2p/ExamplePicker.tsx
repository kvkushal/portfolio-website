"use client";

import { useRef, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import { EXAMPLES, LANGUAGES, type LangId } from "./data/examples";
import { scriptClass } from "./fonts";

interface ExamplePickerProps {
  value: string;
  onChange: (id: string) => void;
  /** "list": plain rows. "keys": hardware-style channel keys. */
  variant?: "list" | "keys";
  label?: string;
  className?: string;
}

const LANG_ORDER: readonly LangId[] = ["hi", "mr", "gu"];

/**
 * Single-choice list of the example words, grouped by language. A radio
 * group: arrow keys move the choice, Tab leaves the group.
 */
export function ExamplePicker({
  value,
  onChange,
  variant = "list",
  label = "Example word",
  className,
}: ExamplePickerProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const index = Math.max(
    0,
    EXAMPLES.findIndex((e) => e.id === value),
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % EXAMPLES.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + EXAMPLES.length) % EXAMPLES.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = EXAMPLES.length - 1;
    else return;
    event.preventDefault();
    onChange(EXAMPLES[next].id);
    groupRef.current?.querySelector<HTMLElement>(`[data-example="${EXAMPLES[next].id}"]`)?.focus();
  };

  const keys = variant === "keys";

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn("@container grid grid-cols-3 gap-2", className)}
    >
      {LANG_ORDER.map((lang) => {
        const meta = LANGUAGES[lang];
        return (
          <div key={lang} className="flex min-w-0 flex-col gap-2">
            <p className="label truncate text-mist/80" aria-hidden="true">
              {lang.toUpperCase()}
              <span className="hidden @[24rem]:inline"> · {meta.name}</span>
            </p>
            {EXAMPLES.filter((e) => e.lang === lang).map((e) => {
              const checked = e.id === value;
              const channel = EXAMPLES.indexOf(e) + 1;
              return (
                <button
                  key={e.id}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  aria-label={`${e.word}, ${e.romanisation}, ${e.gloss}. ${meta.name}.`}
                  tabIndex={checked ? 0 : -1}
                  data-example={e.id}
                  onClick={() => onChange(e.id)}
                  className={cn(
                    "group/key relative flex min-w-0 flex-col justify-center gap-0.5 rounded-xs border px-2.5 text-left transition-[border-color,background-color] duration-150",
                    keys
                      ? "h-14 bg-panel-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.05),0_1px_0_rgb(0_0_0/0.7)] active:translate-y-px"
                      : "h-12 bg-transparent",
                    checked ? "border-signal/70" : "border-rule-strong hover:border-mist/50",
                  )}
                >
                  {keys ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "absolute top-2 right-2 size-1 rounded-full transition-colors",
                        checked ? "bg-signal shadow-[0_0_6px_var(--color-signal)]" : "bg-rule-strong",
                      )}
                    />
                  ) : null}
                  <span
                    lang={meta.tag}
                    className={cn(
                      // No overflow clipping: vowel signs sit above and below the line box.
                      "pr-3 text-[17px] leading-[1.3] whitespace-nowrap",
                      scriptClass(meta.script),
                      checked ? "text-paper" : "text-mist group-hover/key:text-paper",
                    )}
                  >
                    {e.word}
                  </span>
                  <span className="flex items-baseline justify-between gap-2" aria-hidden="true">
                    <span className="font-serif text-[13px] leading-tight whitespace-nowrap text-mist italic">{e.romanisation}</span>
                    <span className="hidden font-mono text-[10px] leading-none text-mist/80 tabular @[26rem]:inline">
                      {String(channel).padStart(2, "0")}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
