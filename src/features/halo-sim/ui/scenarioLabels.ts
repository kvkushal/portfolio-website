import type { SimScenario } from "../engine";

/** Short names for badges and the alert log. */
export const SCENARIO_LABEL: Record<SimScenario, string> = {
  calm: "Calm",
  fall: "Fall",
  "co-leak": "CO leak",
  "heat-stress": "Heat stress",
  "link-loss": "Link loss",
  "arm-dropout": "Arm strap dropout",
};

/** Scenario strip buttons, in order. */
export const SCENARIO_BUTTONS: readonly { name: Exclude<SimScenario, "calm" | "arm-dropout">; label: string; hint: string }[] = [
  { name: "fall", label: "Trigger fall", hint: "HALO-02 falls and lies still for 75 s, then gets up" },
  { name: "co-leak", label: "CO leak", hint: "HALO-01 walks through CO rising from 40 to 260 ppm" },
  { name: "heat-stress", label: "Heat stress", hint: "HALO-03 works hard indoors as the heat index climbs" },
  { name: "link-loss", label: "Link loss", hint: "Nothing from HALO-01 reaches the gateway for 35 s" },
];
