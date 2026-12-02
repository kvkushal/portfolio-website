import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildKnowledge } from "./build-knowledge";

/**
 * Chip's persona and knowledge for the chat route. Server-only: the prompt
 * stays out of client bundles, and the persona is read from disk.
 *
 * persona.md is read with a process.cwd() path, the pattern Next.js documents
 * for files a route needs at runtime, so output file tracing ships it with the
 * function.
 */

let persona: string | null = null;
let knowledge: string | null = null;

export function chipPersona(): string {
  // Read on every request in development, so persona edits apply without a restart.
  if (persona === null || process.env.NODE_ENV !== "production") {
    persona = readFileSync(join(process.cwd(), "src/content/chip/persona.md"), "utf8").trim();
  }
  return persona;
}

export function chipKnowledge(): string {
  knowledge ??= buildKnowledge();
  return knowledge;
}
