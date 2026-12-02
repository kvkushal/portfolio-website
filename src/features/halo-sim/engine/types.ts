/**
 * Types for the HALO simulator and alert engine. Field names follow the
 * simulator's JSON payload and the backend's live/<id> record
 * (backend/simulator.py and backend.py in the Project-HALO repo), converted to
 * camelCase. Times are simulation seconds unless a name ends in Ms.
 */

/** Alert priority: 0 = P0 MAYDAY, 1 = P1 WARNING, 2 = P2 NOMINAL. */
export type Severity = 0 | 1 | 2;

export const ALERT_TYPES = [
  "FALL",
  "NO_MOTION",
  "CO",
  "CO_TWA",
  "AIR",
  "FIRE_SUSPECTED",
  "SPO2",
  "HR",
  "CORE_TEMP",
  "HEAT",
  "ARM_LINK",
  "ARM_IMU",
  "CO_SENSOR",
  "LINK",
] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export type AlertKind = "health" | "env" | "device" | "link";

export type AlertEventKind = "raised" | "changed" | "ongoing" | "cleared";

/** One reading as the simulated chest strap sends it (simulator.py payload). */
export interface Reading {
  id: string;
  seq: number;
  // Arm strap (absent while the arm strap is offline)
  hr?: number;
  spo2?: number;
  ppgQ?: number;
  skin?: boolean;
  ppgMotion?: boolean;
  activityMg?: number;
  stillS?: number;
  temp?: number;
  hum?: number;
  pressure?: number;
  bmeAlt?: number;
  /** Acceleration magnitude in g. */
  accel?: number;
  fall?: boolean;
  // Chest strap
  lat?: number;
  lon?: number;
  alt?: number;
  gpsFresh?: boolean;
  gpsUart?: boolean;
  gpsSats?: number;
  gpsHdop?: number;
  gpsAgeS?: number;
  co?: number;
  coRawMv?: number;
  coSat?: boolean;
  aq?: number;
  aqRawMv?: number;
  /** MQ7/MQ135 heater warm-up seconds left; above 0 means CO and AQ are not valid yet. */
  mqWarmupS?: number;
  armOk?: boolean;
  armLossPct?: number;
  rssi?: number;
  snr?: number;
  /** Arm sensor bitmask: IMU 1, BME280 2, MAX30102 4, battery 8. */
  armSensors?: number;
}

export interface SensorFlags {
  imu?: boolean;
  bme?: boolean;
  ppg?: boolean;
  armBatt?: boolean;
  chestBatt: boolean;
  gpsUart?: boolean;
}

export interface ActiveAlert {
  type: AlertType;
  kind: AlertKind;
  severity: Severity;
  reason: string;
  sinceT: number;
}

/** The backend's live/<id> record after one reading has been processed. */
export interface LiveRecord extends Omit<Reading, "armSensors" | "gpsUart" | "fall"> {
  /** Simulation time of the reading. */
  t: number;
  source: "simulator";
  priority: Severity;
  linkLost: boolean;
  /** Fall latch as the backend holds it (a silent arm cannot clear it). */
  fall: boolean;
  twaCo: number | null;
  twaPartial: boolean | null;
  heatIndex: number | null;
  coreTempEst: number | null;
  psi: number | null;
  gpsOk: boolean;
  gpsAccM: number | null;
  sensors: SensorFlags;
  activeAlerts: ActiveAlert[];
}

export interface AlertEvent {
  /** Unique, increasing. */
  id: number;
  t: number;
  responderId: string;
  type: AlertType;
  kind: AlertKind;
  priority: Severity;
  reason: string;
  event: AlertEventKind;
}

export const HAZARD_TYPES = ["CO", "AIR", "HEAT", "FIRE_SUSPECTED", "FALL", "NO_MOTION"] as const;
export type HazardType = (typeof HAZARD_TYPES)[number];

/** A map hazard: a reading taken by one responder at one place (backend hazards/). */
export interface Hazard {
  id: number;
  responderId: string;
  type: HazardType;
  severity: Severity;
  value: number | null;
  peak: number | null;
  lat: number;
  lon: number;
  accM: number;
  posStale: boolean;
  startT: number;
  lastT: number;
  active: boolean;
  /** CO only: the MQ7 saturated, so value and peak are lower bounds. */
  sat?: boolean;
}

/** One delivered reading, reduced to what the charts and the map trail need. */
export interface HistoryPoint {
  t: number;
  hr: number | null;
  spo2: number | null;
  core: number | null;
  psi: number | null;
  co: number | null;
  twa: number | null;
  aq: number | null;
  heat: number | null;
  temp: number | null;
  hum: number | null;
  act: number | null;
  still: number | null;
  accel: number | null;
  lat: number | null;
  lon: number | null;
  gpsOk: boolean;
  accM: number | null;
  coSat: boolean;
  priority: Severity;
}
