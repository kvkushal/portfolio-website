import { computeHeatIndex } from "./derived";
import { CO_CEILING_PPM, type ArmFields } from "./simulator";
import { TH } from "./thresholds";
import type { Reading, Severity } from "./types";

/**
 * Chest-strap behaviour between the simulated sensors and the gateway, from
 * firmware/chest_strap_v2/chest_strap_v2.ino: the arm-link timeout
 * (ARM_TIMEOUT_MS), the chest's own priority (lora_priority) and the TX
 * schedule (tx_due). The send intervals are the HALO report's: P0 every 1 s,
 * P1 every 2 s, P2 every 5 s, plus a packet at once when the priority rises.
 */

export const TX_INTERVAL_S: Record<Severity, number> = { 0: 1, 1: 2, 2: 5 };

const ARM_SENS_BME = 0x02;

/**
 * The priority the chest computes for the packet it is about to send (TX rate
 * only; mirrors the backend rules it can evaluate itself). While the MQ
 * heaters warm up, CO, CO saturation and the air index are left out.
 */
export function chestPriority(p: Reading, coCeilingPpm: number = CO_CEILING_PPM): Severity {
  const warming = (p.mqWarmupS ?? 0) > 0;
  const arm = p.armOk === true;
  const fall = arm && p.fall === true;
  const skin = arm && p.skin === true;
  const sat = !warming && p.coSat === true;
  const co = warming ? 0 : (p.co ?? 0);
  const aq = warming ? 0 : Math.round(p.aq ?? 0);
  const hr = arm ? Math.round(p.hr ?? 0) : 0;
  const spo2 = arm ? Math.round(p.spo2 ?? 0) : 0;
  const still = arm ? (p.stillS ?? 0) : 0;
  const bme = arm && ((p.armSensors ?? 0) & ARM_SENS_BME) !== 0 && p.temp !== undefined;
  const heat = bme ? computeHeatIndex(p.temp ?? 0, p.hum) : 0;

  if (
    fall ||
    co > TH.CO_CRITICAL_PPM ||
    (sat && (co >= TH.CO_CRITICAL_PPM || coCeilingPpm >= TH.CO_CRITICAL_PPM)) ||
    (spo2 > 0 && spo2 < TH.SPO2_CRITICAL) ||
    hr > TH.HR_CRITICAL ||
    (bme && heat >= TH.HEAT_EXTREME) ||
    (still >= TH.NO_MOTION_P0_S && (skin || fall))
  ) {
    return 0;
  }
  if (
    co > TH.CO_WARNING_PPM ||
    sat ||
    (spo2 > 0 && spo2 < TH.SPO2_WARNING) ||
    hr > TH.HR_HIGH ||
    (hr > 0 && hr < TH.HR_LOW) ||
    (bme && heat >= TH.HEAT_DANGER) ||
    (still >= TH.NO_MOTION_P1_S && (skin || fall)) ||
    !arm ||
    aq > TH.AQI_HAZARDOUS
  ) {
    return 1;
  }
  return 2;
}

const ARM_KEYS = [
  "hr",
  "spo2",
  "ppgQ",
  "skin",
  "ppgMotion",
  "activityMg",
  "stillS",
  "temp",
  "hum",
  "pressure",
  "bmeAlt",
  "accel",
  "fall",
] as const satisfies readonly (keyof ArmFields)[];

type ArmPart = Pick<Reading, (typeof ARM_KEYS)[number] | "armSensors">;

function takeArm(p: Reading): ArmPart {
  const out: ArmPart = {};
  for (const k of ARM_KEYS) {
    if (p[k] !== undefined) Object.assign(out, { [k]: p[k] });
  }
  out.armSensors = p.armSensors;
  return out;
}

export interface TxDecision {
  /** The chest transmits this tick. */
  send: boolean;
  priority: Severity;
}

/** One chest strap: the latest arm packet it holds and its LoRa TX state. */
export class Chest {
  private lastArm: ArmPart | null = null;
  private lastArmRxT: number | null = null;
  private lastTxT: number | null = null;
  private lastTxPri: Severity = 2;
  /** LoRa packet counter (uint16). */
  seq = 0;
  /** Priority of the latest packet built. */
  priority: Severity = 2;

  /**
   * Merge the arm strap into the chest's packet. `armHeard` is false while the
   * arm strap is silent: the chest keeps its last arm values for up to
   * ARM_TIMEOUT_S, then marks the arm offline and drops the arm fields.
   */
  mergeArm(p: Reading, now: number, armHeard: boolean): Reading {
    if (armHeard) {
      if (p.armOk !== false) {
        this.lastArm = takeArm(p);
        this.lastArmRxT = now;
      }
      return p;
    }
    const recent = this.lastArmRxT !== null && now - this.lastArmRxT < TH.ARM_TIMEOUT_S;
    const out: Reading = { ...p };
    for (const k of ARM_KEYS) delete out[k];
    if (recent && this.lastArm) {
      Object.assign(out, this.lastArm);
      out.armOk = true;
      return out;
    }
    delete out.armLossPct;
    out.armOk = false;
    out.armSensors = 0;
    out.fall = false;
    return out;
  }

  /** tx_due(): send when nothing was sent yet, the priority rose, or its interval has passed. */
  decide(p: Reading, now: number): TxDecision {
    const priority = chestPriority(p);
    this.priority = priority;
    const send =
      this.lastTxT === null || priority < this.lastTxPri || now - this.lastTxT >= TX_INTERVAL_S[priority];
    if (send) {
      this.lastTxT = now;
      this.lastTxPri = priority;
      this.seq = (this.seq + 1) % 65536;
    }
    return { send, priority };
  }
}
