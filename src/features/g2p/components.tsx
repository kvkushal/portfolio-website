"use client";

/**
 * Contract module for the G2P chapter visuals. The exported names and props
 * are stable; the implementations live in their own files.
 *
 * - FoldingViz: 57 to 39 phoneme folding. `progress` (0..1) scrubs it,
 *   `getProgress` polls it per frame, `autoplay` loops it.
 * - WordToPhonemes: an example word to syllables to phonemes, baseline and
 *   folded, with a synthetic waveform.
 * - RadioConsole: the team-radio panel that combines both.
 */
export { FoldingViz, type FoldingVizProps } from "./FoldingViz";
export { WordToPhonemes, type WordToPhonemesHandle, type WordToPhonemesProps } from "./WordToPhonemes";
export { RadioConsole, type RadioConsoleProps } from "./RadioConsole";
