"use client";

import { NdjsonDecoder, type ChatRequest, type RadioErrorCode, type RadioEvent } from "./protocol";

/** Sends one question and yields the answer's events. Swappable for previews and tests. */
export type Transport = (request: ChatRequest, signal: AbortSignal) => AsyncIterable<RadioEvent>;

/**
 * Settle when `signal` aborts even if the promise does not. BotID wraps fetch
 * and only passes the signal on after its challenge, so a stalled challenge
 * would otherwise keep the radio busy past Stop and past the timeout.
 */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function codeForStatus(status: number): RadioErrorCode {
  if (status === 429) return "rate-limited";
  if (status === 400 || status === 413 || status === 415) return "bad-request";
  return "radio-offline";
}

/**
 * POST /api/chat and read the NDJSON stream. Network failures and non-NDJSON
 * replies (a WAF block page, a proxy error) become error events, so the panel
 * has one path for every failure. When `signal` aborts it stops quietly.
 */
export async function* fetchTransport(request: ChatRequest, signal: AbortSignal): AsyncGenerator<RadioEvent> {
  let response: Response;
  try {
    response = await untilAborted(
      fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
        cache: "no-store",
        signal,
      }),
      signal,
    );
  } catch {
    if (!signal.aborted) yield { type: "error", code: "radio-offline" };
    return;
  }

  const ndjson = response.headers.get("content-type")?.includes("application/x-ndjson") ?? false;
  if (!response.body || !ndjson) {
    if (!signal.aborted) yield { type: "error", code: codeForStatus(response.status) };
    return;
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const decoder = new NdjsonDecoder();
  let ended = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const event of decoder.push(value)) {
        if (event.type === "done" || event.type === "error") ended = true;
        yield event;
      }
    }
    for (const event of decoder.flush()) {
      if (event.type === "done" || event.type === "error") ended = true;
      yield event;
    }
  } catch {
    // Connection dropped mid-answer; handled below unless we were cancelled.
  } finally {
    reader.cancel().catch(() => {});
  }
  if (!ended && !signal.aborted) {
    yield { type: "error", code: response.ok ? "radio-offline" : codeForStatus(response.status) };
  }
}
