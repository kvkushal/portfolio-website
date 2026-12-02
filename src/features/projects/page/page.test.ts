import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { projects } from "@/content/projects";
import { formatBytes, formatDuration, VIDEO_FILES } from "./media";
import { splitLead } from "./text";

const PUBLIC_DIR = fileURLToPath(new URL("../../../../public", import.meta.url));

describe("demo video sizes", () => {
  it("has a measured file for every project video", () => {
    for (const project of projects) {
      if (project.video) expect(VIDEO_FILES[project.slug], project.slug).toBeDefined();
    }
  });

  it("matches each poster's aspect ratio, so the player box does not shift", async () => {
    for (const project of projects) {
      const file = VIDEO_FILES[project.slug];
      if (!project.video?.poster || !file) continue;
      const meta = await sharp(path.join(PUBLIC_DIR, project.video.poster)).metadata();
      const posterRatio = (meta.width ?? 0) / (meta.height ?? 1);
      expect(Math.abs(posterRatio - file.width / file.height), project.slug).toBeLessThan(0.005);
    }
  });

  it("formats duration and size", () => {
    expect(formatDuration(103.8)).toBe("1:44");
    expect(formatDuration(59.6)).toBe("1:00");
    expect(formatBytes(8_149_760)).toBe("8.1 MB");
    expect(formatBytes(97_471_495)).toBe("97 MB");
  });
});

describe("splitLead", () => {
  it("takes the first sentence as the lead", () => {
    expect(splitLead("Two nodes instead of one. The optical sensor needs contact.")).toEqual({
      lead: "Two nodes instead of one.",
      rest: "The optical sensor needs contact.",
    });
  });

  it("does not split on decimals", () => {
    const { lead } = splitLead("Phoneme error rate went from 0.03% to 0.08% in exchange for 18 fewer classes.");
    expect(lead).toBe("Phoneme error rate went from 0.03% to 0.08% in exchange for 18 fewer classes.");
  });

  it("gives every decision a non-empty lead", () => {
    for (const project of projects) {
      for (const decision of project.decisions) {
        const { lead, rest } = splitLead(decision);
        expect(lead.length, decision).toBeGreaterThan(5);
        expect(`${lead}${rest ? ` ${rest}` : ""}`).toBe(decision);
      }
    }
  });
});
