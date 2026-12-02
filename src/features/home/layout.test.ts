import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHAPTER_IDS, PROJECT_SLUGS } from "@/content/types";
import { FULL_SECTION_VH, SCENE_STILLS, TOWER_WIDTH } from "./layout";
import { pinnedRange } from "./rail";

describe("home layout", () => {
  it("has a height rule for every chapter", () => {
    for (const id of CHAPTER_IDS) expect(id in FULL_SECTION_VH, id).toBe(true);
    expect(FULL_SECTION_VH.boot).toBe(0);
  });

  it("pins project overlays long enough for the scene to play the chapter", () => {
    // Project chapters only: the hero and the Projects intro hold a single shot.
    for (const id of CHAPTER_IDS) {
      const vh = FULL_SECTION_VH[id];
      if (!vh || !(PROJECT_SLUGS as readonly string[]).includes(id)) continue;
      const [start, end] = pinnedRange(vh);
      expect(end - start, id).toBeGreaterThan(0.45);
    }
  });

  it("only points at stills that exist", () => {
    for (const [id, src] of Object.entries(SCENE_STILLS)) {
      expect(src, id).toMatch(/^\/images\/scene\/[a-z-]+\.(webp|avif|jpg|png)$/);
      expect(existsSync(join(process.cwd(), "public", src ?? "")), src).toBe(true);
    }
  });

  it("keeps the tower width in rem", () => {
    expect(TOWER_WIDTH).toMatch(/^\d+(\.\d+)?rem$/);
  });
});
