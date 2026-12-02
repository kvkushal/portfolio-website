import { describe, expect, it } from "vitest";
import { advance, REVEAL, revealRate, takePhrases, wordBoundary } from "./reveal";

describe("revealRate", () => {
  it("reads at the base rate when caught up and speeds up with a backlog", () => {
    expect(revealRate(0)).toBe(REVEAL.baseCps);
    expect(revealRate(10)).toBe(REVEAL.baseCps);
    expect(revealRate(600)).toBe(500);
    expect(revealRate(100_000)).toBe(REVEAL.maxCps);
  });
});

describe("wordBoundary", () => {
  it("snaps back to the last whole word", () => {
    expect(wordBoundary("hello world", 7)).toBe(6);
    expect(wordBoundary("hello world", 5)).toBe(6);
    expect(wordBoundary("hello world", 3)).toBe(0);
  });

  it("holds a word the stream has not finished", () => {
    expect(wordBoundary("369.7 ms. That's the 62-by", 99)).toBe("369.7 ms. That's the ".length);
  });
});

describe("advance", () => {
  it("shows whole words only while streaming", () => {
    const text = "369.7 ms on air for the binary packet";
    const { visible } = advance(text, 0, 120, false);
    expect(text.slice(0, visible)).toMatch(/^(\S+ )*$/);
  });

  it("finishes the text once the answer is complete", () => {
    const text = "Done now";
    let state = { cursor: 0, visible: 0 };
    for (let i = 0; i < 50; i++) state = advance(text, state.cursor, 50, true);
    expect(state.visible).toBe(text.length);
  });

  it("keeps up with a big burst within about the catch-up window", () => {
    const text = "x ".repeat(400);
    let state = { cursor: 0, visible: 0 };
    let ms = 0;
    while (state.visible < text.length && ms < 5_000) {
      state = advance(text, state.cursor, 16, true);
      ms += 16;
    }
    expect(ms).toBeLessThan(REVEAL.catchUpMs * 4);
  });
});

describe("takePhrases", () => {
  it("cuts after punctuation and line breaks", () => {
    expect(takePhrases("369.7 ms. The old packet, ", false)).toEqual({
      phrases: ["369.7 ms.", " The old packet,"],
      rest: " ",
    });
  });

  it("does not cut a decimal that is still arriving", () => {
    expect(takePhrases("about 3.", false)).toEqual({ phrases: [], rest: "about 3." });
    expect(takePhrases("about 3.", true)).toEqual({ phrases: ["about 3."], rest: "" });
  });

  it("cuts long runs of words", () => {
    const { phrases } = takePhrases("one two three four five six seven eight nine ten ", false);
    expect(phrases.length).toBeGreaterThan(0);
    expect(phrases[0].length).toBeLessThanOrEqual(40);
  });
});
