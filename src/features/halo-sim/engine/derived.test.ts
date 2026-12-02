import { describe, expect, it } from "vitest";
import {
  CT_INIT,
  CoreTempEstimator,
  activityBand,
  computeHeatIndex,
  computePsi,
  gpsDerived,
  heatBand,
  hrMaxForAge,
  hrZone,
  psiBand,
  twaUpdate,
  type TwaSample,
} from "./derived";

const fToC = (f: number) => ((f - 32) * 5) / 9;
const cToF = (c: number) => (c * 9) / 5 + 32;

describe("heat index (NWS, as backend.py computes it)", () => {
  // Cells from the NWS heat index chart, °F. The chart rounds to whole degrees
  // and the port rounds to 0.1 °C, so allow 1 °F.
  it.each([
    [90, 50, 95],
    [90, 70, 106],
    [100, 40, 109],
    [86, 90, 105],
    [96, 55, 112],
    [84, 70, 90],
    [104, 40, 119],
    [82, 90, 91], // high-humidity adjustment branch
  ])("%d °F at %d %% RH reads about %d °F", (tF, rh, chartF) => {
    expect(Math.abs(cToF(computeHeatIndex(fToC(tF), rh)) - chartF)).toBeLessThanOrEqual(1);
  });

  it("uses the simple formula below 80 °F and never reports less than the air temperature", () => {
    expect(computeHeatIndex(25, 55)).toBe(25);
    expect(computeHeatIndex(40, 10)).toBe(40); // low-humidity adjustment would go below the air
  });

  it("returns the rounded air temperature without humidity", () => {
    expect(computeHeatIndex(36.46, 0)).toBe(36.5);
    expect(computeHeatIndex(25.25, null)).toBe(25.2); // Python rounds the tie to even
  });

  it("puts the simulator's smoke-phase air (36.5 °C, 45 %) at about 42 °C", () => {
    expect(computeHeatIndex(36.5, 45)).toBe(42.2);
  });
});

describe("core temperature estimate (Buller 2013 Kalman filter, once a minute)", () => {
  it("returns null until a full minute of valid HR has been processed", () => {
    const est = new CoreTempEstimator();
    for (let t = 0; t < 60; t += 2) expect(est.update(175, t)).toBeNull();
  });

  it("takes its first step from 37.1 °C", () => {
    const est = new CoreTempEstimator();
    for (let t = 0; t < 60; t += 2) est.update(175, t);
    // k = 0.000484 * 45.2307 / (45.2307^2 * 0.000484 + 18.88^2) = 6.1245e-5; model HR at 37.1 °C = 83.10
    expect(est.update(175, 60)).toBe(37.11);
  });

  it("rises slowly under sustained high HR, as the published start values make it", () => {
    const est = new CoreTempEstimator();
    let last = CT_INIT;
    const minutes: number[] = [];
    for (let t = 0; t <= 600; t += 2) {
      const v = est.update(175, t);
      if (v !== null && t % 60 === 0) {
        expect(v).toBeGreaterThanOrEqual(last);
        last = v;
        minutes.push(v);
      }
    }
    expect(minutes).toHaveLength(10);
    expect(last).toBeGreaterThan(37.3);
    expect(last).toBeLessThan(37.6);
  });

  it("holds the estimate through a minute without HR and withdraws it after 10 minutes", () => {
    const est = new CoreTempEstimator();
    for (let t = 0; t <= 120; t += 2) est.update(175, t);
    const held = est.update(null, 200);
    expect(held).not.toBeNull();
    expect(est.update(null, 120 + 601)).toBeNull();
    // HR comes back: the filter restarts from CT_INIT and needs another minute
    expect(est.update(80, 730)).toBeNull();
    expect(est.update(80, 781)).toBe(37.1);
  });
});

