/**
 * Every modelled HALO part, keyed by the `halo_part` id stored in the glTF
 * extras of public/models/halo.glb (built by blender/build_halo.py).
 *
 * Roles come from docs/CONTENT-SOURCES.md (HALO-POSTER, HALO-REPORT,
 * HALO-README) and the poster's system architecture figure
 * (assets-src/halo/reference/system_architecture.png). Cell voltages are
 * printed on the cells in assets-src/halo/photos.
 */

export type HaloNodeKey = "arm" | "chest" | "gateway";

export interface HaloPart {
  id: string;
  label: string;
  role: string;
  node: HaloNodeKey;
}

export interface HaloPartMeta extends HaloPart {
  /** Shown as a callout when the node explodes. */
  callout: boolean;
  /**
   * Callouts with a higher rank give way first when a node's labels cannot
   * all fit around it (labelLayout.ts). The power-support boards are 1.
   */
  rank?: number;
}

export const HALO_NODE_LABELS: Record<HaloNodeKey, string> = {
  arm: "Arm strap",
  chest: "Chest strap",
  gateway: "LoRa gateway",
};

export const HALO_PART_META: HaloPartMeta[] = [
  { id: "arm-esp32", node: "arm", label: "ESP32 WROOM-32", role: "arm controller, sends over ESP-NOW", callout: true },
  { id: "arm-max30102", node: "arm", label: "MAX30102", role: "heart rate and SpO2", callout: true },
  { id: "arm-mpu6050", node: "arm", label: "MPU6050", role: "motion and falls", callout: true },
  { id: "arm-bme280", node: "arm", label: "BME280", role: "temperature, humidity, pressure", callout: true },
  { id: "arm-cell", node: "arm", label: "LiPo cell", role: "3.7 V, 800 mAh", callout: true },
  { id: "arm-tp4056", node: "arm", label: "TP4056", role: "charger and protection", callout: true, rank: 1 },
  { id: "arm-mt3608", node: "arm", label: "MT3608", role: "boost to 5 V", callout: true, rank: 1 },
  { id: "arm-switch", node: "arm", label: "Rocker switch", role: "power", callout: false },
  { id: "arm-board", node: "arm", label: "Perf board", role: "hand-wired, 2.54 mm pitch", callout: false },

  { id: "chest-esp32", node: "chest", label: "ESP32 WROOM-32", role: "checks priority every 250 ms", callout: true },
  { id: "chest-mq7", node: "chest", label: "MQ7", role: "carbon monoxide", callout: true },
  { id: "chest-mq135", node: "chest", label: "MQ135", role: "relative air-quality index", callout: true },
  { id: "chest-gps", node: "chest", label: "NEO-6M", role: "GPS position", callout: true },
  { id: "chest-patch", node: "chest", label: "Patch antenna", role: "GPS", callout: false },
  { id: "chest-ra02", node: "chest", label: "RA-02", role: "LoRa radio, 433 MHz", callout: true },
  { id: "chest-antenna", node: "chest", label: "SMA antenna", role: "433 MHz", callout: true },
  { id: "chest-cell", node: "chest", label: "18650 cell", role: "3.7 V, 2000 mAh", callout: true },
  { id: "chest-tp4056", node: "chest", label: "TP4056", role: "charger", callout: true, rank: 1 },
  { id: "chest-mt3608", node: "chest", label: "MT3608", role: "5 V boost", callout: true, rank: 1 },
  { id: "chest-switch", node: "chest", label: "Rocker switch", role: "power", callout: false },
  { id: "chest-board", node: "chest", label: "Perf board", role: "hand-wired, 2.54 mm pitch", callout: false },

  { id: "gateway-esp32", node: "gateway", label: "ESP32", role: "decodes each packet to one text line", callout: true },
  { id: "gateway-ra02", node: "gateway", label: "RA-02", role: "LoRa receiver, CRC checked", callout: true },
  { id: "gateway-antenna", node: "gateway", label: "Helical antenna", role: "433 MHz", callout: true },
  { id: "gateway-usb", node: "gateway", label: "USB cable", role: "5 V from the power bank", callout: true },
  { id: "gateway-breadboard", node: "gateway", label: "Breadboard", role: "two strips side by side", callout: false },
];

export const HALO_PARTS: HaloPart[] = HALO_PART_META.map(({ id, label, role, node }) => ({ id, label, role, node }));

const byId = new Map(HALO_PART_META.map((p) => [p.id, p]));

export function haloPart(id: string): HaloPartMeta | undefined {
  return byId.get(id);
}
