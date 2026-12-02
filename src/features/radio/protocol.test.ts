import { describe, expect, it } from "vitest";
import { encodeEvent, NdjsonDecoder, parseRadioEvent, toPageAction, toRadioAction, type RadioEvent } from "./protocol";

describe("encodeEvent", () => {
  it("writes one JSON object per line", () => {
    const line = encodeEvent({ type: "text", delta: 'Two lines\nand "quotes"' });
    expect(line.endsWith("\n")).toBe(true);
    expect(line.slice(0, -1)).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({ type: "text", delta: 'Two lines\nand "quotes"' });
  });

  it("round-trips every event type through the decoder", () => {
    const events: RadioEvent[] = [
      { type: "text", delta: "369.7 ms. " },
      { type: "action", name: "flyTo", args: { chapter: "halo" } },
      { type: "action", name: "openResume", args: {} },
      { type: "sources", items: ["halo", "experience"] },
      { type: "done", model: "gemini-3.5-flash-lite" },
      { type: "done", model: "gemini-3.5-flash-lite", truncated: true },
      { type: "error", code: "rate-limited" },
    ];
    const decoder = new NdjsonDecoder();
    expect([...decoder.push(events.map(encodeEvent).join("")), ...decoder.flush()]).toEqual(events);
  });
});

describe("NdjsonDecoder", () => {
  it("handles lines split across chunks", () => {
    const wire = encodeEvent({ type: "text", delta: "kuśal कुशल" }) + encodeEvent({ type: "done", model: "m" });
    const decoder = new NdjsonDecoder();
    const out: RadioEvent[] = [];
    for (let i = 0; i < wire.length; i += 3) out.push(...decoder.push(wire.slice(i, i + 3)));
    out.push(...decoder.flush());
    expect(out).toEqual([
      { type: "text", delta: "kuśal कुशल" },
      { type: "done", model: "m" },
    ]);
  });

  it("keeps a final line with no newline until flush", () => {
    const decoder = new NdjsonDecoder();
    expect(decoder.push('{"type":"error","code":"radio-offline"}')).toEqual([]);
    expect(decoder.flush()).toEqual([{ type: "error", code: "radio-offline" }]);
  });

  it("skips blank lines, broken JSON and unknown events", () => {
    const decoder = new NdjsonDecoder();
    const out = decoder.push(
      [
        "",
        "{not json",
        '{"type":"html","delta":"<b>x</b>"}',
        '{"type":"error","code":"teapot"}',
        '{"type":"text","delta":"ok"}',
        "",
      ].join("\n"),
    );
    expect(out).toEqual([{ type: "text", delta: "ok" }]);
  });
});

describe("toRadioAction", () => {
  it("accepts valid calls", () => {
    expect(toRadioAction("flyTo", { chapter: "g2p" })).toEqual({ name: "flyTo", args: { chapter: "g2p" } });
    expect(toRadioAction("openProject", { slug: "hls-monitor" })).toEqual({
      name: "openProject",
      args: { slug: "hls-monitor" },
    });
    expect(toRadioAction("startHaloScenario", { scenario: "co-leak" })).toEqual({
      name: "startHaloScenario",
      args: { scenario: "co-leak" },
    });
    expect(toRadioAction("openContact", { ignored: true })).toEqual({ name: "openContact", args: {} });
  });

  it("rejects unknown names and bad arguments", () => {
    expect(toRadioAction("deleteSite", {})).toBeNull();
    expect(toRadioAction("flyTo", { chapter: "boot" })).toBeNull();
    expect(toRadioAction("flyTo", { chapter: "../admin" })).toBeNull();
    expect(toRadioAction("openProject", { slug: "streamprobex" })).toBeNull();
    expect(toRadioAction("startHaloScenario", { scenario: "meltdown" })).toBeNull();
    expect(toRadioAction("flyTo", null)).toBeNull();
    expect(toRadioAction(42, { chapter: "halo" })).toBeNull();
  });

  it("drops actions with bad arguments from the stream", () => {
    expect(parseRadioEvent({ type: "action", name: "openProject", args: { slug: "nope" } })).toBeNull();
  });

  it("filters unknown ids out of sources", () => {
    expect(parseRadioEvent({ type: "sources", items: ["halo", "javascript:alert(1)", 3] })).toEqual({
      type: "sources",
      items: ["halo"],
    });
  });
});

describe("toPageAction", () => {
  it("maps to the page-action bus", () => {
    expect(toPageAction({ name: "flyTo", args: { chapter: "radio" } })).toEqual({ type: "flyTo", chapter: "radio" });
    expect(toPageAction({ name: "startHaloScenario", args: { scenario: "fall" } })).toEqual({
      type: "startHaloScenario",
      scenario: "fall",
    });
    expect(toPageAction({ name: "openResume", args: {} })).toEqual({ type: "openResume" });
  });
});
