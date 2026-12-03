import { describe, expect, it } from "vitest";
import { AIRTIME, CHANNEL_BUSY, HOP_LABELS } from "../journey";

/** Semtech LoRa time on air (SX1276/78 datasheet), in ms. */
function loraTimeOnAir({ sf, bwHz, cr, preamble, payload, explicitHeader, crc, lowDataRateOptimize }: {
  sf: number;
  bwHz: number;
  cr: number;
  preamble: number;
  payload: number;
  explicitHeader: boolean;
  crc: boolean;
  lowDataRateOptimize: boolean;
}): number {
  const tSym = (2 ** sf / bwHz) * 1000;
  const tPreamble = (preamble + 4.25) * tSym;
  const ih = explicitHeader ? 0 : 1;
  const de = lowDataRateOptimize ? 1 : 0;
  const n = 8 + Math.max(Math.ceil((8 * payload - 4 * sf + 28 + 16 * (crc ? 1 : 0) - 20 * ih) / (4 * (sf - 2 * de))) * (cr + 4), 0);
  return tPreamble + n * tSym;
}

describe("packet journey facts (docs/CONTENT-SOURCES.md, HALO)", () => {
  it("shows the poster's airtime and channel numbers", () => {
    expect(AIRTIME.rows.map((r) => r.display)).toEqual(["963.6", "369.7"]);
    expect(CHANNEL_BUSY.rows.map((r) => r.display)).toEqual(["96.4", "37.0"]);
  });

  it("matches the Semtech time-on-air formula for the 62-byte binary packet", () => {
    const ms = loraTimeOnAir({ sf: 9, bwHz: 125_000, cr: 1, preamble: 8, payload: 62, explicitHeader: true, crc: true, lowDataRateOptimize: false });
    expect(ms).toBeCloseTo(369.66, 2);
    expect(Number(AIRTIME.rows[1].display)).toBeCloseTo(ms, 0);
  });

  it("labels each hop with the documented link settings", () => {
    expect(`${HOP_LABELS.espnow.title} · ${HOP_LABELS.espnow.detail}`).toBe("ESP-NOW · 60 B · every 1 s");
    expect(`${HOP_LABELS.lora.title} · ${HOP_LABELS.lora.detail}`).toBe("LoRa 433 MHz · SF9 · 62 B");
    // No laptop on the bench: the hand-off goes from the gateway straight to the command center.
    expect(Object.keys(HOP_LABELS)).toEqual(["espnow", "lora", "handoff"]);
    expect(`${HOP_LABELS.handoff.title} · ${HOP_LABELS.handoff.detail}`).toBe("To the command center · FastAPI backend · Firebase");
  });
});
