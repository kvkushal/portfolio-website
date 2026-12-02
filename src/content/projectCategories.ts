import type { ProjectSlug } from "./types";

/** How the projects group on the Projects intro and the /work page. */
export const PROJECT_CATEGORIES: readonly { id: string; label: string; slugs: readonly ProjectSlug[] }[] = [
  { id: "systems", label: "Systems and hardware", slugs: ["halo", "hls-monitor"] },
  { id: "ml", label: "ML and AI", slugs: ["g2p", "detectai", "scamshield", "f1-race-predictor"] },
  { id: "data-web", label: "Data and web", slugs: ["aadhaar-nexus", "plantasticcare"] },
];
