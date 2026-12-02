import type { ProjectSlug } from "@/content/types";

/**
 * Facts about the demo video files themselves, measured on 2026-12-01 with
 * ffprobe against the Cloudinary URLs in src/content/projects/. The content
 * type has no frame size, so the page uses these to reserve the player's box
 * before anything loads (no layout shift). media.test.ts checks that each
 * project's local poster has the same aspect ratio.
 */
export interface VideoFile {
  width: number;
  height: number;
  seconds: number;
  bytes: number;
}

export const VIDEO_FILES: Partial<Record<ProjectSlug, VideoFile>> = {
  detectai: { width: 1080, height: 2340, seconds: 103.8, bytes: 8_149_760 },
  scamshield: { width: 1280, height: 720, seconds: 170.9, bytes: 7_236_917 },
  "aadhaar-nexus": { width: 1832, height: 1080, seconds: 110.0, bytes: 42_907_160 },
  "hls-monitor": { width: 1826, height: 1082, seconds: 93.0, bytes: 97_471_495 },
  plantasticcare: { width: 1894, height: 1022, seconds: 107.4, bytes: 90_447_056 },
};

/** "1:44" */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** "7.8 MB" (decimal megabytes, one decimal under 10). */
export function formatBytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}
