import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}

/** Clamp x into [min, max]. */
export function clamp(x: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, x));
}

/** Map x from [a, b] to [0, 1], clamped. */
export function progressBetween(x: number, a: number, b: number): number {
  return clamp((x - a) / (b - a));
}

export const SITE_URL = "https://kushalkv.vercel.app";
