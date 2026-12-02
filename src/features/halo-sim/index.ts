import type { HaloScenario } from "@/lib/actions";
import { SCENARIOS } from "./engine";

export { CommandCenter, type CommandCenterProps } from "./ui/CommandCenter";
export { useHaloSim, handlePageAction, SPEEDS, PREROLL_S, type HaloSimState, type Speed } from "./store";
export {
  SCENARIOS,
  SIM_SCENARIOS,
  RESPONDER_IDS,
  HaloSimEngine,
  ALERT_RULES,
  TH as HALO_THRESHOLDS,
  type ScenarioDef,
  type SimScenario,
  type ResponderId,
  type SimSnapshot,
} from "./engine";
export { SCENARIO_BUTTONS, SCENARIO_LABEL } from "./ui/scenarioLabels";

/** The page-action scenarios (src/lib/actions.ts HALO_SCENARIOS) and what each one replays. */
export const HALO_SCENARIO_LIST: readonly {
  name: HaloScenario;
  target: string | null;
  durationS: number;
  source: string;
}[] = (["calm", "fall", "co-leak", "heat-stress", "link-loss"] as const).map((name) => ({
  name,
  target: SCENARIOS[name].target,
  durationS: SCENARIOS[name].durationS,
  source: SCENARIOS[name].source,
}));
