import { describe, expect, it } from "vitest";
import { SessionAccumulator, buildInsights, buildKpis, percentile, trimpBand, type AnalyticsInput } from "./analytics";

const reading = (t: number, over: Partial<AnalyticsInput> = {}): AnalyticsInput => ({
  t,
  hr: 80,
  spo2: 98,
  co: 5,
  coSat: false,
  aq: 50,
  heatIndex: 25,
  psi: 0.5,
  activityMg: 70,
  stillS: 0,
  twaCo: 5,
  twaCov: 900,
  coreTempEst: 37.1,
  priority: 2,
  ...over,
});

describe("session analytics (backend.py minutes and sessions)", () => {
  it("attributes the time between readings to the earlier reading's bands, capped at 30 s", () => {
    const acc = new SessionAccumulator(0, 187);
    acc.add(reading(0, { hr: 175, co: 60, heatIndex: 41, spo2: 92, activityMg: 500, psi: 5.5 }), []);
    acc.add(reading(10), []);
    acc.add(reading(100), []); // 90 s gap: only 30 s counted, in the calm reading's bands
    const s = acc.summary();
    expect(s.zonesS[5]).toBe(10); // 175 bpm is 94 % of HRmax 187
    expect(s.zonesS[0]).toBe(30); // 80 bpm is 43 % of HRmax: below zone 1
    expect(s.co.sOver35).toBe(10);
    expect(s.co.doseppmMin).toBeCloseTo((60 * 10 + 5 * 30) / 60, 1);
    expect(s.heat.bandsS.danger).toBe(10);
    expect(s.spo2.sBelow94).toBe(10);
    expect(s.activity.bandsS.vigorous).toBe(10);
    expect(s.psi.bandsS.moderate).toBe(10);
  });

  it("computes the Edwards training load from minutes per zone", () => {
    const acc = new SessionAccumulator(0, 187);
    for (let t = 0; t <= 600; t += 5) acc.add(reading(t, { hr: 170 }), []); // zone 5 for 10 min
    const s = acc.summary();
    expect(s.zonesS[5]).toBe(600);
    expect(s.trimp).toBe(50);
    expect(trimpBand(s.trimp)).toBe("moderate");
    expect(trimpBand(49)).toBe("light");
    expect(trimpBand(301)).toBe("very hard");
  });

  it("closes one-minute summaries and estimates resting HR from sedentary minutes", () => {
    const acc = new SessionAccumulator(0, 187);
    for (let t = 0; t < 7 * 60; t += 5) acc.add(reading(t, { hr: 60 + (t % 60) / 10, activityMg: 20 }), []);
    acc.tick(7 * 60);
    const minutes = acc.minuteDocs();
    expect(minutes).toHaveLength(7);
    expect(minutes[0]).toMatchObject({ t: 0, hrMin: 60, zone: 0 });
    expect(acc.summary().hr.restEst).not.toBeNull();
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
  });

  it("counts falls, no-motion events and raised alerts", () => {
    const acc = new SessionAccumulator(0, 187);
    acc.add(reading(0), [
      { type: "FALL", event: "raised", priority: 0 },
      { type: "NO_MOTION", event: "raised", priority: 1 },
    ]);
    acc.add(reading(30), [{ type: "NO_MOTION", event: "changed", priority: 0 }]);
    acc.addEvents([{ type: "LINK", event: "raised", priority: 1 }]);
    expect(acc.summary().events).toEqual({ falls: 1, noMotion: 1, alertsP0: 2, alertsP1: 2 });
  });

  it("builds the dashboard's KPI tiles and insights", () => {
    const acc = new SessionAccumulator(0, 187);
    for (let t = 0; t <= 600; t += 5) {
      acc.add(reading(t, { hr: 172, co: t > 300 ? 250 : 20, heatIndex: 42, spo2: 89, psi: 7.5 }), []);
    }
    const clock = (t: number) => `T+${t}`;
    const tiles = buildKpis(acc.summary(), clock);
    expect(tiles.map((k) => k.label)).toEqual([
      "Duration",
      "Training load",
      "Avg / max HR",
      "Est. resting HR",
      "Peak PSI",
      "Time in heat danger",
      "CO dose",
      "Min SpO2",
      "Active minutes",
      "Falls / no-motion",
    ]);
    const byId = Object.fromEntries(tiles.map((k) => [k.id, k]));
    expect(byId.hr.sub).toBe("92% / 92% of HRmax 187");
    expect(byId.psi.status).toEqual({ level: "warning", text: "high" });
    expect(byId.co.status).toEqual({ level: "critical", text: "above 200 ppm" });
    expect(byId.spo2.status).toEqual({ level: "critical", text: "below 90%" });
    const insights = buildInsights(acc.summary(), clock);
    expect(insights[0]).toMatch(/^CO reached 250 ppm at T\+\d+, above the 200 ppm alert level$/);
    expect(insights.length).toBeLessThanOrEqual(6);
  });
});
