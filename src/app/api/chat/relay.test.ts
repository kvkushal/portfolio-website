import { ApiError } from "@google/genai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelAttempt } from "./models";
import { relay, toContents, type AttemptReport, type RelayItem, type StreamChunk, type StreamFn } from "./relay";

type Behavior =
  | { kind: "fail"; status: number; afterMs: number }
  | { kind: "hang" }
  | { kind: "answer"; firstAfterMs: number; chunks: StreamChunk[]; gapMs?: number; breakAfter?: number };

const text = (t: string, finishReason?: string): StreamChunk => ({
  candidates: [{ content: { parts: [{ text: t }] }, ...(finishReason ? { finishReason } : {}) }],
});

const call = (name: string, args: Record<string, unknown>): StreamChunk => ({
  candidates: [{ content: { parts: [{ functionCall: { name, args } }] } }],
});

function abortError(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(abortError());
    });
  });
}

/** A fake generateContentStream: each model plays its behaviours in call order. */
function scripted(script: Record<string, Behavior[]>) {
  const calls: string[] = [];
  const fn: StreamFn = async ({ model, config }) => {
    calls.push(model);
    const behavior = script[model]?.shift();
    const signal = config.abortSignal;
    if (!behavior) throw new ApiError({ message: "no script", status: 500 });
    if (behavior.kind === "fail") {
      await wait(behavior.afterMs, signal);
      throw new ApiError({ message: "{}", status: behavior.status });
    }
    if (behavior.kind === "hang") {
      await wait(1_000_000, signal);
      throw abortError();
    }
    await wait(behavior.firstAfterMs, signal);
    return (async function* () {
      for (const [i, chunk] of behavior.chunks.entries()) {
        if (i > 0) await wait(behavior.gapMs ?? 10, signal);
        if (behavior.breakAfter !== undefined && i >= behavior.breakAfter) throw new Error("socket hang up");
        yield chunk;
      }
    })();
  };
  return { fn, calls };
}

const A: ModelAttempt = { model: "a", ttftMs: 9_000, hedgeAfterMs: 3_500, config: {} };
const B: ModelAttempt = { model: "b", ttftMs: 15_000, hedgeAfterMs: 4_000, config: {} };
const C: ModelAttempt = { model: "c", ttftMs: 6_000, config: {} };
const PLAN = [A, A, B, C];

async function run(
  script: Record<string, Behavior[]>,
  { attempts = PLAN, deadlineMs = 25_000, abortAt }: { attempts?: ModelAttempt[]; deadlineMs?: number; abortAt?: number } = {},
) {
  const { fn, calls } = scripted(script);
  const reports: AttemptReport[] = [];
  const controller = new AbortController();
  const items: RelayItem[] = [];
  const done = (async () => {
    for await (const item of relay({
      attempts,
      contents: [],
      config: {},
      deadlineMs,
      signal: controller.signal,
      stream: fn,
      onAttempt: (r) => reports.push(r),
    })) {
      items.push(item);
    }
  })();
  if (abortAt !== undefined) setTimeout(() => controller.abort(), abortAt);
  await vi.advanceTimersByTimeAsync(deadlineMs + 5_000);
  await done;
  return { items, calls, reports };
}

const textOf = (items: RelayItem[]) =>
  items.flatMap((i) => (i.kind === "text" ? [i.text] : [])).join("");
const last = (items: RelayItem[]) => items.at(-1);

