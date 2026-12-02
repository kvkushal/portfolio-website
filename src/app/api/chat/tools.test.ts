import { describe, expect, it } from "vitest";
import { PROJECT_SLUGS } from "@/content/types";
import { FLY_CHAPTERS, RADIO_SCENARIOS, toRadioAction, type RadioAction } from "@/features/radio/protocol";
import { acknowledge, FUNCTION_DECLARATIONS } from "./tools";

type Schema = { properties?: Record<string, { enum?: string[] }> };
const enumOf = (name: string, prop: string) =>
  (FUNCTION_DECLARATIONS.find((d) => d.name === name)?.parametersJsonSchema as Schema | undefined)?.properties?.[prop]
    ?.enum;

describe("FUNCTION_DECLARATIONS", () => {
  it("declares the five page actions", () => {
    expect(FUNCTION_DECLARATIONS.map((d) => d.name)).toEqual([
      "flyTo",
      "openProject",
      "startHaloScenario",
      "openResume",
      "openContact",
    ]);
  });

  it("offers exactly the values the validator accepts", () => {
    expect(enumOf("flyTo", "chapter")).toEqual([...FLY_CHAPTERS]);
    expect(enumOf("openProject", "slug")).toEqual([...PROJECT_SLUGS]);
    expect(enumOf("startHaloScenario", "scenario")).toEqual([...RADIO_SCENARIOS]);
    for (const chapter of FLY_CHAPTERS) expect(toRadioAction("flyTo", { chapter })).not.toBeNull();
  });
});

describe("acknowledge", () => {
  it.each<[RadioAction, string]>([
    [{ name: "flyTo", args: { chapter: "halo" } }, "Taking you to P1 HALO."],
    [{ name: "flyTo", args: { chapter: "experience" } }, "Taking you to the Experience section."],
    [{ name: "flyTo", args: { chapter: "radio" } }, "Taking you to the contact section."],
    [{ name: "openProject", args: { slug: "g2p" } }, "Opening the Multilingual G2P write-up."],
    [
      { name: "startHaloScenario", args: { scenario: "co-leak" } },
      "Running the CO leak scenario on the HALO command center. It's simulated data.",
    ],
    [{ name: "openResume", args: {} }, "Opening the resume in a new tab."],
  ])("says what it did", (action, line) => {
    expect(acknowledge(action)).toBe(line);
  });
});
