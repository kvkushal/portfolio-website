import { ApiError, type Content, type GenerateContentConfig } from "@google/genai";
import type { WireMessage } from "@/features/radio/protocol";
import type { ModelAttempt } from "./models";

/**
 * Runs one answer through the model chain.
 *
 * Every attempt gets its own AbortController and a time-to-first-token cap.
 * A fast failure (429, 5xx, 404, a dropped connection) starts the next attempt
 * at once. A slow attempt is hedged: after `hedgeAfterMs` with no first token,
 * the next attempt starts alongside it, and whichever produces text or a
 * function call first wins while the other is aborted. At most two attempts
 * run at a time. Once text has gone out to the browser there is no second
 * try: a failure then ends the answer as truncated.
 *
 * The Gemini call is injected, so unit tests drive this with scripted streams.
 */

/** The parts of a streamed GenerateContentResponse this code reads. */
export interface StreamChunk {
  candidates?: {
    content?: {
      parts?: {
        text?: string;
        thought?: boolean;
        functionCall?: { name?: string; args?: Record<string, unknown> };
      }[];
    };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
}

export type StreamFn = (params: {
  model: string;
  contents: Content[];
  config: GenerateContentConfig;
}) => Promise<AsyncIterable<StreamChunk>>;

export type EndReason = "stop" | "max-tokens" | "blocked" | "truncated";

export type RelayItem =
  | { kind: "text"; text: string }
  | { kind: "call"; name: string; args: Record<string, unknown> }
  | { kind: "end"; model: string; reason: EndReason }
  | { kind: "fail"; code: "radio-offline" | "rate-limited" };

export interface AttemptReport {
  model: string;
  outcome: "ok" | "timeout" | "error" | "empty" | "cancelled";
  /** HTTP status for API errors. */
  status?: number;
  ms: number;
}

export interface RelayOptions {
  attempts: readonly ModelAttempt[];
  contents: Content[];
  /** Shared config (system instruction, tools, output cap). Per-model config is merged on top. */
  config: GenerateContentConfig;
  /** Total budget for the whole answer, in ms. */
  deadlineMs: number;
  /** Fires when the browser goes away. */
  signal: AbortSignal;
  stream: StreamFn;
  now?: () => number;
  onAttempt?: (report: AttemptReport) => void;
}

/** Below this much time left, starting another attempt is pointless. */
const MIN_ATTEMPT_MS = 1_500;
/** Pause before asking the same model again after it said it was busy. */
const SAME_MODEL_BACKOFF_MS = 300;
const MAX_IN_FLIGHT = 2;

/** Bad key or no access: no other model will do better. */
const FATAL_STATUSES = new Set([401, 403]);

const BLOCKED_FINISH = new Set([
  "SAFETY",
  "RECITATION",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "LANGUAGE",
]);

type Item = Extract<RelayItem, { kind: "text" | "call" }>;

type FirstOutcome =
  | { kind: "first"; items: Item[]; iterator: AsyncIterator<StreamChunk>; finish?: string }
  | { kind: "blocked" }
  | { kind: "empty" }
  | { kind: "fail"; status?: number; timedOut: boolean };

interface Lane {
  attempt: ModelAttempt;
  controller: AbortController;
  launchedAt: number;
  hedgeTimer?: ReturnType<typeof setTimeout>;
  /** Its hedge time passed with no first token, so a partner attempt should be running. */
  hedged: boolean;
  settled: boolean;
}

type Signal =
  | { type: "outcome"; lane: Lane; outcome: FirstOutcome }
  | { type: "hedge"; lane: Lane }
  | { type: "deadline" }
  | { type: "abort" };

/** A tiny async queue: timers and attempts post signals, the relay awaits them in order. */
class Mailbox<T> {
  private items: T[] = [];
  private waiters: ((value: T) => void)[] = [];

  post(value: T) {
    const waiter = this.waiters.shift();
    if (waiter) waiter(value);
    else this.items.push(value);
  }

