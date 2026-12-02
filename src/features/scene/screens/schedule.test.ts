import { describe, expect, it } from "vitest";
import { CHAPTER_IDS } from "@/content/types";
import { HALO_SCREEN_WAKE, MAX_DOM_SCREENS, MAX_TEXTURE_SCREENS, PRIME_ORDER, domScreens, screenAwake } from "./schedule";

describe("domScreens", () => {
  it("never mounts more than two screens", () => {
    for (const id of CHAPTER_IDS) {
      for (const p of [0, 0.1, 0.5, 0.8, 1]) {
        expect(domScreens("home", id, p).length).toBeLessThanOrEqual(MAX_DOM_SCREENS);
      }
    }
  });

  it("mounts the chapter's own screens in the middle of a chapter", () => {
    expect(domScreens("home", "hero", 0.5)).toEqual(["SCREEN_TIMING"]);
    expect(domScreens("home", "halo", 0.5)).toEqual(["SCREEN_HALO", "SCREEN_LAPTOP"]);
    expect(domScreens("home", "hls-monitor", 0.5)).toEqual(["SCREEN_TV_1", "SCREEN_TV_2"]);
    expect(domScreens("home", "plantasticcare", 0.5)).toEqual([]);
  });

  it("readies the next chapter's main screen near the end", () => {
    expect(domScreens("home", "projects", 0.9)).toEqual(["SCREEN_HALO"]);
    expect(domScreens("home", "scamshield", 0.1)).toEqual(["SCREEN_MESSAGE", "SCREEN_PHONE"]);
    // Chapters without screens of their own (about, experience) mount nothing in their middle.
    expect(domScreens("home", "about", 0.5)).toEqual([]);
  });

  it("follows project pages and stays empty when the scene is off", () => {
    expect(domScreens("project:halo", "boot", 0)).toEqual(["SCREEN_HALO", "SCREEN_LAPTOP"]);
    expect(domScreens("project:g2p", "boot", 0)).toEqual([]);
    expect(domScreens("off", "halo", 0.5)).toEqual([]);
    expect(domScreens("lab", "halo", 0.5)).toEqual([]);
  });
});

describe("domScreens with textured screens", () => {
  it("runs all four TVs of the HLS wall", () => {
    expect(domScreens("home", "hls-monitor", 0.5, MAX_TEXTURE_SCREENS)).toEqual(["SCREEN_TV_1", "SCREEN_TV_2", "SCREEN_TV_3", "SCREEN_TV_4"]);
  });

  it("still adds the neighbour's main screen when there is room", () => {
    expect(domScreens("home", "detectai", 0.9, MAX_TEXTURE_SCREENS)).toEqual(["SCREEN_PHONE", "SCREEN_MESSAGE"]);
  });
});

describe("screenAwake", () => {
  it("keeps the HALO screen idle until the packet gets there", () => {
    expect(screenAwake("SCREEN_HALO", "home", "projects", 0.9)).toBe(false);
    expect(screenAwake("SCREEN_HALO", "home", "halo", 0.5)).toBe(false);
    expect(screenAwake("SCREEN_HALO", "home", "halo", HALO_SCREEN_WAKE - 0.01)).toBe(false);
    expect(screenAwake("SCREEN_HALO", "home", "halo", HALO_SCREEN_WAKE)).toBe(true);
    expect(screenAwake("SCREEN_HALO", "home", "g2p", 0.1)).toBe(true);
  });

  it("shows every other screen, and HALO on its project page", () => {
    expect(screenAwake("SCREEN_LAPTOP", "home", "halo", 0.1)).toBe(true);
    expect(screenAwake("SCREEN_TIMING", "home", "hero", 0.5)).toBe(true);
    expect(screenAwake("SCREEN_HALO", "project:halo", "boot", 0)).toBe(true);
  });
});

describe("PRIME_ORDER", () => {
  it("only lists screens that can be drawn as textures (not the interactive command center)", () => {
    // registry.tsx marks SCREEN_HALO as the one interactive screen.
    expect(PRIME_ORDER).not.toContain("SCREEN_HALO");
    expect(new Set(PRIME_ORDER).size).toBe(PRIME_ORDER.length);
  });
});
