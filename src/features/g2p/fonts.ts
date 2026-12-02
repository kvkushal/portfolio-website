import { Noto_Sans_Gujarati } from "next/font/google";
import type { ScriptId } from "./data/inventory";

/**
 * Gujarati script for the G2P visuals. Devanagari uses the global --font-deva
 * from the root layout. Not preloaded: only this chapter needs it, and the
 * fallback stack covers the moment before it arrives.
 */
export const notoGujarati = Noto_Sans_Gujarati({
  subsets: ["gujarati"],
  weight: ["400", "500"],
  display: "swap",
  preload: false,
  fallback: ["Gujarati Sangam MN", "Shruti", "sans-serif"],
});

/** Class for text in a given script. */
export function scriptClass(script: ScriptId): string {
  return script === "gujr" ? notoGujarati.className : "font-deva";
}
