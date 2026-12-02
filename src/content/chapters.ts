import type { Chapter } from "./types";

/**
 * Home page chapters in scroll order. Owned by the integrator. Order: who I
 * am (hero, about), where I have worked (experience), what I have built
 * (projects, then P1 to P8), how to reach me (contact).
 */
export const chapters: Chapter[] = [
  { id: "boot", label: "Boot", kicker: "Power on" },
  { id: "hero", label: "Kushal KV", kicker: "Software engineer" },
  { id: "about", label: "About", kicker: "Bio · skills · education" },
  { id: "experience", label: "Experience", kicker: "Amazon · Samsung · leadership" },
  { id: "projects", label: "Projects", kicker: "P1 to P8" },
  { id: "halo", p: 1, label: "HALO", kicker: "Wearable · ESP32 · LoRa" },
  { id: "g2p", p: 2, label: "G2P", kicker: "Speech · Transformers" },
  { id: "detectai", p: 3, label: "DetectAI", kicker: "Android · ML ensemble" },
  { id: "scamshield", p: 4, label: "ScamShield", kicker: "GenAI · Heuristics" },
  { id: "aadhaar-nexus", p: 5, label: "Aadhaar N.E.X.U.S", kicker: "Governance analytics" },
  { id: "hls-monitor", p: 6, label: "HLS Monitor", kicker: "Streaming · Observability" },
  { id: "plantasticcare", p: 7, label: "PlantasticCare", kicker: "Full stack · PWA" },
  { id: "f1-race-predictor", p: 8, label: "F1 Predictor", kicker: "LightGBM · FastAPI" },
  { id: "radio", label: "Contact", kicker: "Email · radio · resume" },
];

export const chapterById = Object.fromEntries(chapters.map((c) => [c.id, c])) as Record<
  Chapter["id"],
  Chapter
>;
