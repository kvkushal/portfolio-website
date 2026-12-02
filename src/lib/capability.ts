"use client";

import type { SceneIssue, Tier } from "./store";

/**
 * Decide between the full 3D experience and the lite 2D one.
 * Full needs a fine pointer, a viewport at least 1024 px wide, WebGL2 on a
 * hardware renderer and no reduced-motion preference. Override for testing
 * with ?tier=full or ?tier=lite.
 */
export function detectTier(): Exclude<Tier, "pending"> {
  return detectTierDetail().tier;
}

/**
 * detectTier plus the reason a capable device (fine pointer, wide window, no
 * reduced motion) still gets the lite tier, so the page can say why.
 */
export function detectTierDetail(): { tier: Exclude<Tier, "pending">; issue: SceneIssue | null } {
  if (typeof window === "undefined") return { tier: "lite", issue: null };

  const override = new URLSearchParams(window.location.search).get("tier");
  if (override === "full" || override === "lite") return { tier: override, issue: null };

  const finePointer = window.matchMedia("(pointer: fine)").matches;
  const wide = window.innerWidth >= 1024;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!finePointer || !wide || reduced) return { tier: "lite", issue: null };

  const gl = webgl2Status();
  return gl === "ok" ? { tier: "full", issue: null } : { tier: "lite", issue: gl };
}

function webgl2Status(): "ok" | "webgl-off" | "software-gpu" {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return "webgl-off";
    // Software renderers cannot hold 60 fps on this scene.
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software/i.test(renderer) ? "software-gpu" : "ok";
  } catch {
    return "webgl-off";
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
