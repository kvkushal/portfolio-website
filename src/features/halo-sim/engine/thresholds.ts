import type { AlertKind, AlertType } from "./types";

/**
 * HALO alert thresholds. Values are the "Alert rules" table in
 * the Project-HALO README and the
 * THRESHOLDS block of backend.py. Comparisons are the backend's: CO, HR,
 * core temperature and the air index use ">", SpO2 and low HR use "<",
 * heat index and no-motion use ">=".
 */
export const TH = {
  CO_WARNING_PPM: 35, // NIOSH 8-h REL
  CO_CRITICAL_PPM: 200, // NIOSH ceiling
  CO_TWA_LIMIT: 35, // 15-min time-weighted average
  TWA_ALERT_MIN_COVERAGE_S: 300, // the TWA alert needs 5 min of samples
  SPO2_CRITICAL: 90,
  SPO2_WARNING: 94,
  HR_CRITICAL: 170,
  HR_HIGH: 150,
  HR_LOW: 40,
  CORE_CRITICAL: 39.5, // estimated core temperature, °C
  CORE_WARNING: 38.5,
  HEAT_EXTREME: 51.7, // NWS heat index "extreme danger", °C
  HEAT_DANGER: 39.4, // NWS heat index "danger", °C
  HEAT_EXTREME_CAUTION: 32.2,
  HEAT_CAUTION: 26.7,
  AQI_HAZARDOUS: 300, // MQ135 relative index (0-500)
  AQI_POOR: 200, // the index part of the possible-fire rule
  NO_MOTION_P0_S: 60,
  NO_MOTION_P1_S: 30,
  /** The chest marks the arm strap offline after this long without an arm packet. */
  ARM_TIMEOUT_S: 4,
  /** The backend raises LINK after this long without data. */
  LINK_LOST_S: 20,
  /** MQ7/MQ135 alerts are held this long after the chest powers on. */
  MQ_WARMUP_S: 180,
} as const;

/** Display-only bands from the dashboard (lib/thresholds.js); they raise no alert. */
export const DISPLAY_BANDS = {
  CO_PEL_PPM: 50, // OSHA PEL, shown orange between P1 and P0
  AQ_MODERATE: 100,
  ACT_LIGHT_MG: 45, // ENMO cut-points (Hildebrand et al.)
  ACT_MODERATE_MG: 100,
  ACT_VIGOROUS_MG: 430,
} as const;

/** Alert engine timing (backend.py ALERT ENGINE CONFIG). */
export const ALERT_TIMING = {
  /** An active alert is re-logged as "ongoing" this often. */
  REPEAT_S: 120,
  /** A condition must stay false (or weaker) this long before a clear or downgrade. */
  CLEAR_HOLD_S: 10,
  /** The link watchdog runs this often. */
  WATCHDOG_S: 5,
  /** LINK stops being re-logged as "ongoing" after this long without data. */
  LINK_ONGOING_MAX_S: 600,
} as const;

/** FALL and LINK clear at once, with no hold. */
export const CLEAR_HOLD_OVERRIDE: Partial<Record<AlertType, number>> = { FALL: 0, LINK: 0 };

export const ALERT_KIND: Record<AlertType, AlertKind> = {
  FALL: "health",
  NO_MOTION: "health",
  CO: "env",
  CO_TWA: "env",
  AIR: "env",
  FIRE_SUSPECTED: "env",
  SPO2: "health",
  HR: "health",
  CORE_TEMP: "health",
  HEAT: "env",
  ARM_LINK: "device",
  ARM_IMU: "device",
  CO_SENSOR: "device",
  LINK: "link",
};

/** Dashboard labels (lib/alerts.js ALERT_META). */
export const ALERT_LABEL: Record<AlertType, string> = {
  FALL: "Fall",
  NO_MOTION: "No motion",
  CO: "Carbon monoxide",
  CO_TWA: "CO 15-min TWA",
  AIR: "Air quality",
  FIRE_SUSPECTED: "Possible fire/smoke",
  SPO2: "SpO₂",
  HR: "Heart rate",
  CORE_TEMP: "Core temp (est.)",
  HEAT: "Heat",
  ARM_LINK: "Arm strap link",
  ARM_IMU: "Arm motion sensor",
  CO_SENSOR: "CO sensor",
  LINK: "Link lost",
};

export interface AlertRule {
  /** Engine alert types this row covers. */
  types: readonly AlertType[];
  alert: string;
  p1: string | null;
  p0: string | null;
  basis: string | null;
}

/** The README "Alert rules" table, row for row. */
export const ALERT_RULES: readonly AlertRule[] = [
  { types: ["FALL"], alert: "Fall", p1: null, p0: "confirmed fall", basis: "arm strap" },
  {
    types: ["NO_MOTION"],
    alert: "No motion (worn)",
    p1: "30 s",
    p0: "60 s",
    basis: "design choice (NFPA 1982 PASS devices alarm at about 30 s)",
  },
  { types: ["CO"], alert: "CO", p1: "> 35 ppm", p0: "> 200 ppm", basis: "NIOSH REL (8 h) / NIOSH ceiling" },
  { types: ["CO_TWA"], alert: "CO 15-min average", p1: "> 35 ppm", p0: null, basis: "project rule" },
  {
    types: ["AIR"],
    alert: "Air quality (MQ135 index)",
    p1: "> 300",
    p0: null,
    basis: "relative index, not a calibrated AQI",
  },
  {
    types: ["FIRE_SUSPECTED"],
    alert: "Possible fire/smoke",
    p1: "heat index ≥ 39.4 °C and (index > 200 or CO > 35 ppm)",
    p0: null,
    basis: "project rule",
  },
  { types: ["SPO2"], alert: "SpO₂", p1: "< 94 %", p0: "< 90 %", basis: "clinical cut-offs" },
  { types: ["HR"], alert: "Heart rate", p1: "> 150 or < 40 bpm", p0: "> 170 bpm", basis: "design choice" },
  {
    types: ["CORE_TEMP"],
    alert: "Core temperature (estimated from HR)",
    p1: "> 38.5 °C",
    p0: "> 39.5 °C",
    basis: "ACGIH heat-stress limit",
  },
  { types: ["HEAT"], alert: "Heat index", p1: "≥ 39.4 °C", p0: "≥ 51.7 °C", basis: "NWS \"danger\" / \"extreme danger\"" },
  { types: ["ARM_LINK"], alert: "Arm strap offline", p1: "arm silent 4 s", p0: null, basis: null },
  { types: ["LINK"], alert: "Link lost", p1: "no data 20 s", p0: "if the last state was P0", basis: null },
];
