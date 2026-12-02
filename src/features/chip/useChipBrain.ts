"use client";

import { useEffect, useState } from "react";
import {
  ChipView,
  attachChipView,
  getChipEngine,
  type ChipCommand,
  type ChipDebug,
  type FallSide,
} from "./engine";
import type { VisemeOptions } from "./visemes";

export interface ChipBrainOptions {
  /**
   * Watch for falls (shaken pointer, flicked phone) and raise the site's P0
   * alert. One Chip per page should do this; the dock does.
   */
  fall?: boolean;
  /** Side to fall towards. Defaults to "auto" (away from the shake). */
  fallSide?: FallSide;
}

/** The handle a live <Chip brain={...} /> renders from. */
export type ChipBrain = ChipView;

/**
 * Chip's behaviour: gaze, blinks, idles, sleep, thinking and talking faces,
 * and fall detection. Every live Chip on the page shares one engine, so they
 * all show the same state; only the gaze is worked out per Chip.
 *
 * Nothing here causes React renders. The engine writes LED brightness and
 * body transforms straight to the DOM nodes <Chip> hands it.
 */
export function useChipBrain(options: ChipBrainOptions = {}): ChipBrain {
  const [view] = useState(() => new ChipView());
  const fall = options.fall ?? false;
  const fallSide = options.fallSide ?? "auto";

  useEffect(() => {
    view.configure({ fall, fallSide });
  }, [view, fall, fallSide]);

  useEffect(() => attachChipView(view), [view]);

  return view;
}

/**
 * Drive Chip's mouth from answer text. Call it with each streamed chunk;
 * chunks queue up. Chip switches to "talking" and goes back to idle (or
 * attentive, if the radio is open) by itself once the queued shapes have
 * played. Returns the queued duration in ms.
 */
export function chipSpeak(text: string, options?: VisemeOptions): number {
  if (typeof window === "undefined") return 0;
  return getChipEngine().speak(text, options);
}

/** Stop talking now and drop anything queued. */
export function chipStopSpeaking(): void {
  if (typeof window === "undefined") return;
  getChipEngine().stopSpeaking();
}

/** Force a behaviour (dev preview, or another feature wanting a reaction). */
export function chipCommand(command: ChipCommand): void {
  if (typeof window === "undefined") return;
  getChipEngine().command(command);
}

/** Snapshot of the state machine and fall detector, for the dev preview. */
export function getChipDebug(): ChipDebug {
  return getChipEngine().debug();
}

/**
 * Turn on phone motion sensing. On iOS this asks for permission, so call it
 * straight from a click or tap handler. Elsewhere it resolves at once.
 */
export function requestChipMotion(): Promise<"granted" | "denied" | "unsupported"> {
  return getChipEngine().requestMotion();
}
