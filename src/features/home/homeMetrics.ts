import type { Metric, Project, ProjectSlug } from "@/content/types";
import { leadingNumber } from "@/lib/motion/meter-format";

/**
 * Which of each project's content metrics the home chapter shows (by label),
 * and whether the readout counts from the old value in the metric's context
 * line. The numbers themselves always come from src/content/projects/.
 */
interface Pick {
  label: string;
  /** Count from the first number in `context` (e.g. 963.6 ms down to 369.7 ms). */
  fromContext?: boolean;
}

const PICKS: Readonly<Record<ProjectSlug, readonly Pick[]>> = {
  halo: [
    { label: "LoRa airtime per packet", fromContext: true },
    { label: "Channel busy at one packet a second", fromContext: true },
    { label: "Max delay before an emergency packet" },
  ],
  g2p: [
    { label: "Phoneme error rate" },
    { label: "Fewer phoneme classes" },
    { label: "Phoneme error rate after folding" },
  ],
  detectai: [{ label: "Hugging Face detectors" }, { label: "End-to-end time per check" }, { label: "Mixed test samples" }],
  scamshield: [{ label: "Heuristic scam indicators" }, { label: "Layer weights" }, { label: "Time per check" }],
  "aadhaar-nexus": [{ label: "Districts scored" }, { label: "States and UTs" }, { label: "Digital Equity Index scale" }],
  "hls-monitor": [
    { label: "Polling interval per stream" },
    { label: "Health score per stream" },
    { label: "Metrics and audit log retention" },
  ],
  plantasticcare: [{ label: "Indoor plants in the library" }, { label: "Library filters" }, { label: "REST endpoints" }],
  "f1-race-predictor": [{ label: "Circuits on the 2025 calendar" }, { label: "LightGBM models" }, { label: "Data sources" }],
};

/**
 * On the full tier the HALO rig already labels airtime and channel use in the
 * scene, so the overlay shows HALO's other headline numbers instead.
 */
const FULL_TIER_PICKS: Readonly<Partial<Record<ProjectSlug, readonly Pick[]>>> = {
  halo: [
    { label: "Max delay before an emergency packet" },
    { label: "Largest heart-rate gap to a Galaxy Watch" },
    { label: "Priority test cases correct" },
  ],
};

export interface HomeMetric extends Metric {
  /** Where the readout starts counting, when it is not 0. */
  from?: number;
}

/** Up to `count` metrics for the chapter; falls back to content order if a picked label is missing. */
export function homeMetrics(project: Project, tier: "full" | "lite" = "lite", count = 3): HomeMetric[] {
  const out: HomeMetric[] = [];
  const picks = (tier === "full" ? FULL_TIER_PICKS[project.slug] : undefined) ?? PICKS[project.slug] ?? [];
  for (const pick of picks) {
    const metric = project.metrics.find((m) => m.label === pick.label);
    if (!metric || out.some((m) => m.label === metric.label)) continue;
    out.push(pick.fromContext ? { ...metric, from: leadingNumber(metric.context) } : { ...metric });
  }
  for (const metric of project.metrics) {
    if (out.length >= count) break;
    if (!out.some((m) => m.label === metric.label)) out.push({ ...metric });
  }
  return out.slice(0, count);
}
