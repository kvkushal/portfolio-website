import { describe, expect, it } from "vitest";
import { applyEnvelope, applyRamps, envelopeLength, MIN_ATTACK } from "../voice";
import { FakeParam } from "./fakeAudio";

const param = () => new FakeParam(0) as unknown as AudioParam & FakeParam;

describe("envelopes", () => {
  it("start at 0, reach the peak after the attack and end at exactly 0", () => {
    const p = param();
    const end = applyEnvelope(p, 2, { peak: 0.1, attack: 0.004, hold: 0.02, decay: 0.1 });
    expect(p.events[0]).toEqual({ kind: "set", v: 0, t: 2 });
    expect(p.events[1]).toEqual({ kind: "linear", v: 0.1, t: 2.004 });
    expect(p.events[p.events.length - 1]).toEqual({ kind: "linear", v: 0, t: end });
    expect(end - 2).toBeCloseTo(envelopeLength({ peak: 0.1, attack: 0.004, hold: 0.02, decay: 0.1 }), 12);
  });

  it("never attack faster than 1 ms", () => {
    const p = param();
    applyEnvelope(p, 0, { peak: 1, attack: 0, decay: 0.01 });
    expect(p.events[1].t).toBe(MIN_ATTACK);
  });

  it("decay exponentially to -60 dB before the final ramp", () => {
    const p = param();
    applyEnvelope(p, 0, { peak: 0.5, attack: 0.002, decay: 0.05 });
    const exp = p.events.find((e) => e.kind === "exp");
    expect(exp && "v" in exp ? exp.v : 0).toBeCloseTo(0.5e-3, 12);
  });

  it("breakpoint ramps are forced back to 0", () => {
    const p = param();
    const end = applyRamps(p, 1, [
      [0.01, 0.2],
      [0.05, 0.1],
    ]);
    expect(p.events[0]).toEqual({ kind: "set", v: 0, t: 1 });
    expect(p.last()).toEqual({ v: 0, t: end });
  });
});