describe("physiological strain index (Moran 1998)", () => {
  it.each([
    [175, 37.4, 5.4],
    [70, 37.1, 0],
    [60, 36.0, 0],
    [180, 39.5, 10],
    [250, 41.0, 10],
    [120, 38.3, 4.77],
  ])("PSI(HR %d, core %d) = %d", (hr, core, expected) => {
    expect(computePsi(hr, core)).toBe(expected);
  });

  it("is unknown without a valid HR or a core estimate", () => {
    expect(computePsi(0, 37.5)).toBeNull();
    expect(computePsi(-1, 37.5)).toBeNull();
    expect(computePsi(120, null)).toBeNull();
    expect(computePsi(undefined, 37.5)).toBeNull();
  });
});

describe("15-minute CO time-weighted average", () => {
  it("equals a constant level", () => {
    const h: TwaSample[] = [];
    let out: [number | null, number] = [null, 0];
    for (let t = 0; t <= 600; t += 5) out = twaUpdate(h, t, 10);
    expect(out).toEqual([10, 600]);
  });

  it("averages with trapezoids over the covered time", () => {
    const h: TwaSample[] = [];
    twaUpdate(h, 0, 0);
    expect(twaUpdate(h, 60, 60)).toEqual([30, 60]);
  });

  it("does not interpolate across gaps longer than 60 s", () => {
    const h: TwaSample[] = [];
    twaUpdate(h, 0, 10);
    twaUpdate(h, 30, 10);
    twaUpdate(h, 100, 50); // 70 s gap: not counted
    expect(twaUpdate(h, 130, 50)).toEqual([30, 60]);
  });

  it("clips the window to the last 900 s", () => {
    const h: TwaSample[] = [];
    for (let t = 0; t <= 1000; t += 10) twaUpdate(h, t, t <= 500 ? 100 : 0);
    const [twa, cov] = twaUpdate(h, 1010, 0);
    // window 110..1010: 100 ppm until 500, a ramp 500..510, then 0
    expect(cov).toBe(900);
    expect(twa).toBeCloseTo((390 * 100 + 10 * 50) / 900, 2);
    expect(h[0][0]).toBeLessThanOrEqual(110);
  });

  it("reports a single sample at its value with no coverage, and moves on without new samples", () => {
    const h: TwaSample[] = [];
    expect(twaUpdate(h, 0, 12.5)).toEqual([12.5, 0]);
    expect(twaUpdate(h, 1000, null)).toEqual([null, 0]);
  });
});

describe("heart-rate zones", () => {
  it("uses HRmax = 208 - 0.7 x age (README default age 30 gives 187)", () => {
    expect(hrMaxForAge(30)).toBe(187);
    expect(hrMaxForAge(45)).toBe(176.5);
  });

  it.each([
    [60, 0],
    [93.4, 0],
    [93.5, 1],
    [131, 3],
    [149.5, 3],
    [149.7, 4],
    [168.2, 4],
    [168.4, 5],
    [190, 5],
  ])("HR %d bpm is zone %d of HRmax 187", (hr, zone) => {
    expect(hrZone(hr, 187)).toBe(zone);
  });
});

describe("bands", () => {
  it("names PSI, heat and activity bands at their boundaries", () => {
    expect([2.99, 3, 5, 7, 9].map(psiBand)).toEqual(["none", "low", "moderate", "high", "very_high"]);
    expect([26.6, 26.7, 32.2, 39.4, 51.7].map(heatBand)).toEqual([
      null,
      "caution",
      "extreme_caution",
      "danger",
      "extreme_danger",
    ]);
    expect([44, 45, 100, 430].map(activityBand)).toEqual(["sedentary", "light", "moderate", "vigorous"]);
  });
});

describe("GPS fix quality", () => {
  it("derives accuracy from HDOP (x5 m, within 5-100 m)", () => {
    expect(gpsDerived({ lat: 12.9, lon: 77.5, gpsFresh: true, gpsHdop: 1.1 })).toEqual([true, true, 5.5]);
    expect(gpsDerived({ lat: 12.9, lon: 77.5, gpsFresh: true, gpsHdop: 0.8 })).toEqual([true, true, 5]);
    expect(gpsDerived({ lat: 12.9, lon: 77.5, gpsFresh: false })).toEqual([true, false, null]);
    expect(gpsDerived({ lat: 0, lon: 0, gpsFresh: true })).toEqual([false, false, null]);
  });
});
