import { FunctionCallingConfigMode, GoogleGenAI, type GenerateContentConfig } from "@google/genai";
import { findSources } from "@/content/chip/sources";
import type { ChapterId } from "@/content/types";
import {
  encodeEvent,
  sameAction,
  toRadioAction,
  type ChatRequest,
  type RadioAction,
  type RadioEvent,
} from "@/features/radio/protocol";
import { clientKey, createLimiter } from "./limiter";
import { MAX_OUTPUT_TOKENS, MODEL_PLANS, REQUEST_DEADLINE_MS } from "./models";
import { buildSystemInstruction } from "./prompt";
import { relay, toContents, type AttemptReport } from "./relay";
import { MAX_BODY_BYTES, parseChatRequest } from "./schema";
import { acknowledge, FUNCTION_DECLARATIONS } from "./tools";

/**
 * Team radio: Chip's answers from Gemini, streamed as NDJSON
 * (see src/features/radio/protocol.ts).
 *
 * Runs on the Node.js runtime, the default. With cacheComponents on, Next.js
 * does not accept a `runtime` export here, so there is none.
 *
 * Message text is never logged. Logs carry the model, the outcome, the HTTP
 * status and the time taken, and only when a model fails.
 */

export const maxDuration = 30;

/**
 * BotID verdicts, off by default. RADIO_BOTID=on in Vercel turns on both the
 * client challenge (compiled in at build time, see next.config.ts) and this
 * check, so set it, redeploy, and ask Chip one question on a preview before
 * relying on it. Without it the per-IP limiter below and Gemini's free-tier
 * quota bound abuse; a drained quota takes the radio offline, the FAQ stays.
 */
const BOTID_ON = process.env.RADIO_BOTID === "on";

/** One action per answer, as the persona asks. */
const MAX_ACTIONS = 1;

/** Per instance; the Vercel WAF rule (20 per minute per IP) covers the fleet. */
const limiter = createLimiter({ limit: 20, windowMs: 60_000 });

const NDJSON_HEADERS: Record<string, string> = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-store, no-transform",
  "X-Accel-Buffering": "no",
};

const EMPTY_LINE = "Nothing usable came back on that one. Try asking another way.";
const BLOCKED_LINE = "I can't answer that one. Ask me about Kushal's work.";

let cachedClient: { key: string; client: GoogleGenAI } | null = null;

function gemini(apiKey: string): GoogleGenAI {
  if (cachedClient?.key !== apiKey) cachedClient = { key: apiKey, client: new GoogleGenAI({ apiKey }) };
  return cachedClient.client;
}

function reply(status: number, event: RadioEvent, headers: Record<string, string> = {}): Response {
  return new Response(encodeEvent(event), { status, headers: { ...NDJSON_HEADERS, ...headers } });
}

/** Browsers send Origin and Sec-Fetch-Site; reject other sites. Scripts without them get the other checks. */
function fromThisSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function actionSource(action: RadioAction): ChapterId {
  switch (action.name) {
    case "flyTo":
      return action.args.chapter;
    case "openProject":
      return action.args.slug;
    case "startHaloScenario":
      return "halo";
    case "openResume":
    case "openContact":
      return "radio";
  }
}

/** Read the body as text, giving up (null) past `max` bytes even without a Content-Length. */
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** Links for the answer: from its own words first, then from the question it answered. */
function sourcesFor(text: string, actions: readonly RadioAction[], body: ChatRequest): ChapterId[] {
  const fromAnswer = findSources(text, actions.map(actionSource));
  if (fromAnswer.length > 0) return fromAnswer;
  return findSources(body.messages.at(-1)?.text ?? "");
}

function logAttempt(report: AttemptReport) {
  if (report.outcome === "ok") return;
  console.info(
    `[radio] ${report.model} ${report.outcome}${report.status ? ` ${report.status}` : ""} after ${report.ms} ms`,
  );
}

export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return reply(403, { type: "error", code: "bad-request" });
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return reply(415, { type: "error", code: "bad-request" });
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return reply(413, { type: "error", code: "bad-request" });
  }

  const gate = limiter.take(clientKey(request.headers));
  if (!gate.ok) {
    return reply(429, { type: "error", code: "rate-limited" }, { "Retry-After": String(gate.retryAfterS) });
  }

  if (BOTID_ON) {
    const { checkBotId } = await import("botid/server");
    const verdict = await checkBotId();
    if (verdict.isBot) return reply(403, { type: "error", code: "radio-offline" });
  }

  const raw = await readCapped(request, MAX_BODY_BYTES);
  if (raw === null) return reply(413, { type: "error", code: "bad-request" });
  const parsed = parseChatRequest(raw);
  if (!parsed.ok) return reply(400, { type: "error", code: "bad-request" });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return reply(503, { type: "error", code: "radio-offline" });

  return new Response(answer(parsed.value, gemini(apiKey), request.signal), { headers: NDJSON_HEADERS });
}

function answer(body: ChatRequest, ai: GoogleGenAI, signal: AbortSignal): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const upstream = new AbortController();
  const stop = () => upstream.abort();
  signal.addEventListener("abort", stop, { once: true });

  const config: GenerateContentConfig = {
    systemInstruction: buildSystemInstruction(body.mode, body.chapter),
    tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
    toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO } },
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    automaticContinuation: false,
    // Keep requests out of the AI Studio request logs.
    store: false,
  };

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: RadioEvent) => controller.enqueue(encoder.encode(encodeEvent(event)));
      let text = "";
      const actions: RadioAction[] = [];

      try {
        const items = relay({
          attempts: MODEL_PLANS[body.mode],
          contents: toContents(body.messages),
          config,
          deadlineMs: REQUEST_DEADLINE_MS,
          signal: upstream.signal,
          stream: (params) => ai.models.generateContentStream(params),
          onAttempt: logAttempt,
        });

        for await (const item of items) {
          if (item.kind === "text") {
            text += item.text;
            send({ type: "text", delta: item.text });
          } else if (item.kind === "call") {
            const action = toRadioAction(item.name, item.args);
            if (action && actions.length < MAX_ACTIONS && !actions.some((a) => sameAction(a, action))) {
              actions.push(action);
              send({ type: "action", ...action });
            }
          } else if (item.kind === "end") {
            if (!text.trim()) {
              text = actions.length ? actions.map(acknowledge).join(" ") : item.reason === "blocked" ? BLOCKED_LINE : EMPTY_LINE;
              send({ type: "text", delta: text });
            }
            send({ type: "sources", items: sourcesFor(text, actions, body) });
            const truncated = item.reason === "truncated" || item.reason === "max-tokens";
            send({ type: "done", model: item.model, ...(truncated ? { truncated: true } : {}) });
          } else {
            send({ type: "error", code: item.code });
          }
        }
      } catch {
        // A bug on this side, not the model's: the browser shows the radio as down.
        if (!signal.aborted) {
          try {
            send({ type: "error", code: "radio-offline" });
          } catch {
            // The stream is already closed.
          }
        }
      } finally {
        signal.removeEventListener("abort", stop);
        try {
          controller.close();
        } catch {
          // Cancelled by the browser.
        }
      }
    },
    cancel() {
      upstream.abort();
    },
  });
}
