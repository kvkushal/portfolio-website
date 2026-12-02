"use client";

import { chipSpeak, chipStopSpeaking, textToVisemes, type Viseme, type VisemeCue } from "@/features/chip";

/**
 * What the radio's waveform shows, kept outside React. The transcript feeds
 * it the text it reveals; the waveform reads it every frame. Chip's mouth gets
 * the same text through chipSpeak(), so trace and mouth follow one timeline.
 */

export type SignalMode = "standby" | "waiting" | "speaking" | "down";

/** How open each mouth shape is, as trace amplitude. */
const AMPLITUDE: Readonly<Record<Viseme, number>> = {
  a: 1,
  o: 0.82,
  e: 0.7,
  u: 0.56,
  l: 0.44,
  fv: 0.32,
  mbp: 0.16,
  rest: 0.04,
};

interface QueuedCue extends VisemeCue {
  start: number;
}

const listeners = new Set<() => void>();
let mode: SignalMode = "standby";
let queue: QueuedCue[] = [];
let queueEnd = 0;
let endTimer: ReturnType<typeof setTimeout> | undefined;

function notify() {
  for (const listener of listeners) listener();
}

/** Back to standby once everything queued has played. Runs on a timer, so it works without animation frames. */
function scheduleEnd() {
  clearTimeout(endTimer);
  endTimer = setTimeout(
    () => {
      if (mode === "speaking" && performance.now() >= queueEnd - 5) {
        queue = [];
        mode = "standby";
        notify();
      } else if (mode === "speaking") {
        scheduleEnd();
      }
    },
    Math.max(0, queueEnd - performance.now()) + 20,
  );
}

export const radioSignal = {
  get mode(): SignalMode {
    return mode;
  },

  set(next: Exclude<SignalMode, "speaking">) {
    if (mode === next) return;
    clearTimeout(endTimer);
    mode = next;
    queue = [];
    queueEnd = 0;
    notify();
  },

  /**
   * Queue revealed text as speech lasting about `ms`. Drives the trace and
   * Chip's mouth together.
   */
  speak(text: string, ms: number) {
    const now = performance.now();
    const cues = textToVisemes(text, { maxMs: ms });
    if (cues.length === 0) return;
    let start = Math.max(now, queueEnd);
    // Do not let the trace fall far behind the text.
    if (start - now > 600) start = now + 600;
    for (const cue of cues) {
      queue.push({ ...cue, start });
      start += cue.ms;
    }
    queueEnd = start;
    queue = queue.filter((cue) => cue.start + cue.ms > now);
    const changed = mode !== "speaking";
    mode = "speaking";
    chipSpeak(text, { maxMs: ms });
    scheduleEnd();
    if (changed) notify();
  },

  /** Stop speaking now (stopped answers, errors, closing mid-answer). */
  hush(next: Exclude<SignalMode, "speaking"> = "standby") {
    clearTimeout(endTimer);
    const wasSpeaking = mode === "speaking";
    queue = [];
    queueEnd = 0;
    if (wasSpeaking) chipStopSpeaking();
    mode = next;
    notify();
  },

  /** Trace amplitude at `now`, 0 to 1. */
  amplitude(now: number): number {
    if (mode !== "speaking") return 0;
    while (queue.length > 0 && queue[0].start + queue[0].ms <= now) queue.shift();
    const cue = queue[0];
    if (!cue) return 0;
    return cue.start <= now ? AMPLITUDE[cue.viseme] : AMPLITUDE.rest;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