describe("relay", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("streams the first model's answer", async () => {
    const { items, calls } = await run({ a: [{ kind: "answer", firstAfterMs: 1_200, chunks: [text("369.7 "), text("ms.", "STOP")] }] });
    expect(textOf(items)).toBe("369.7 ms.");
    expect(last(items)).toEqual({ kind: "end", model: "a", reason: "stop" });
    expect(calls).toEqual(["a"]);
  });

  it("asks again after a fast 503", async () => {
    const { items, calls, reports } = await run({
      a: [
        { kind: "fail", status: 503, afterMs: 600 },
        { kind: "answer", firstAfterMs: 1_000, chunks: [text("ok", "STOP")] },
      ],
    });
    expect(textOf(items)).toBe("ok");
    expect(calls).toEqual(["a", "a"]);
    expect(reports[0]).toMatchObject({ model: "a", outcome: "error", status: 503 });
  });

  it("hedges a slow attempt and keeps whichever answers first", async () => {
    const { items, calls, reports } = await run({
      a: [{ kind: "hang" }, { kind: "answer", firstAfterMs: 1_000, chunks: [text("from the hedge", "STOP")] }],
    });
    expect(textOf(items)).toBe("from the hedge");
    expect(calls).toEqual(["a", "a"]);
    expect(reports.map((r) => r.outcome)).toEqual(["cancelled", "ok"]);
  });

  it("keeps the slow attempt when it beats its hedge", async () => {
    const { items, reports } = await run({
      a: [
        { kind: "answer", firstAfterMs: 4_000, chunks: [text("first", "STOP")] },
        { kind: "answer", firstAfterMs: 5_000, chunks: [text("second", "STOP")] },
      ],
    });
    expect(textOf(items)).toBe("first");
    expect(reports.map((r) => r.outcome)).toEqual(["cancelled", "ok"]);
  });

  it("falls through the chain and reports rate limiting when every model says 429", async () => {
    const { items, calls } = await run({
      a: [
        { kind: "fail", status: 429, afterMs: 200 },
        { kind: "fail", status: 429, afterMs: 200 },
      ],
      b: [{ kind: "fail", status: 429, afterMs: 200 }],
      c: [{ kind: "fail", status: 429, afterMs: 200 }],
    });
    expect(calls).toEqual(["a", "a", "b", "c"]);
    expect(items).toEqual([{ kind: "fail", code: "rate-limited" }]);
  });

  it("reports the radio offline when failures are mixed", async () => {
    const { items } = await run({
      a: [
        { kind: "fail", status: 503, afterMs: 200 },
        { kind: "fail", status: 429, afterMs: 200 },
      ],
      b: [{ kind: "fail", status: 500, afterMs: 200 }],
      c: [{ kind: "fail", status: 404, afterMs: 200 }],
    });
    expect(items).toEqual([{ kind: "fail", code: "radio-offline" }]);
  });

  it("stops at once on a bad key", async () => {
    const { items, calls } = await run({ a: [{ kind: "fail", status: 403, afterMs: 200 }] });
    expect(calls).toEqual(["a"]);
    expect(items).toEqual([{ kind: "fail", code: "radio-offline" }]);
  });

  it("ends as truncated when the stream breaks after text went out", async () => {
    const { items, calls } = await run({
      a: [{ kind: "answer", firstAfterMs: 500, chunks: [text("Half an "), text("answer")], breakAfter: 1 }],
    });
    expect(textOf(items)).toBe("Half an ");
    expect(last(items)).toEqual({ kind: "end", model: "a", reason: "truncated" });
    expect(calls).toEqual(["a"]);
  });

  it("marks answers cut by the token cap", async () => {
    const { items } = await run({ a: [{ kind: "answer", firstAfterMs: 500, chunks: [text("long", "MAX_TOKENS")] }] });
    expect(last(items)).toEqual({ kind: "end", model: "a", reason: "max-tokens" });
  });

  it("passes function calls through and skips thought parts", async () => {
    const { items } = await run({
      a: [
        {
          kind: "answer",
          firstAfterMs: 500,
          chunks: [
            { candidates: [{ content: { parts: [{ text: "thinking", thought: true }] } }] },
            call("startHaloScenario", { scenario: "fall" }),
            text("", "STOP"),
          ],
        },
      ],
    });
    expect(items).toEqual([
      { kind: "call", name: "startHaloScenario", args: { scenario: "fall" } },
      { kind: "end", model: "a", reason: "stop" },
    ]);
  });

  it("returns blocked when the model refuses with no text", async () => {
    const { items } = await run({ a: [{ kind: "answer", firstAfterMs: 500, chunks: [text("", "SAFETY")] }] });
    expect(items).toEqual([{ kind: "end", model: "a", reason: "blocked" }]);
  });

  it("tries the next model after an empty answer", async () => {
    const { items, calls } = await run({
      a: [
        { kind: "answer", firstAfterMs: 500, chunks: [text("", "MALFORMED_FUNCTION_CALL")] },
        { kind: "answer", firstAfterMs: 500, chunks: [text("fixed", "STOP")] },
      ],
    });
    expect(calls).toEqual(["a", "a"]);
    expect(textOf(items)).toBe("fixed");
  });

  it("gives up at the deadline and aborts everything", async () => {
    const { items, calls } = await run(
      { a: [{ kind: "hang" }, { kind: "hang" }], b: [{ kind: "hang" }], c: [{ kind: "hang" }] },
      { deadlineMs: 12_000 },
    );
    expect(items).toEqual([{ kind: "fail", code: "radio-offline" }]);
    expect(calls.length).toBeGreaterThanOrEqual(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("goes quiet when the browser disconnects", async () => {
    const { items } = await run({ a: [{ kind: "hang" }, { kind: "hang" }] }, { abortAt: 2_000 });
    expect(items).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("toContents", () => {
  it("maps turns and merges consecutive ones from the same side", () => {
    expect(
      toContents([
        { role: "user", text: "a" },
        { role: "user", text: "b" },
        { role: "model", text: "c" },
        { role: "user", text: "d" },
      ]),
    ).toEqual([
      { role: "user", parts: [{ text: "a" }, { text: "b" }] },
      { role: "model", parts: [{ text: "c" }] },
      { role: "user", parts: [{ text: "d" }] },
    ]);
  });
});
