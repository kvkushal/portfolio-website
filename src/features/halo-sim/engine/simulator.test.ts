import { describe, expect, it } from "vitest";
import { Chest, TX_INTERVAL_S, chestPriority } from "./chest";
import {
  CO_CEILING_PPM,
  FALL_CONFIRMED_S,
  PATH_LENGTH_M,
  SHIFT_LOOP_S,
  Simulator,
  coPinMv,
  nearestPathDistance,
  pathPoint,
  shiftGas,
} from "./simulator";
import type { Reading } from "./types";

describe("simulator.py port", () => {
  it("walks a closed route of about 380 m", () => {
    expect(PATH_LENGTH_M).toBeCloseTo(384.03, 2);
    expect(pathPoint(0)).toEqual([0, 0]);
    expect(pathPoint(75)).toEqual([50, -25]);
    const [east, north] = pathPoint(PATH_LENGTH_M + 25);
    expect(east).toBeCloseTo(25, 9);
    expect(north).toBe(0);
    expect(nearestPathDistance(49, -10)).toBeCloseTo(60, 6);
  });

  it("models the MQ7 pin voltage up to the 3100 mV ADC ceiling at 230 ppm", () => {
    expect(coPinMv(CO_CEILING_PPM)).toBe(3100);
    expect(coPinMv(400)).toBe(3100);
    expect(coPinMv(5)).toBeLessThan(coPinMv(35));
    expect(coPinMv(35)).toBeLessThan(coPinMv(200));
  });

  it("is deterministic for a seed", () => {
    const a = new Simulator({ seed: 11 });
    const b = new Simulator({ seed: 11 });
    const c = new Simulator({ seed: 12 });
    const ra = Array.from({ length: 50 }, () => a.tick());
    const rb = Array.from({ length: 50 }, () => b.tick());
    const rc = Array.from({ length: 50 }, () => c.tick());
    expect(ra).toEqual(rb);
    expect(ra).not.toEqual(rc);
  });

  it("keeps nominal mode inside its ranges (no alert can fire)", () => {
    const sim = new Simulator({ seed: 3 });
    for (let i = 0; i < 1800; i++) {
      const p = sim.tick() as Reading;
      expect(p.hr).toBeGreaterThanOrEqual(68);
      expect(p.hr).toBeLessThanOrEqual(90);
      expect(p.spo2).toBeGreaterThanOrEqual(98);
      expect(p.co).toBeLessThanOrEqual(10);
      expect(p.aq).toBeLessThanOrEqual(55);
      expect(p.hum).toBeGreaterThanOrEqual(50);
      expect(p.hum).toBeLessThanOrEqual(60);
      expect(p.mqWarmupS).toBeUndefined();
    }
  });

  it("confirms the shift fall 2 s after the impact and clears the latch after getting up", () => {
    const sim = new Simulator({ mode: "shift", startS: 18 * 60, seed: 5 });
    const first = sim.tick() as Reading;
    expect(sim.t).toBe(1081);
    expect(first.accel).toBe(3.6);
    expect(first.activityMg).toBe(900);
    expect(first.fall).toBe(false);
    const second = sim.tick() as Reading;
    expect(sim.t).toBe(FALL_CONFIRMED_S);
    expect(second.fall).toBe(true);
    let p = second;
    while (sim.t < 1157) p = sim.tick() as Reading;
    expect(p.fall).toBe(true);
    expect((sim.tick() as Reading).fall).toBe(false);
  });

  it("sends nothing during the 35 s radio shadow at 28:00", () => {
    const sim = new Simulator({ mode: "shift", startS: 28 * 60 - 1, seed: 5 });
    const out = Array.from({ length: 40 }, () => sim.tick());
    expect(out.filter((p) => p === null)).toHaveLength(35);
  });

  it("counts the MQ warm-up down 60, 59 ... 0 at the start of a shift run, then leaves the key out", () => {
    const sim = new Simulator({ mode: "shift", seed: 5 });
    const values = Array.from({ length: 63 }, () => (sim.tick() as Reading).mqWarmupS);
    expect(values.slice(0, 3)).toEqual([60, 59, 58]);
    expect(values[60]).toBe(0);
    expect(values[61]).toBeUndefined();
  });

  it("saturates the simulated MQ7 in the smoke phase", () => {
    const sim = new Simulator({ mode: "shift", startS: 12 * 60, seed: 5 });
    let saturated = 0;
    for (let i = 0; i < 360; i++) {
      const p = sim.tick() as Reading;
      if (p.coSat) {
        saturated += 1;
        expect(p.co).toBe(CO_CEILING_PPM);
      }
    }
    expect(saturated).toBeGreaterThan(60);
    const [co] = shiftGas(720 + 240, () => 0);
    expect(co).toBe(260);
  });

  it("restarts the loop after 30 minutes", () => {
    const sim = new Simulator({ mode: "shift", startS: SHIFT_LOOP_S - 2, seed: 5 });
    sim.tick();
    sim.tick();
    expect(sim.loop).toBe(2);
    expect(sim.t).toBe(0);
  });

  it("rejects --start outside shift mode", () => {
    expect(() => new Simulator({ mode: "nominal", startS: 60 })).toThrow(RangeError);
    expect(() => new Simulator({ mode: "shift", startS: SHIFT_LOOP_S })).toThrow(RangeError);
  });
});

