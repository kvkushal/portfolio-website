// Page and tools.
export { Lab } from "./Lab";
export { AirtimeCalculator } from "./lora/AirtimeCalculator";
export { PpgPlayground } from "./ppg/PpgPlayground";
export { FallDetectorTool } from "./fall/FallDetector";
export { FoldingSlot } from "./folding/FoldingSlot";

// Pure modules (no DOM), ported from HALO's firmware and unit-tested.
export {
  HALO_BINARY_BYTES,
  HALO_INTERVALS_MS,
  HALO_RADIO,
  HALO_TEXT_BYTES,
  autoLdro,
  channelOccupancy,
  haloSettings,
  symbolTimeMs,
  timeOnAir,
  type Airtime,
  type LoraSettings,
} from "./lora/airtime";
export { PPG, PpgPipeline, bandPassGain, type BeatEvent, type BeatVerdict, type SecondReport } from "./ppg/pipeline";
export { PpgSynth, type PpgSample, type PpgSynthParams } from "./ppg/synth";
export {
  FALL,
  FallDetector,
  GRAVITY,
  MotionTracker,
  type Evidence,
  type FallEvent,
  type FallSnapshot,
} from "./fall/detector";
export { buildScenario, type ImuSample, type Scenario, type ScenarioId } from "./fall/scenarios";
