import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSite } from "@/lib/store";
import { attachInstance, handlePageAction, isClockRunning, useHaloSim } from "./store";

describe("useHaloSim store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSite.setState({ alerts: [] });
    useHaloSim.getState().reset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with three calm, pre-rolled responders", () => {
    const snap = useHaloSim.getState().snapshot;
    expect(snap?.responders.map((r) => r.id)).toEqual(["HALO-01", "HALO-02", "HALO-03"]);
    expect(snap?.t).toBe(240);
    expect(snap?.responders.every((r) => r.live?.priority === 2)).toBe(true);
    expect(useHaloSim.getState().clockBaseMs).not.toBeNull();
  });

  it("runs the clock only while started and an instance is active", () => {
    const detach = attachInstance(true, false);
    expect(useHaloSim.getState().running).toBe(true);
    expect(isClockRunning()).toBe(true);
    const t0 = useHaloSim.getState().snapshot?.t ?? 0;
    vi.advanceTimersByTime(2000); // 2 s at the default 4x speed
    expect((useHaloSim.getState().snapshot?.t ?? 0) - t0).toBeGreaterThanOrEqual(7);

    useHaloSim.getState().stop();
    expect(isClockRunning()).toBe(false);
    const paused = useHaloSim.getState().snapshot?.t;
    vi.advanceTimersByTime(2000);
    expect(useHaloSim.getState().snapshot?.t).toBe(paused);

    useHaloSim.getState().start();
    expect(isClockRunning()).toBe(true);
    detach();
    expect(isClockRunning()).toBe(false);
  });

  it("injects a scenario, selects its responder and resets to calm", () => {
    useHaloSim.getState().inject("fall");
    expect(useHaloSim.getState().selectedId).toBe("HALO-02");
    useHaloSim.getState().skip(70);
    const halo02 = useHaloSim.getState().snapshot?.responders.find((r) => r.id === "HALO-02");
    expect(halo02?.live?.priority).toBe(0);
    expect(halo02?.live?.fall).toBe(true);

    useHaloSim.getState().reset();
    const snap = useHaloSim.getState().snapshot;
    expect(snap?.t).toBe(240);
    expect(snap?.alertLog).toEqual([]);
    expect(useHaloSim.getState().selectedId).toBeNull();
  });

  it("handles startHaloScenario from the page-action bus, once per action", () => {
    const action = { type: "startHaloScenario", scenario: "heat-stress" } as const;
    handlePageAction(action);
    expect(useHaloSim.getState().snapshot?.scenarios.map((s) => s.name)).toEqual(["heat-stress"]);
    const startT = useHaloSim.getState().snapshot?.scenarios[0].startT;
    useHaloSim.getState().skip(10);
    handlePageAction(action); // the same dispatch seen twice
    expect(useHaloSim.getState().snapshot?.scenarios[0].startT).toBe(startT);
    handlePageAction({ type: "openResume" });
    expect(useHaloSim.getState().snapshot?.scenarios).toHaveLength(1);
  });

  it("keeps the clock stopped while every mounted instance is inactive", () => {
    const idle = attachInstance(false, false);
    expect(isClockRunning()).toBe(false);
    const t0 = useHaloSim.getState().snapshot?.t;
    vi.advanceTimersByTime(3000);
    expect(useHaloSim.getState().snapshot?.t).toBe(t0);
    idle();
  });

  it("raises one site P0 toast per new MAYDAY while an instance asks for them", () => {
    const quiet = attachInstance(true, false);
    useHaloSim.getState().inject("fall");
    useHaloSim.getState().skip(5);
    expect(useSite.getState().alerts).toEqual([]);
    quiet();

    const loud = attachInstance(true, true);
    useHaloSim.getState().reset();
    useHaloSim.getState().inject("fall");
    useHaloSim.getState().skip(65);
    const alerts = useSite.getState().alerts;
    expect(alerts.map((a) => a.title)).toEqual(["HALO-02 MAYDAY: Fall", "HALO-02 MAYDAY: No motion"]);
    expect(alerts.every((a) => a.level === "P0")).toBe(true);
    expect(alerts[0].detail).toMatch(/Simulated in your browser/);
    loud();
  });
});
