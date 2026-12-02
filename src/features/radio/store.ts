"use client";

import { create } from "zustand";
import type { ChapterId } from "@/content/types";
import type { RadioAction, RadioErrorCode, RadioMode } from "./protocol";
import { fetchTransport, type Transport } from "./transport";

/**
 * The radio's conversation. Lives outside React so it survives the panel
 * closing and page changes; nothing here is saved to storage.
 */

export interface UserTurn {
  id: string;
  kind: "user";
  text: string;
  at: number;
}

export type ChipTurnStatus = "waiting" | "streaming" | "done" | "stopped" | "error";

export interface ChipTurn {
  id: string;
  kind: "chip";
  at: number;
  origin: "model" | "faq";
  /** FAQ entry this answer came from. */
  faqId?: string;
  /** Everything received so far. The transcript reveals it at reading pace. */
  text: string;
  status: ChipTurnStatus;
  sources: ChapterId[];
  actions: RadioAction[];
  model?: string;
  truncated?: boolean;
  error?: RadioErrorCode;
  /** No first token after a few seconds. */
  slow?: boolean;
  /** The reveal has caught up (or was skipped). */
  revealed: boolean;
  /** On phones, close the sheet once the answer has played, so the page it moved to is visible. */
  closeWhenRevealed?: boolean;
}

export type Turn = UserTurn | ChipTurn;

interface RadioState {
  turns: Turn[];
  mode: RadioMode;
  /** A model answer is in flight. */
  busy: boolean;
  transport: Transport;
  setMode: (mode: RadioMode) => void;
  setTransport: (transport: Transport) => void;
  clear: () => void;
}

export const useRadio = create<RadioState>((set) => ({
  turns: [],
  mode: "recruiter",
  busy: false,
  transport: fetchTransport,
  setMode: (mode) => set({ mode }),
  setTransport: (transport) => set({ transport }),
  clear: () => set({ turns: [] }),
}));

let seq = 0;
export const nextTurnId = (): string => `t${++seq}`;

export function appendTurns(...turns: Turn[]): void {
  useRadio.setState((s) => ({ turns: [...s.turns, ...turns] }));
}

/** Update one Chip turn in place. */
export function patchChipTurn(id: string, patch: Partial<ChipTurn> | ((turn: ChipTurn) => Partial<ChipTurn>)): void {
  useRadio.setState((s) => ({
    turns: s.turns.map((turn) =>
      turn.id === id && turn.kind === "chip" ? { ...turn, ...(typeof patch === "function" ? patch(turn) : patch) } : turn,
    ),
  }));
}
