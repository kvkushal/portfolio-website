"use client";

import type { ChapterId, ProjectSlug } from "@/content/types";

/**
 * Page-action bus. The radio (chat function calls), the command palette, the
 * timing tower and keyboard shortcuts all go through dispatch(). Handlers are
 * registered once by <ActionRouter> in the root providers.
 */

export const HALO_SCENARIOS = ["fall", "co-leak", "heat-stress", "link-loss", "arm-dropout", "calm"] as const;
export type HaloScenario = (typeof HALO_SCENARIOS)[number];

export type PageAction =
  | { type: "flyTo"; chapter: ChapterId }
  | { type: "openProject"; slug: ProjectSlug }
  | { type: "startHaloScenario"; scenario: HaloScenario }
  | { type: "openResume" }
  | { type: "openContact" }
  | { type: "openRadio" };

type Handler = (action: PageAction) => void;

const handlers = new Set<Handler>();

export function dispatch(action: PageAction): void {
  for (const h of handlers) h(action);
}

export function onAction(handler: Handler): () => void {
  handlers.add(handler);
  return () => {
    handlers.delete(handler);
  };
}
