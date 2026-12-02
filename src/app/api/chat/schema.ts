import { z } from "zod";
import { CHAPTER_IDS } from "@/content/types";
import { MAX_MESSAGE_CHARS, MAX_TURNS, RADIO_MODES, WIRE_ROLES, type ChatRequest } from "@/features/radio/protocol";

/** Largest request body accepted, in bytes. 12 turns of 600 Devanagari characters fit with room to spare. */
export const MAX_BODY_BYTES = 32_000;

const message = z.strictObject({
  role: z.enum(WIRE_ROLES),
  text: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
});

export const chatRequestSchema = z
  .strictObject({
    messages: z.array(message).min(1).max(MAX_TURNS),
    mode: z.enum(RADIO_MODES),
    chapter: z.enum(CHAPTER_IDS),
  })
  .refine((body) => body.messages[0]?.role === "user", { message: "the first turn must be the visitor's" })
  .refine((body) => body.messages.at(-1)?.role === "user", { message: "the last turn must be the visitor's" });

export type ParsedChatRequest = z.infer<typeof chatRequestSchema>;

/** Compile-time check that the schema and the shared wire type agree. */
export const toChatRequest = (body: ParsedChatRequest): ChatRequest => body;

export type ParseResult = { ok: true; value: ChatRequest } | { ok: false };

/** Parse a raw request body. Never throws and never echoes the input back. */
export function parseChatRequest(raw: string): ParseResult {
  if (raw.length === 0 || new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return { ok: false };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  const result = chatRequestSchema.safeParse(json);
  return result.success ? { ok: true, value: toChatRequest(result.data) } : { ok: false };
}
