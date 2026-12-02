import { PROJECT_SLUGS, type Project, type ProjectSlug } from "../types";
import { aadhaarNexus } from "./aadhaar-nexus";
import { detectai } from "./detectai";
import { f1RacePredictor } from "./f1-race-predictor";
import { g2p } from "./g2p";
import { halo } from "./halo";
import { hlsMonitor } from "./hls-monitor";
import { plantasticcare } from "./plantasticcare";
import { scamshield } from "./scamshield";

export { DIAGRAM_GRID, DIAGRAM_NODE } from "./diagram";

/**
 * Every project by slug. The annotation turns a missing or unknown slug into a
 * compile error.
 */
export const projectBySlug: Readonly<Record<ProjectSlug, Project>> = {
  halo,
  g2p,
  detectai,
  scamshield,
  "aadhaar-nexus": aadhaarNexus,
  "hls-monitor": hlsMonitor,
  plantasticcare,
  "f1-race-predictor": f1RacePredictor,
};

/** All projects in timing-tower order, P1 HALO to P8 F1 Race Predictor. */
export const projects: readonly Project[] = Object.values(projectBySlug).sort((a, b) => a.p - b.p);

export function isProjectSlug(value: string): value is ProjectSlug {
  return (PROJECT_SLUGS as readonly string[]).includes(value);
}

/** Look up a project from an untrusted string, such as a route parameter. */
export function getProject(slug: string): Project | undefined {
  return isProjectSlug(slug) ? projectBySlug[slug] : undefined;
}

/** The project after `slug` in tower order; P8 wraps round to P1. */
export function nextProject(slug: ProjectSlug): Project {
  const index = projects.findIndex((project) => project.slug === slug);
  return projects[(index + 1) % projects.length];
}
