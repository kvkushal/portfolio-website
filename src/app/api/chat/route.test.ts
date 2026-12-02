import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NdjsonDecoder, type RadioEvent } from "@/features/radio/protocol";

vi.mock("server-only", () => ({}));

type Chunk = { candidates: { content: { parts: Record<string, unknown>[] }; finishReason?: string }[] };
const script: { chunks: Chunk[]; calls: { model: string; config: Record<string, unknown> }[] } = { chunks: [], calls: [] };

vi.mock("@google/genai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@google/genai")>();
  class FakeGenAI {
    models = {
      generateContentStream: async (params: { model: string; config: Record<string, unknown> }) => {
        script.calls.push({ model: params.model, config: params.config });
        const chunks = script.chunks;
        return (async function* () {
          yield* chunks;
        })();
      },
    };
  }
  return { ...actual, GoogleGenAI: FakeGenAI };
});

const { POST } = await import("./route");

let ip = 0;
function request(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("http://127.0.0.1:3000/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": `198.51.100.${++ip}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const valid = { messages: [{ role: "user", text: "How long is a HALO packet on air?" }], mode: "recruiter", chapter: "halo" };

async function events(response: Response): Promise<RadioEvent[]> {
  const decoder = new NdjsonDecoder();
  const text = await response.text();
  return [...decoder.push(text), ...decoder.flush()];
}

const text = (t: string, finishReason?: string): Chunk => ({
  candidates: [{ content: { parts: [{ text: t }] }, ...(finishReason ? { finishReason } : {}) }],
});

describe("POST /api/chat", () => {
  beforeEach(() => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    script.chunks = [];
    script.calls = [];
  });
  afterEach(() => vi.unstubAllEnvs());

  it("streams text, sources and done as NDJSON", async () => {
    script.chunks = [text("369.7 ms. The 62-byte "), text("LoRa packet.", "STOP")];
    const response = await POST(request(valid));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await events(response)).toEqual([
      { type: "text", delta: "369.7 ms. The 62-byte " },
      { type: "text", delta: "LoRa packet." },
      { type: "sources", items: ["halo"] },
      { type: "done", model: "gemini-3.5-flash-lite" },
    ]);
    const config = script.calls[0].config;
    expect(config.maxOutputTokens).toBe(500);
    expect(config.store).toBe(false);
    expect(String(config.systemInstruction)).toContain("You are Chip");
    expect(String(config.systemInstruction)).toContain("Mode: recruiter");
    expect(String(config.systemInstruction)).toContain("(id: halo)");
  });

  it("validates function calls, keeps one action and writes a line when the model wrote none", async () => {
    script.chunks = [
      {
        candidates: [
          {
            content: {
              parts: [
                { functionCall: { name: "openProject", args: { slug: "not-a-project" } } },
                { functionCall: { name: "startHaloScenario", args: { scenario: "fall" } } },
                { functionCall: { name: "flyTo", args: { chapter: "halo" } } },
              ],
            },
            finishReason: "STOP",
          },
        ],
      },
    ];
    const out = await events(await POST(request({ ...valid, messages: [{ role: "user", text: "Show me a fall" }] })));
    expect(out).toEqual([
      { type: "action", name: "startHaloScenario", args: { scenario: "fall" } },
      {
        type: "text",
        delta: "Running the fall scenario on the HALO command center. It's simulated data.",
      },
      { type: "sources", items: ["halo"] },
      { type: "done", model: "gemini-3.5-flash-lite" },
    ]);
  });

  it("starts engineer mode on the bigger model", async () => {
    script.chunks = [text("Deep answer.", "STOP")];
    await events(await POST(request({ ...valid, mode: "engineer" })));
    expect(script.calls[0].model).toBe("gemini-3.8-flash");
    expect(String(script.calls[0].config.systemInstruction)).toContain("Mode: engineer");
  });

  it("reports the radio offline without a key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const response = await POST(request(valid));
    expect(response.status).toBe(503);
    expect(await events(response)).toEqual([{ type: "error", code: "radio-offline" }]);
  });

  it("rejects bad bodies without echoing them", async () => {
    for (const body of ["{", { ...valid, mode: "admin" }, { ...valid, messages: [{ role: "user", text: "x".repeat(601) }] }]) {
      const response = await POST(request(body));
      expect(response.status).toBe(400);
      const raw = await response.clone().text();
      expect(raw).toBe('{"type":"error","code":"bad-request"}\n');
    }
  });

  it("requires JSON and caps the body", async () => {
    expect((await POST(request(valid, { "content-type": "text/plain" }))).status).toBe(415);
    expect((await POST(request({ ...valid, padding: "x".repeat(40_000) }))).status).toBe(413);
  });

  it("refuses requests from other sites", async () => {
    const response = await POST(request(valid, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }));
    expect(response.status).toBe(403);
  });

  it("rate limits one client", async () => {
    script.chunks = [text("ok", "STOP")];
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      const response = await POST(request(valid, { "x-real-ip": "203.0.113.50" }));
      statuses.push(response.status);
      await response.text();
    }
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});
