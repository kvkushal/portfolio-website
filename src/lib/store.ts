"use client";

import { create } from "zustand";
import type { ChapterId, ProjectSlug } from "@/content/types";

/**
 * Global client state. Owned by the integrator; features read from it and call
 * its setters. High-frequency values (scroll progress) are read with
 * useSite.getState() or subscribe() inside render loops, never via hooks that
 * re-render every frame.
 */

export type Tier = "pending" | "full" | "lite";
export type SceneMode = "off" | "home" | "lab" | `project:${ProjectSlug}`;
export type ChipState =
  | "idle"
  | "attentive"
  | "sleeping"
  | "thinking"
  | "talking"
  | "fallen"
  | "recovering";

export type AlertLevel = "P0" | "P1" | "P2";

/**
 * Why a device that could run the 3D view shows the lite tier instead:
 * WebGL unavailable, a software renderer, a crash in the scene, or a lost
 * graphics context that the browser did not restore.
 */
export type SceneIssue = "webgl-off" | "software-gpu" | "scene-error" | "context-lost";

export interface SiteAlert {
  id: string;
  level: AlertLevel;
  title: string;
  detail?: string;
  /** ms since epoch, client clock */
  at: number;
}

interface SiteState {
  tier: Tier;
  sceneIssue: SceneIssue | null;
  reducedMotion: boolean;
  sceneMode: SceneMode;
  /** True once any page asked for the scene; the canvas mounts then and stays. */
  sceneRequested: boolean;
  chapter: ChapterId;
  /** 0..1 across the whole home rail. */
  railProgress: number;
  /** 0..1 within the current chapter. */
  chapterProgress: number;
  bootDone: boolean;
  chipState: ChipState;
  radioOpen: boolean;
  paletteOpen: boolean;
  soundOn: boolean;
  alerts: SiteAlert[];

  setTier: (tier: Tier) => void;
  setSceneIssue: (issue: SceneIssue | null) => void;
  setReducedMotion: (v: boolean) => void;
  setSceneMode: (mode: SceneMode) => void;
  setChapter: (chapter: ChapterId) => void;
  setRail: (railProgress: number, chapterProgress: number) => void;
  setBootDone: (v: boolean) => void;
  setChipState: (s: ChipState) => void;
  setRadioOpen: (v: boolean) => void;
  setPaletteOpen: (v: boolean) => void;
  setSoundOn: (v: boolean) => void;
  raiseAlert: (a: Omit<SiteAlert, "id" | "at">) => string;
  dismissAlert: (id: string) => void;
}

let alertSeq = 0;

export const useSite = create<SiteState>((set) => ({
  tier: "pending",
  sceneIssue: null,
  reducedMotion: false,
  sceneMode: "off",
  sceneRequested: false,
  chapter: "boot",
  railProgress: 0,
  chapterProgress: 0,
  bootDone: false,
  chipState: "idle",
  radioOpen: false,
  paletteOpen: false,
  soundOn: false,
  alerts: [],

  setTier: (tier) => set({ tier }),
  setSceneIssue: (sceneIssue) => set({ sceneIssue }),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
  setSceneMode: (sceneMode) =>
    set((s) => ({ sceneMode, sceneRequested: s.sceneRequested || sceneMode !== "off" })),
  setChapter: (chapter) => set({ chapter }),
  setRail: (railProgress, chapterProgress) => set({ railProgress, chapterProgress }),
  setBootDone: (bootDone) => set({ bootDone }),
  setChipState: (chipState) => set({ chipState }),
  setRadioOpen: (radioOpen) => set({ radioOpen }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setSoundOn: (soundOn) => set({ soundOn }),
  raiseAlert: (a) => {
    const id = `alert-${++alertSeq}`;
    set((s) => ({ alerts: [...s.alerts.slice(-4), { ...a, id, at: Date.now() }] }));
    return id;
  },
  dismissAlert: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),
}));
