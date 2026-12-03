import { describe, expect, it } from "vitest";
import { activeHop, haloFrame, HOPS, NODE_ORDER, WINDOWS } from "../timeline";

const sample = (n = 400) => Array.from({ length: n + 1 }, (_, i) => i / n);

describe("haloFrame", () => {
  it("settles over the first 20% of the chapter", () => {
    expect(haloFrame(0).settle).toBe(0);
    expect(haloFrame(0.1).settle).toBeGreaterThan(0.3);
    expect(haloFrame(0.2).settle).toBe(1);
    expect(haloFrame(0.9).settle).toBe(1);
  });

  it("explodes one node at a time, following the data path", () => {
    for (const p of sample()) {
      const f = haloFrame(p);
      const apart = NODE_ORDER.filter((k) => f.explode[k] > 0.05);
      expect(apart.length).toBeLessThanOrEqual(1);
    }
    expect(haloFrame(0.245).explode.arm).toBeGreaterThan(0.95);
    expect(haloFrame(0.32).explode.chest).toBeGreaterThan(0.95);
    expect(haloFrame(0.395).explode.gateway).toBeGreaterThan(0.95);
    // everything is back together before the packet leaves
    for (const k of NODE_ORDER) expect(haloFrame(WINDOWS.espnow[0]).explode[k]).toBe(0);
  });

  it("shows callouts only while a node is held apart", () => {
    for (const p of sample()) {
      const f = haloFrame(p);
      for (const k of NODE_ORDER) {
        if (f.callouts[k] > 0.5) expect(f.explode[k]).toBeGreaterThan(0.9);
      }
    }
    expect(haloFrame(0.15).callouts.arm).toBe(0);
    expect(haloFrame(0.6).callouts.gateway).toBe(0);
  });

  it("runs the hops in order and never goes backwards", () => {
    let prev = haloFrame(0).hop;
    for (const p of sample()) {
      const f = haloFrame(p);
      for (const h of HOPS) expect(f.hop[h]).toBeGreaterThanOrEqual(prev[h]);
      // a hop only starts once the previous one has finished
      for (let i = 1; i < HOPS.length; i++) {
        if (f.hop[HOPS[i]] > 0) expect(f.hop[HOPS[i - 1]]).toBe(1);
      }
      prev = f.hop;
    }
    const end = haloFrame(1);
    for (const h of HOPS) expect(end.hop[h]).toBe(1);
  });

  it("hands the packet from the gateway straight to the pit wall", () => {
    expect(HOPS).toEqual(["espnow", "lora", "handoff"]);
    expect(WINDOWS.handoff[0]).toBe(WINDOWS.lora[1]);
    expect(WINDOWS.handoff[1]).toBe(0.68);
  });

  it("fills the airtime readout during the LoRa hop", () => {
    expect(haloFrame(0.49).readout).toBe(0);
    expect(haloFrame(WINDOWS.lora[1]).readout).toBe(1);
  });

  it("takes the bench hops' labels and the readout away once the packet leaves the gateway", () => {
    const [h0] = WINDOWS.handoff;
    expect(haloFrame(h0).bench).toBe(1);
    expect(haloFrame(h0).hopLabel.lora).toBeGreaterThan(0.3);
    const flying = haloFrame(h0 + 0.03);
    expect(flying.bench).toBe(0);
    expect(flying.hopLabel.espnow).toBe(0);
    expect(flying.hopLabel.lora).toBe(0);
    expect(flying.hopLabel.handoff).toBeGreaterThan(0.9);
    // and the hand-off's own label is gone by the time the packet lands
    expect(haloFrame(WINDOWS.handoff[1]).hopLabel.handoff).toBe(0);
  });

  it("clears the journey's labels and readout once the packet has landed", () => {
    expect(haloFrame(WINDOWS.handoff[0]).clear).toBe(1);
    expect(haloFrame(WINDOWS.handoff[1]).clear).toBe(1);
    expect(haloFrame(WINDOWS.handoff[1] + 0.03).clear).toBe(0);
    expect(haloFrame(0.9).clear).toBe(0);
  });
});

describe("activeHop", () => {
  it("names the hop under the playhead", () => {
    expect(activeHop(0.4)).toBeNull();
    expect(activeHop(0.47)).toBe("espnow");
    expect(activeHop(0.53)).toBe("lora");
    // no laptop hop: the hand-off leaves the gateway as soon as the LoRa packet arrives
    expect(activeHop(0.56)).toBe("lora");
    expect(activeHop(0.58)).toBe("handoff");
    expect(activeHop(0.65)).toBe("handoff");
    // the packet has landed while the camera holds on the command center
    expect(activeHop(0.75)).toBe("handoff");
    expect(activeHop(1)).toBe("handoff");
  });
});
