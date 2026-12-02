// Public surface of the home workstream. Safe to import from server and client code.
export { HomeChapters } from "./HomeChapters";
export { TimingScreen } from "./TimingScreen";
export { BootSequence, useBootDecision, isBootRunning, type BootDecision } from "./BootSequence";
export { BOOT_LOG, BOOT_FADE_AT, BOOT_FADE_MS, type BootLine } from "./boot-log";
export { FULL_SECTION_VH, SCENE_STILLS, TOWER_WIDTH, type SceneStills } from "./layout";
export { readRail, pinnedRange, REFERENCE_LINE, type RailReading, type RailSpan } from "./rail";
export { useHomeRailActive } from "./railStore";
export { homeMetrics, type HomeMetric } from "./homeMetrics";