describe("chest strap model", () => {
  const base: Reading = {
    id: "HALO-01",
    seq: 0,
    armOk: true,
    armSensors: 15,
    hr: 80,
    spo2: 98,
    skin: true,
    stillS: 0,
    temp: 25,
    hum: 55,
    co: 5,
    aq: 50,
    fall: false,
  };

  it("sets its own priority from the packet (lora_priority)", () => {
    expect(chestPriority(base)).toBe(2);
    expect(chestPriority({ ...base, fall: true })).toBe(0);
    expect(chestPriority({ ...base, co: 201 })).toBe(0);
    expect(chestPriority({ ...base, co: 36 })).toBe(1);
    expect(chestPriority({ ...base, co: 36, mqWarmupS: 100 })).toBe(2); // warming: gas left out
    expect(chestPriority({ ...base, hr: 171 })).toBe(0);
    expect(chestPriority({ ...base, spo2: 92 })).toBe(1);
    expect(chestPriority({ ...base, stillS: 61 })).toBe(0);
    expect(chestPriority({ ...base, stillS: 61, skin: false })).toBe(2);
    expect(chestPriority({ ...base, armOk: false })).toBe(1);
    expect(chestPriority({ ...base, temp: 36.5, hum: 45 })).toBe(1);
    expect(chestPriority({ ...base, aq: 301 })).toBe(1);
  });

  it("transmits every 5 s at P2, 2 s at P1, 1 s at P0, and at once when the priority rises", () => {
    expect(TX_INTERVAL_S).toEqual({ 0: 1, 1: 2, 2: 5 });
    const chest = new Chest();
    const sent: number[] = [];
    for (let t = 1; t <= 12; t++) if (chest.decide(base, t).send) sent.push(t);
    expect(sent).toEqual([1, 6, 11]);
    expect(chest.decide({ ...base, fall: true }, 13).send).toBe(true); // escalation
    expect(chest.decide({ ...base, fall: true }, 14).send).toBe(true);
    expect(chest.decide({ ...base, co: 50 }, 15).send).toBe(false); // P1, 2 s interval
    expect(chest.decide({ ...base, co: 50 }, 16).send).toBe(true);
  });

  it("marks the arm strap offline 4 s after its last packet", () => {
    const chest = new Chest();
    expect(chest.mergeArm(base, 10, true).armOk).toBe(true);
    for (const t of [11, 12, 13]) {
      const p = chest.mergeArm({ ...base, hr: 120 }, t, false);
      expect(p.armOk).toBe(true);
      expect(p.hr).toBe(80); // the chest keeps the last arm packet
    }
    const off = chest.mergeArm(base, 14, false);
    expect(off.armOk).toBe(false);
    expect(off.hr).toBeUndefined();
    expect(off.armSensors).toBe(0);
  });
});
