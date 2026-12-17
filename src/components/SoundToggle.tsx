"use client";

import { toggleSound } from "@/lib/sound/runtime";
import { useSite } from "@/lib/store";
import { track } from "@/lib/telemetry";
import { cn } from "@/lib/utils";

/**
 * The site sound setting (useSite soundOn, off by default). Turning it on
 * creates the audio inside this click and remembers the choice in
 * localStorage ("kv-sound"); see src/lib/sound/runtime.ts. Every sound has a
 * visual counterpart, so nothing depends on hearing it.
 */
export function SoundToggle({ className, plain = false }: { className?: string; plain?: boolean }) {
  const soundOn = useSite((s) => s.soundOn);
  return (
    <button
      type="button"
      aria-pressed={soundOn}
      onClick={() => {
        const next = !useSite.getState().soundOn;
        toggleSound(next);
        track("sound_toggle", { on: next });
      }}
      className={cn(
        "group inline-flex items-center gap-2 transition-colors hover:text-paper",
        plain ? "text-[0.9375rem] text-mist" : "label text-ash",
        className,
      )}
    >
      <span aria-hidden="true" className="flex h-2.5 items-end gap-[2px]">
        {[0.45, 1, 0.7].map((h, i) => (
          <span
            key={i}
            className={cn("w-[2px] transition-colors", soundOn ? "bg-signal" : "bg-rule-strong group-hover:bg-mist")}
            style={{ height: `${h * 100}%` }}
          />
        ))}
      </span>
      Sound
      <span aria-hidden="true" className={soundOn ? "text-paper" : undefined}>
        {plain ? (soundOn ? "on" : "off") : soundOn ? "On" : "Off"}
      </span>
    </button>
  );
}
