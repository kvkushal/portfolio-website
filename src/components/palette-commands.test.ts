import { describe, expect, it } from "vitest";
import { buildItems, filterItems, parseCommand, pingFooter, pingIntervalMs, pingReply } from "./palette-commands";

const items = buildItems({ soundOn: false });

describe("buildItems", () => {
  it("offers every chapter except boot, every case study and the commands", () => {
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain("chapter-boot");
    expect(ids).toContain("chapter-hero");
    expect(ids).toContain("chapter-radio");
    expect(items.filter((i) => i.group === "Case studies")).toHaveLength(8);
    expect(ids).toEqual(expect.arrayContaining(["cmd-ping", "cmd-halo", "cmd-help", "resume", "radio", "sound"]));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("labels the sound toggle by what it will do", () => {
    expect(items.find((i) => i.id === "sound")?.label).toBe("Turn sound on");
    expect(buildItems({ soundOn: true }).find((i) => i.id === "sound")?.run).toEqual({ kind: "sound", on: false });
  });
});

describe("filterItems", () => {
  it("returns everything for an empty query", () => {
    expect(filterItems(items, "  ")).toHaveLength(items.length);
  });

  it("puts label prefix matches first", () => {
    const res = filterItems(items, "halo");
    expect(res[0].label).toBe("HALO");
    expect(res.map((r) => r.id)).toContain("cmd-halo");
  });

  it("matches keywords and requires every word", () => {
    expect(filterItems(items, "resume")[0].id).toBe("resume");
    expect(filterItems(items, "lora airtime").map((r) => r.id)).toContain("cmd-ping");
    expect(filterItems(items, "zzzz")).toEqual([]);
  });

  it("finds case studies by stack", () => {
    expect(filterItems(items, "lightgbm").map((r) => r.id)).toContain("work-f1-race-predictor");
  });
});

describe("terminal", () => {
  it("parses the commands it knows", () => {
    expect(parseCommand("ping kushal")).toBe("ping");
    expect(parseCommand("  PING   Kushal ")).toBe("ping");
    expect(parseCommand("halo --demo")).toBe("halo-demo");
    expect(parseCommand("help")).toBe("help");
    expect(parseCommand("clear")).toBe("clear");
    expect(parseCommand("rm -rf /")).toBeNull();
  });

  it("pings at HALO's airtime", () => {
    expect(pingReply(1)).toBe("64 bytes from kushal: icmp_seq=1 time=369.7 ms");
    expect(pingIntervalMs()).toBeCloseTo(369.7);
    expect(pingFooter()).toBe("# HALO, LoRa airtime per packet: 369.7 ms");
  });
});
