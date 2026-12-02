"use client";

import type { ActiveScenario } from "../engine";
import { SPEEDS, useHaloSim, type Speed } from "../store";
import { fmtMinSec } from "./format";
import { Icon } from "./icons";
import { SCENARIO_BUTTONS } from "./scenarioLabels";

/** Buttons that trigger the simulator's scenarios, reset it, and set its speed. */
export function ScenarioStrip({ scenarios, now }: { scenarios: readonly ActiveScenario[]; now: number }) {
  const inject = useHaloSim((s) => s.inject);
  const reset = useHaloSim((s) => s.reset);
  const start = useHaloSim((s) => s.start);
  const stop = useHaloSim((s) => s.stop);
  const setSpeed = useHaloSim((s) => s.setSpeed);
  const speed = useHaloSim((s) => s.speed);
  const running = useHaloSim((s) => s.running);

  return (
    <div className="hc-scenarios" role="group" aria-label="Simulation controls">
      <span className="hc-scenarios-label">Scenarios</span>
      {SCENARIO_BUTTONS.map((b) => {
        const run = scenarios.find((s) => s.name === b.name);
        return (
          <button
            key={b.name}
            type="button"
            className="hc-btn hc-scn"
            data-running={run ? "true" : undefined}
            title={b.hint}
            aria-label={run ? `${b.label}, running, ${fmtMinSec(Math.max(0, run.endT - now))} left. Restart` : b.label}
            onClick={() => inject(b.name)}
          >
            {b.label}
            {run ? <span className="hc-scn-time">{fmtMinSec(Math.max(0, run.endT - now))}</span> : null}
          </button>
        );
      })}
      <button type="button" className="hc-btn" onClick={reset} title="Restart the simulation with three calm responders">
        <Icon name="rotateCcw" size={14} />
        Reset
      </button>
      <span className="hc-sep" aria-hidden="true" />
      <div className="hc-seg" role="group" aria-label="Simulation speed">
        {SPEEDS.map((v: Speed) => (
          <button key={v} type="button" aria-pressed={speed === v} onClick={() => setSpeed(v)} aria-label={`${v} times real time`}>
            {v}×
          </button>
        ))}
      </div>
      <button
        type="button"
        className="hc-btn"
        onClick={running ? stop : start}
        aria-label={running ? "Pause the simulation" : "Resume the simulation"}
      >
        <Icon name={running ? "pause" : "play"} size={14} />
        {running ? "Pause" : "Resume"}
      </button>
    </div>
  );
}
