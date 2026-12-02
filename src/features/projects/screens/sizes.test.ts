import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SCREEN_SIZE } from "./sizes";

// Read the scene contract as text: importing features/scene would load the R3F canvas.
const ANCHORS = fileURLToPath(new URL("../../scene/anchors.ts", import.meta.url));

describe("garage screen sizes", () => {
  it("match SCREEN_SPECS in the scene contract", () => {
    const source = readFileSync(ANCHORS, "utf8");
    for (const [name, size] of Object.entries(SCREEN_SIZE)) {
      const match = new RegExp(`${name}:\\s*\\{\\s*width:\\s*(\\d+),\\s*height:\\s*(\\d+)\\s*\\}`).exec(source);
      expect(match, `${name} in features/scene/anchors.ts`).not.toBeNull();
      expect({ width: Number(match![1]), height: Number(match![2]) }, name).toEqual(size);
    }
  });
});
