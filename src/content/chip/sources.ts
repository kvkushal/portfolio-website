import type { ChapterId } from "../types";

/**
 * Which part of the site an answer drew on. The route matches the answer text
 * against these terms after it finishes streaming and sends the ids as the
 * answer's source links, so links never depend on the model formatting a
 * citation correctly.
 *
 * Terms are matched case-insensitively on word boundaries. Keep them specific:
 * a term that appears in ordinary answers ("data", "model") would attach a
 * wrong link to everything.
 */
export const SOURCE_TERMS: Readonly<Record<Exclude<ChapterId, "boot">, readonly string[]>> = {
  hero: ["software engineer", "ML and backends"],
  about: ["BMS College of Engineering", "graduates in 2027", "his skills"],
  projects: ["eight projects", "P1 to P8", "all projects"],
  halo: [
    "HALO",
    "LoRa",
    "ESP-NOW",
    "first responder",
    "first responders",
    "arm strap",
    "chest strap",
    "MAX30102",
    "MPU6050",
    "BME280",
    "RA-02",
    "MAYDAY",
    "fall detection",
    "command center",
    "Hemanth Raj MV",
    "Physiological Strain Index",
  ],
  g2p: [
    "G2P",
    "grapheme",
    "phoneme",
    "phonemes",
    "VITS",
    "DNSMOS",
    "Gujarati",
    "Marathi",
    "text-to-speech",
  ],
  detectai: ["DetectAI", "AI-generated", "chatgpt-detector-roberta", "sdxl-detector", "AI-image-detector"],
  scamshield: ["ScamShield", "job scam", "scam", "Langflow", "OpenRouter", "GenAI Hackathon"],
  "aadhaar-nexus": ["Aadhaar", "N.E.X.U.S", "UIDAI", "Digital Equity Index", "Streamlit"],
  "hls-monitor": ["HLS", "Amagi", "Amagination", "media sequence", "media-sequence", "FFprobe", "Socket.io"],
  plantasticcare: ["PlantasticCare", "plant library", "indoor plants", "PWA"],
  "f1-race-predictor": ["F1 Race Predictor", "race predictor", "LightGBM", "FastF1", "Ergast", "qualifying"],
  experience: [
    "Amazon",
    "Shop with Points",
    "JCB Points",
    "GDPR",
    "Samsung",
    "intern",
    "DSync",
    "PhaseShift",
    "UTSAV",
    "BMS College of Engineering",
    "BMSCE",
  ],
  radio: ["kushalkv2004@gmail.com", "LinkedIn", "resume", "get in touch", "contact section"],
};

const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// \b does not work around Devanagari or symbols, so match on "not a letter or digit" instead.
const PATTERNS = Object.entries(SOURCE_TERMS).map(([id, terms]) => ({
  id: id as Exclude<ChapterId, "boot">,
  pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu"),
}));

/** Most links an answer shows. */
export const MAX_SOURCES = 3;

/**
 * Source ids for an answer, in the order they first appear in the text.
 * `extra` ids (from page actions) come first; duplicates are dropped.
 */
export function findSources(text: string, extra: readonly ChapterId[] = []): ChapterId[] {
  const found = PATTERNS.flatMap(({ id, pattern }) => {
    const match = pattern.exec(text);
    return match ? [{ id, at: match.index }] : [];
  })
    .sort((a, b) => a.at - b.at)
    .map((hit) => hit.id);
  return [...new Set<ChapterId>([...extra.filter((id) => id !== "boot"), ...found])].slice(0, MAX_SOURCES);
}
