import { CHAPTER_IDS, PROJECT_SLUGS, type ChapterId, type ProjectSlug } from "@/content/types";
import type { HaloScenario, PageAction } from "@/lib/actions";

/**
 * Wire protocol between the radio panel and /api/chat. Shared by the client
 * and the route, so it stays free of zod, React and anything browser-only.
 *
 * Responses are NDJSON: one JSON event per line.
 *   {"type":"text","delta":"..."}
 *   {"type":"action","name":"flyTo","args":{"chapter":"halo"}}
 *   {"type":"sources","items":["halo"]}
 *   {"type":"done","model":"gemini-3.5-flash-lite"}
 *   {"type":"error","code":"radio-offline"}
 */

export const MAX_TURNS = 12;
export const MAX_MESSAGE_CHARS = 600;

export const RADIO_MODES = ["recruiter", "engineer"] as const;
export type RadioMode = (typeof RADIO_MODES)[number];

export const WIRE_ROLES = ["user", "model"] as const;
export type WireRole = (typeof WIRE_ROLES)[number];

export interface WireMessage {
  role: WireRole;
  text: string;
}

export interface ChatRequest {
  messages: WireMessage[];
  mode: RadioMode;
  chapter: ChapterId;
}

export const RADIO_ERROR_CODES = ["radio-offline", "rate-limited", "bad-request"] as const;
export type RadioErrorCode = (typeof RADIO_ERROR_CODES)[number];

/**
 * HALO scenarios the radio may start. Kept here (not imported from
 * @/lib/actions, which is a client module) and checked against its type.
 */
export const RADIO_SCENARIOS = ["fall", "co-leak", "heat-stress", "link-loss", "arm-dropout", "calm"] as const satisfies readonly HaloScenario[];
type AssertNever<T extends never> = T;
/** Fails to compile if @/lib/actions gains a scenario this list does not have. */
export type RadioScenarioCheck = AssertNever<Exclude<HaloScenario, (typeof RADIO_SCENARIOS)[number]>>;

/** Chapters the camera can fly to. "boot" is the intro, not a destination. */
export const FLY_CHAPTERS = CHAPTER_IDS.filter((id) => id !== "boot") as Exclude<ChapterId, "boot">[];

export type RadioAction =
  | { name: "flyTo"; args: { chapter: Exclude<ChapterId, "boot"> } }
  | { name: "openProject"; args: { slug: ProjectSlug } }
  | { name: "startHaloScenario"; args: { scenario: HaloScenario } }
  | { name: "openResume"; args: Record<string, never> }
  | { name: "openContact"; args: Record<string, never> };

export type RadioActionName = RadioAction["name"];

export type RadioEvent =
  | { type: "text"; delta: string }
  | ({ type: "action" } & RadioAction)
  | { type: "sources"; items: ChapterId[] }
  | { type: "done"; model: string; truncated?: boolean }
  | { type: "error"; code: RadioErrorCode };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const includes = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

/**
 * Validate a page action from an untrusted source (a model function call or a
 * stream event). Returns null for unknown names or bad arguments.
 */
export function toRadioAction(name: unknown, args: unknown): RadioAction | null {
  const a = isRecord(args) ? args : {};
  switch (name) {
    case "flyTo":
      return includes(FLY_CHAPTERS, a.chapter) ? { name, args: { chapter: a.chapter } } : null;
    case "openProject":
      return includes(PROJECT_SLUGS, a.slug) ? { name, args: { slug: a.slug } } : null;
    case "startHaloScenario":
      return includes(RADIO_SCENARIOS, a.scenario) ? { name, args: { scenario: a.scenario } } : null;
    case "openResume":
    case "openContact":
      return { name, args: {} };
    default:
      return null;
  }
}

/** The page action a radio action dispatches through @/lib/actions. */
export function toPageAction(action: RadioAction): PageAction {
  switch (action.name) {
    case "flyTo":
      return { type: "flyTo", chapter: action.args.chapter };
    case "openProject":
      return { type: "openProject", slug: action.args.slug };
    case "startHaloScenario":
      return { type: "startHaloScenario", scenario: action.args.scenario };
    case "openResume":
      return { type: "openResume" };
    case "openContact":
      return { type: "openContact" };
  }
}

export function sameAction(a: RadioAction, b: RadioAction): boolean {
  return a.name === b.name && JSON.stringify(a.args) === JSON.stringify(b.args);
}

/** One NDJSON line. */
export function encodeEvent(event: RadioEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/** Validate one decoded line. Unknown or malformed events return null. */
export function parseRadioEvent(value: unknown): RadioEvent | null {
  if (!isRecord(value)) return null;
  switch (value.type) {
    case "text":
      return typeof value.delta === "string" ? { type: "text", delta: value.delta } : null;
    case "action": {
      const action = toRadioAction(value.name, value.args);
      return action ? { type: "action", ...action } : null;
    }
    case "sources":
      return Array.isArray(value.items)
        ? { type: "sources", items: value.items.filter((id): id is ChapterId => includes(CHAPTER_IDS, id)) }
        : null;
    case "done":
      return typeof value.model === "string"
        ? { type: "done", model: value.model, ...(value.truncated === true ? { truncated: true } : {}) }
        : null;
    case "error":
      return includes(RADIO_ERROR_CODES, value.code) ? { type: "error", code: value.code } : null;
    default:
      return null;
  }
}

/**
 * Splits a byte stream into NDJSON events. Feed it decoded text in any chunk
 * sizes; it keeps the partial last line until the next push or flush.
 */
export class NdjsonDecoder {
  private buffer = "";

  push(chunk: string): RadioEvent[] {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    return lines.flatMap(parseLine);
  }

  flush(): RadioEvent[] {
    const rest = this.buffer;
    this.buffer = "";
    return parseLine(rest);
  }
}

function parseLine(line: string): RadioEvent[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  try {
    const event = parseRadioEvent(JSON.parse(trimmed));
    return event ? [event] : [];
  } catch {
    return [];
  }
}
