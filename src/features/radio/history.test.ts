import { describe, expect, it } from "vitest";
import { buildHistory, clip } from "./history";
import type { ChipTurn, Turn, UserTurn } from "./store";

let n = 0;
const user = (text: string): UserTurn => ({ id: `u${n++}`, kind: "user", text, at: 0 });
const chip = (text: string, status: ChipTurn["status"] = "done"): ChipTurn => ({
  id: `c${n++}`,
  kind: "chip",
  at: 0,
  origin: "model",
  text,
  status,
  sources: [],
  actions: [],
  revealed: true,
});

describe("clip", () => {
  it("leaves short text alone and cuts long text at a word", () => {
    expect(clip("  short  ")).toBe("short");
    const long = clip("word ".repeat(200));
    expect(long.length).toBeLessThanOrEqual(600);
    expect(long.endsWith("word…")).toBe(true);
  });
});

describe("buildHistory", () => {
  it("sends answered turns, then the new question", () => {
    const turns: Turn[] = [user("What is HALO?"), chip("A wearable."), user("Who built it?"), chip("A team of three.")];
    expect(buildHistory(turns, "What did Kushal do?")).toEqual([
      { role: "user", text: "What is HALO?" },
      { role: "model", text: "A wearable." },
      { role: "user", text: "Who built it?" },
      { role: "model", text: "A team of three." },
      { role: "user", text: "What did Kushal do?" },
    ]);
  });

  it("drops questions that failed or got no text", () => {
    const failed = chip("", "error");
    const stopped = chip("", "stopped");
    const turns: Turn[] = [user("lost"), failed, user("stopped early"), stopped, user("ok"), chip("Fine.")];
    expect(buildHistory(turns, "next")).toEqual([
      { role: "user", text: "ok" },
      { role: "model", text: "Fine." },
      { role: "user", text: "next" },
    ]);
  });

  it("keeps a partial answer that was stopped after some text", () => {
    const turns: Turn[] = [user("long one"), chip("Half of it", "stopped")];
    expect(buildHistory(turns, "go on")[1]).toEqual({ role: "model", text: "Half of it" });
  });

  it("keeps at most 12 turns and always starts with the visitor", () => {
    const turns: Turn[] = [];
    for (let i = 0; i < 10; i++) turns.push(user(`q${i}`), chip(`a${i}`));
    const history = buildHistory(turns, "last");
    expect(history.length).toBeLessThanOrEqual(12);
    expect(history[0].role).toBe("user");
    expect(history.at(-1)).toEqual({ role: "user", text: "last" });
  });

  it("clips long model answers to the request cap", () => {
    const history = buildHistory([user("q"), chip("x ".repeat(900))], "next");
    expect(history[1].text.length).toBeLessThanOrEqual(600);
  });
});
