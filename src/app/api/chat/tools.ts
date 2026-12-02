import type { FunctionDeclaration } from "@google/genai";
import { chapterById } from "@/content/chapters";
import { profile } from "@/content/profile";
import { projectBySlug } from "@/content/projects";
import { PROJECT_SLUGS, type ChapterId } from "@/content/types";
import { FLY_CHAPTERS, RADIO_SCENARIOS, type RadioAction } from "@/features/radio/protocol";

/**
 * Page actions Chip can take, declared for Gemini function calling. The route
 * validates every call with toRadioAction() before it reaches the browser.
 */
export const FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "flyTo",
    description:
      "Scroll the home page and move the camera to one chapter. Call it when the visitor asks to go to, see or be shown a section.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        chapter: {
          type: "string",
          enum: [...FLY_CHAPTERS],
          description: "Chapter id, as listed under 'This site' in the knowledge.",
        },
      },
      required: ["chapter"],
    },
  },
  {
    name: "openProject",
    description:
      "Open the full write-up page of one project. Call it when the visitor asks for the project page, the details or the write-up.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        slug: { type: "string", enum: [...PROJECT_SLUGS], description: "Project id." },
      },
      required: ["slug"],
    },
  },
  {
    name: "startHaloScenario",
    description:
      "Replay a scenario on the simulated HALO command center and move the page to it. Call it when the visitor asks to see HALO handle a fall, a CO leak, heat stress, a lost link, the arm strap dropping out or a calm shift.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        scenario: { type: "string", enum: [...RADIO_SCENARIOS], description: "Scenario id." },
      },
      required: ["scenario"],
    },
  },
  {
    name: "openResume",
    description: "Open Kushal's resume (PDF) in a new tab. Call it when the visitor asks for the resume or CV.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "openContact",
    description: "Move the page to the contact section. Call it when the visitor wants to get in touch with Kushal.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
];

const SCENARIO_NAMES: Record<(typeof RADIO_SCENARIOS)[number], string> = {
  fall: "fall",
  "co-leak": "CO leak",
  "heat-stress": "heat stress",
  "link-loss": "link loss",
  "arm-dropout": "arm strap dropout",
  calm: "calm shift",
};

function chapterName(chapter: Exclude<ChapterId, "boot">): string {
  const c = chapterById[chapter];
  if (c.p) return `P${c.p} ${c.label}`;
  if (chapter === "hero") return "the top of the page";
  if (chapter === "radio") return "the contact section";
  return `the ${c.label} section`;
}

/**
 * A one-line reply for when the model called an action but wrote no text,
 * which small models often do.
 */
export function acknowledge(action: RadioAction): string {
  switch (action.name) {
    case "flyTo":
      return `Taking you to ${chapterName(action.args.chapter)}.`;
    case "openProject":
      return `Opening the ${projectBySlug[action.args.slug].title} write-up.`;
    case "startHaloScenario":
      return `Running the ${SCENARIO_NAMES[action.args.scenario]} scenario on the HALO command center. It's simulated data.`;
    case "openResume":
      return "Opening the resume in a new tab.";
    case "openContact":
      return `Taking you to the contact section. Email is ${profile.email}.`;
  }
}
