"use client";

import type { ProjectSlug } from "@/content/types";
import { AadhaarViz } from "./AadhaarViz";
import { DetectViz } from "./DetectViz";
import { F1Viz } from "./F1Viz";
import { G2PViz } from "./G2PViz";
import { HaloViz } from "./HaloViz";
import { HlsViz } from "./HlsViz";
import { PlantViz } from "./PlantViz";
import { ScamViz } from "./ScamViz";

export interface MiniVizProps {
  /** Pause the animation (for example while a home chapter is off screen). Defaults to true. */
  active?: boolean;
  /** Classes for the panel, e.g. a different aspect ratio than the default 4:3. */
  className?: string;
}

const VIZ: Record<ProjectSlug, (props: MiniVizProps) => React.ReactNode> = {
  halo: HaloViz,
  g2p: G2PViz,
  detectai: DetectViz,
  scamshield: ScamViz,
  "aadhaar-nexus": AadhaarViz,
  "hls-monitor": HlsViz,
  plantasticcare: PlantViz,
  "f1-race-predictor": F1Viz,
};

/**
 * Small animated visual for a project: home chapter overlays, cards, the lite
 * tier and the project page header. Each one shows a process from the
 * project, uses only labels and numbers from src/content (simulated readouts
 * are badged SIM, generated data "Illustrative" or "Sample"), pauses off
 * screen and draws one still frame under reduced motion.
 */
export function ProjectMiniViz({ slug, active, className }: { slug: ProjectSlug } & MiniVizProps) {
  const Viz = VIZ[slug];
  return <Viz active={active} className={className} />;
}
