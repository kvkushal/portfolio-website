/**
 * Chip, the mascot and the face of the team radio.
 *
 * - <ChipDock /> is mounted once by the root providers.
 * - <Chip face="content" size={132} /> draws a still Chip; pass
 *   brain={useChipBrain()} for a live one that shares the dock's state.
 * - Radio: set chipState "thinking" while waiting, then call chipSpeak(text)
 *   with each streamed chunk. Chip goes back to idle (or attentive while the
 *   radio is open) once the mouth shapes have played; chipStopSpeaking() cuts
 *   it short.
 * - Phones: requestChipMotion() from a tap handler turns on motion-based fall
 *   detection on iOS (Android needs no prompt).
 */
export { ChipDock } from "./ChipDock";
export { Chip, type ChipProps } from "./Chip";
export {
  useChipBrain,
  chipSpeak,
  chipStopSpeaking,
  chipCommand,
  requestChipMotion,
  type ChipBrain,
  type ChipBrainOptions,
} from "./useChipBrain";
export { textToVisemes, visemeDuration, type VisemeCue, type VisemeOptions } from "./visemes";
export { FACE_NAMES, VISEMES, type FaceName, type Viseme } from "./faces";
export type { ChipCommand, FallSide } from "./engine";
// The pure three-stage detector, for tools that want the same logic (the lab).
export {
  createFallDetector,
  createDeviceMeter,
  createPointerMeter,
  FALL_DEFAULTS,
  DEVICE_DEFAULTS,
  type FallDetector,
  type FallEvent,
  type FallInput,
  type FallSnapshot,
  type DeviceReading,
  type PointerReading,
} from "./fall";
