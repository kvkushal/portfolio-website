import { describe, expect, it } from "vitest";
import { buildCue, CUES, CUE_IDS, LORA_AIRTIME_S, type CueParams } from "../cues";
import { createMixer } from "../mixer";
import { asContext, FakeContext, FakeGain, FakeNode, FakeParam, FakeSource } from "./fakeAudio";

const T0 = 1;

function variants(id: (typeof CUE_IDS)[number]): CueParams[] {
  return CUES[id].variants?.map((v) => v.params) ?? [{}];
}

/** The first gains below `node` that carry automation: the envelopes gating it. */
function envelopesBelow(node: FakeNode, seen = new Set<FakeNode>()): FakeGain[] {
  if (seen.has(node)) return [];
  seen.add(node);
  const out: FakeGain[] = [];
  for (const next of node.outputs) {
    if (next instanceof FakeParam) continue;
    if (next instanceof FakeGain && next.gain.events.length > 0) out.push(next);
    else out.push(...envelopesBelow(next, seen));
  }
  return out;
}

function firstValue(p: FakeParam): { v: number; t: number } {
  const e = p.events[0];
  if (e.kind === "curve") return { v: e.values[0], t: e.t };
  if (e.kind === "set" || e.kind === "linear" || e.kind === "exp" || e.kind === "target") return { v: e.v, t: e.t };
  throw new Error(`envelope starts with ${e.kind}`);
}

describe("cues", () => {
  for (const id of CUE_IDS) {
    for (const params of variants(id)) {
      const name = `${id}${params.priority !== undefined ? ` P${params.priority}` : ""}${params.tone ? ` ${params.tone}` : ""}`;

      it(`${name}: every source starts and stops while its envelope is at 0`, () => {
        const ctx = new FakeContext();
        const m = createMixer(asContext(ctx));
        const before = ctx.created.length;
        const v = buildCue(m, id, T0, params, undefined, 1);
        const made = ctx.created.slice(before);
        const sources = made.filter((n): n is FakeSource => n instanceof FakeSource);
        expect(sources.length).toBeGreaterThan(0);
        for (const s of sources) {
          expect(s.startAt).not.toBeNull();
          expect(s.stopAt).not.toBeNull();
          expect(s.startAt!).toBeGreaterThanOrEqual(T0 - 1e-9);
          expect(s.stopAt!).toBeGreaterThan(s.startAt!);
          const envs = envelopesBelow(s);
          expect(envs.length, `${name}: a source with no envelope`).toBeGreaterThan(0);
          for (const env of envs) {
            const first = firstValue(env.gain);
            const last = env.gain.last();
            expect(first.v).toBe(0);
            expect(first.t).toBeGreaterThanOrEqual(s.startAt! - 1e-9);
            expect(last).not.toBeNull();
            expect(last!.v).toBe(0);
            expect(last!.t).toBeLessThanOrEqual(s.stopAt! + 1e-9);
          }
        }
        expect(v.endTime - T0).toBeLessThan(2);
      });

      it(`${name}: releases every node it made`, () => {
        const ctx = new FakeContext();
        const m = createMixer(asContext(ctx));
        const before = ctx.created.length;
        let done = 0;
        const v = buildCue(m, id, T0, params, () => (done += 1), 1);
        const made = ctx.created.slice(before);
        // the source that stops last is the one that ends the voice
        const sources = made.filter((n): n is FakeSource => n instanceof FakeSource);
        const last = sources.reduce((a, b) => (b.stopAt! >= a.stopAt! ? b : a));
        expect(last.onended).toBeTypeOf("function");
        last.onended!();
        expect(done).toBe(1);
        expect(v.isDisposed).toBe(true);
        for (const n of made) expect(n.disconnected).toBe(true);
      });
    }
  }

  it("every cue has a level, a trigger and a description", () => {
    for (const id of CUE_IDS) {
      const c = CUES[id];
      expect(c.target).toBeLessThanOrEqual(-16);
      expect(c.trigger.length).toBeGreaterThan(10);
      expect(c.sound.length).toBeGreaterThan(10);
    }
  });

  it("the LoRa hop lasts HALO's real airtime", () => {
    const ctx = new FakeContext();
    const m = createMixer(asContext(ctx));
    const before = ctx.created.length;
    buildCue(m, "hop-lora", T0, {}, undefined, 1);
    const osc = ctx.created.slice(before).find((n) => n.kind === "osc") as FakeSource & { frequency: FakeParam };
    const f = osc.frequency.events;
    expect(f[f.length - 1].t - T0).toBeCloseTo(LORA_AIRTIME_S, 6);
    // the sweep stays inside the scaled band
    for (const e of f) {
      if (!("v" in e)) continue;
      expect(e.v).toBeGreaterThan(740);
      expect(e.v).toBeLessThan(992);
    }
  });

  it("reduced motion trims a cue without changing its shape", () => {
    const peakOf = (trimDb?: number) => {
      const ctx = new FakeContext();
      const m = createMixer(asContext(ctx));
      const before = ctx.created.length;
      buildCue(m, "ui-press", T0, { trimDb }, undefined, 1);
      const out = ctx.created.slice(before).find((n) => n instanceof FakeGain && n.outputs.includes(m.ui as unknown as FakeNode)) as FakeGain;
      return out.gain.value;
    };
    expect(20 * Math.log10(peakOf(-3) / peakOf())).toBeCloseTo(-3, 6);
  });
});
