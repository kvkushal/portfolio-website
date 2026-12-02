import { describe, expect, it } from "vitest";
import { numText, pyFixed, pyRound } from "./pyround";

describe("pyRound matches Python's round()", () => {
  it.each([
    [0.25, 1, 0.2], // exact tie: to even
    [0.75, 1, 0.8],
    [25.25, 1, 25.2],
    [-0.25, 1, -0.2],
    [2.5, 0, 2],
    [3.5, 0, 4],
    [320.5, 0, 320],
    [0.125, 2, 0.12],
    [0.375, 2, 0.38],
    [0.35, 1, 0.3], // 0.35 is stored just below 0.35
    [1.005, 2, 1], // stored as 1.00499...
    [41.84, 1, 41.8],
    [37.10563, 2, 37.11],
  ])("round(%d, %d) = %d", (x, digits, expected) => {
    expect(pyRound(x, digits)).toBe(expected);
  });

  it("formats like Python f-strings", () => {
    expect(pyFixed(320.5, 0)).toBe("320");
    expect(pyFixed(321.5, 0)).toBe("322");
    expect(pyFixed(42.25, 1)).toBe("42.2");
    expect(pyFixed(39.4, 1)).toBe("39.4");
  });

  it("writes alert numbers like backend _n()", () => {
    expect(numText(200)).toBe("200");
    expect(numText(41.84)).toBe("41.8");
    expect(numText(150.04)).toBe("150");
    expect(numText(99.95)).toBe("100"); // 99.95 is stored just above 99.95
  });
});
