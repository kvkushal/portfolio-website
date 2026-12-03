/**
 * Content model. Everything the site says about Kushal lives in src/content/
 * and follows these types. Facts must trace to docs/CONTENT-SOURCES.md.
 */

export const PROJECT_SLUGS = [
  "halo",
  "g2p",
  "detectai",
  "scamshield",
  "aadhaar-nexus",
  "hls-monitor",
  "plantasticcare",
  "f1-race-predictor",
] as const;

export type ProjectSlug = (typeof PROJECT_SLUGS)[number];

export const CHAPTER_IDS = [
  "boot",
  "hero",
  "about",
  "experience",
  "projects",
  ...PROJECT_SLUGS,
  "radio",
] as const;

export type ChapterId = (typeof CHAPTER_IDS)[number];

/** A number worth showing, with where it came from. */
export interface Metric {
  /** Display value, e.g. "369.7". Keep the unit separate. */
  value: string;
  unit?: string;
  /** Short label, e.g. "LoRa airtime per packet". */
  label: string;
  /** Optional comparison, e.g. "was 963.6 ms as text". */
  context?: string;
  /** Pointer into docs/CONTENT-SOURCES.md, e.g. "HALO-POSTER results table". */
  source: string;
}

export interface LinkRef {
  label: string;
  href: string;
  kind: "github" | "live" | "apk" | "demo" | "email" | "linkedin" | "resume" | "other";
}

export interface MediaVideo {
  src: string;
  poster?: string;
  caption: string;
}

export interface MediaImage {
  /** Path under /public, e.g. "/images/halo/live.webp". */
  src: string;
  alt: string;
  caption?: string;
  width: number;
  height: number;
}

export type DiagramNodeKind = "device" | "radio" | "service" | "store" | "ui" | "model" | "external" | "person";

export interface DiagramNode {
  id: string;
  label: string;
  sublabel?: string;
  /** Layout position in diagram units (the diagram's own width/height box). */
  x: number;
  y: number;
  kind: DiagramNodeKind;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
  /** Packets animate along edges; set false for static relations. */
  animated?: boolean;
  dashed?: boolean;
}

export interface Diagram {
  width: number;
  height: number;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export interface ProjectSection {
  heading: string;
  points: string[];
}

export interface Project {
  slug: ProjectSlug;
  /** Position on the timing tower: 1 for HALO through 8 for F1. */
  p: number;
  title: string;
  /** Few-word kicker, e.g. "Wearable · ESP32 · LoRa". */
  kicker: string;
  /** One sentence that says what it is. */
  oneLiner: string;
  /** Where and when, e.g. "Capstone, BMS College of Engineering, 2026". */
  context: string;
  /**
   * Team projects only. The note says it was a team project and who was on
   * the team. It never says who built which part, Kushal's own part included.
   */
  team?: {
    note: string;
  };
  award?: string;
  stack: string[];
  problem: string[];
  /** How the system works, section by section. Describes the system, never who built which part. */
  built: ProjectSection[];
  metrics: Metric[];
  decisions: string[];
  diagram: Diagram;
  links: LinkRef[];
  video?: MediaVideo;
  images: MediaImage[];
  /** Plain-text facts Chip may use when answering about this project. */
  chipNotes: string[];
}

export interface ExperienceItem {
  id: "amazon" | "samsung";
  org: string;
  role: string;
  team?: string;
  start: string; // "2026-07"
  end: string; // "2026-12"
  periodLabel: string; // "Jul to Dec 2026"
  bullets: string[];
  tags: string[];
  /** Project page that goes deeper, if any. */
  project?: ProjectSlug;
}

export interface LeadershipItem {
  role: string;
  org: string;
  periodLabel: string;
  note: string;
}

export interface Profile {
  name: string;
  shortName: string;
  location: string;
  email: string;
  links: LinkRef[];
  /** Three real numbers shown as a timing strip under the name in the hero. */
  heroStats: Metric[];
  /** One plain line under the name. */
  role: string;
  /** The About section: two or three short first-person paragraphs. */
  about: string[];
  intro: string;
  education: {
    school: string;
    degree: string;
  };
  leadership: LeadershipItem[];
  awards: string[];
  skills: { group: string; items: string[] }[];
  resumeHref: string;
  /** One line under the role in the hero, e.g. where he has interned. */
  credentials: string;
  contactFormEndpoint: string;
}

export interface Chapter {
  id: ChapterId;
  /** P-number for project chapters. */
  p?: number;
  /** Label on the timing tower, e.g. "HALO". */
  label: string;
  /** Short kicker shown with the label. */
  kicker: string;
}