  next(): Promise<T> {
    const queued = this.items.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

function readChunk(chunk: StreamChunk): { items: Item[]; finish?: string; blocked: boolean } {
  const candidate = chunk.candidates?.[0];
  const items: Item[] = [];
  for (const part of candidate?.content?.parts ?? []) {
    if (part.thought) continue;
    if (part.functionCall?.name) {
      items.push({ kind: "call", name: part.functionCall.name, args: part.functionCall.args ?? {} });
    } else if (part.text) {
      items.push({ kind: "text", text: part.text });
    }
  }
  return { items, finish: candidate?.finishReason, blocked: Boolean(chunk.promptFeedback?.blockReason) };
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

export async function* relay(options: RelayOptions): AsyncGenerator<RelayItem> {
  const { contents, config, deadlineMs, signal, stream, onAttempt } = options;
  const now = options.now ?? (() => Date.now());
  const startedAt = now();
  const queue = [...options.attempts];
  const lanes = new Set<Lane>();
  const box = new Mailbox<Signal>();
  const failures: number[] = [];
  let lastModel: string | null = null;

  const left = () => deadlineMs - (now() - startedAt);

  /** Runs one attempt until its first text or function call, or until it fails. */
  const untilFirst = async (lane: Lane, backoff: number): Promise<FirstOutcome> => {
    const { attempt, controller } = lane;
    let timedOut = false;
    const cap = setTimeout(
      () => {
        timedOut = true;
        controller.abort();
      },
      Math.min(backoff + attempt.ttftMs, Math.max(0, left())),
    );
    try {
      if (backoff > 0) await sleep(backoff, controller.signal);
      const chunks = await stream({
        model: attempt.model,
        contents,
        config: { ...config, ...attempt.config, abortSignal: controller.signal },
      });
      const iterator = chunks[Symbol.asyncIterator]();
      let finish: string | undefined;
      let blocked = false;
      for (;;) {
        const step = await iterator.next();
        if (step.done) break;
        const read = readChunk(step.value);
        finish = read.finish ?? finish;
        blocked ||= read.blocked;
        if (read.items.length > 0) return { kind: "first", items: read.items, iterator, finish };
      }
      return blocked || (finish !== undefined && BLOCKED_FINISH.has(finish)) ? { kind: "blocked" } : { kind: "empty" };
    } catch (error) {
      return { kind: "fail", timedOut, ...(!timedOut && error instanceof ApiError ? { status: error.status } : {}) };
    } finally {
      clearTimeout(cap);
    }
  };

  /** Starts the next queued attempt, unless the queue is empty or time is nearly up. */
  const launch = (): boolean => {
    if (left() < MIN_ATTEMPT_MS) return false;
    const attempt = queue.shift();
    if (!attempt) return false;
    const backoff = attempt.model === lastModel ? SAME_MODEL_BACKOFF_MS : 0;
    lastModel = attempt.model;
    const lane: Lane = { attempt, controller: new AbortController(), launchedAt: now(), hedged: false, settled: false };
    lanes.add(lane);
    if (attempt.hedgeAfterMs !== undefined) {
      lane.hedgeTimer = setTimeout(() => box.post({ type: "hedge", lane }), backoff + attempt.hedgeAfterMs);
    }
    void untilFirst(lane, backoff).then((outcome) => box.post({ type: "outcome", lane, outcome }));
    return true;
  };

  const retire = (lane: Lane, report?: Omit<AttemptReport, "model" | "ms">) => {
    lane.settled = true;
    clearTimeout(lane.hedgeTimer);
    lane.controller.abort();
    lanes.delete(lane);
    if (report) onAttempt?.({ model: lane.attempt.model, ms: now() - lane.launchedAt, ...report });
  };

  const onClientAbort = () => box.post({ type: "abort" });
  signal.addEventListener("abort", onClientAbort, { once: true });
  const deadline = setTimeout(() => box.post({ type: "deadline" }), deadlineMs);

  let winner: { lane: Lane; items: Item[]; iterator: AsyncIterator<StreamChunk>; finish?: string } | null = null;

  try {
    if (signal.aborted) return;

    while (!winner) {
      if (lanes.size === 0 && !launch()) break;
      const event = await box.next();

      if (event.type === "abort") return;
      if (event.type === "deadline") break;

      if (event.type === "hedge") {
        if (event.lane.settled) continue;
        event.lane.hedged = true;
        if (lanes.size < MAX_IN_FLIGHT) launch();
        continue;
      }

      const { lane, outcome } = event;
      if (lane.settled) continue; // Aborted after another attempt won.

      if (outcome.kind === "first") {
        winner = { lane, items: outcome.items, iterator: outcome.iterator, finish: outcome.finish };
        clearTimeout(lane.hedgeTimer);
        for (const other of [...lanes]) if (other !== lane) retire(other, { outcome: "cancelled" });
        break;
      }
      if (outcome.kind === "blocked") {
        for (const other of [...lanes]) if (other !== lane) retire(other, { outcome: "cancelled" });
        retire(lane, { outcome: "ok" });
        yield { kind: "end", model: lane.attempt.model, reason: "blocked" };
        return;
      }
      if (outcome.kind === "empty") {
        retire(lane, { outcome: "empty" });
        failures.push(0);
        if ([...lanes].some((other) => other.hedged)) launch();
        continue;
      }
      retire(lane, {
        outcome: outcome.timedOut ? "timeout" : "error",
        ...(outcome.status !== undefined ? { status: outcome.status } : {}),
      });
      if (outcome.status !== undefined && FATAL_STATUSES.has(outcome.status)) {
        yield { kind: "fail", code: "radio-offline" };
        return;
      }
      failures.push(outcome.status ?? 0);
      // The partner of a slow attempt failed: start the next one beside it.
      if ([...lanes].some((other) => other.hedged)) launch();
    }

    if (!winner) {
      if (signal.aborted) return;
      const allRateLimited = failures.length > 0 && failures.every((status) => status === 429);
      yield { kind: "fail", code: allRateLimited ? "rate-limited" : "radio-offline" };
      return;
    }

    // Stream the winner to the end, inside what is left of the deadline.
    const { lane } = winner;
    let finish = winner.finish;
    let cut = false;
    const stop = setTimeout(
      () => {
        cut = true;
        lane.controller.abort();
      },
      Math.max(0, left()),
    );
    try {
      yield* winner.items;
      for (;;) {
        const step = await winner.iterator.next();
        if (step.done) break;
        const read = readChunk(step.value);
        finish = read.finish ?? finish;
        yield* read.items;
      }
    } catch {
      if (signal.aborted) return;
      cut = true;
    } finally {
      clearTimeout(stop);
    }
    retire(lane, { outcome: cut ? "timeout" : "ok" });
    yield {
      kind: "end",
      model: lane.attempt.model,
      reason: cut ? "truncated" : finish === "MAX_TOKENS" ? "max-tokens" : "stop",
    };
  } finally {
    // Also runs when the caller stops reading early.
    clearTimeout(deadline);
    signal.removeEventListener("abort", onClientAbort);
    for (const lane of [...lanes]) retire(lane);
  }
}

/** Turns into Gemini contents. Consecutive turns from one side are merged. */
export function toContents(messages: readonly WireMessage[]): Content[] {
  const contents: Content[] = [];
  for (const message of messages) {
    const last = contents.at(-1);
    if (last?.role === message.role && last.parts) last.parts.push({ text: message.text });
    else contents.push({ role: message.role, parts: [{ text: message.text }] });
  }
  return contents;
}
