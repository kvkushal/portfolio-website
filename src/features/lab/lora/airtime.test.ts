import { describe, expect, it } from "vitest";
import {
  BANDWIDTHS_HZ,
  CODING_RATES,
  HALO_BINARY_BYTES,
  HALO_INTERVALS_MS,
  HALO_TEXT_BYTES,
  SPREADING_FACTORS,
  autoLdro,
  channelOccupancy,
  haloSettings,
  timeOnAir,
  type LoraSettings,
} from "./airtime";

const base: LoraSettings = {
  payloadBytes: 10,
  sf: 7,
  bandwidthHz: 125_000,
  codingRate: 1,
  preambleLength: 8,
  explicitHeader: true,
  crc: true,
  ldro: "auto",
};

/** lora_airtime_ms() from HALO's chest_strap_v2.ino, line for line. */
function firmwareAirtimeMs(payloadLen: number, sf: number, bwHz: number, crDen: number, preamble: number): number {
  const tsym = (2 ** sf / bwHz) * 1000;
  const de = tsym > 16 ? 1 : 0;
  let n = Math.ceil((8 * payloadLen - 4 * sf + 28 + 16) / (4 * (sf - 2 * de)));
  if (n < 0) n = 0;
  return (preamble + 4.25) * tsym + (8 + n * crDen) * tsym;
}

describe("timeOnAir", () => {
  it("gives 369.66 ms for the HALO packet (SF9, 125 kHz, CR 4/5, preamble 8, 62 B)", () => {
    const a = timeOnAir(haloSettings(HALO_BINARY_BYTES));
    expect(a.symbolMs).toBeCloseTo(4.096, 9);
    expect(a.ldro).toBe(false);
    expect(a.preambleSymbols).toBe(12.25);
    expect(a.preambleMs).toBeCloseTo(50.176, 9);
    expect(a.numerator).toBe(504);
    expect(a.denominator).toBe(36);
    expect(a.payloadSymbols).toBe(78);
    expect(a.payloadMs).toBeCloseTo(319.488, 9);
    expect(a.totalMs).toBeCloseTo(369.664, 9);
    expect(a.totalMs.toFixed(2)).toBe("369.66");
  });

  it("gives 963.58 ms for the 190-byte text packet at the same settings", () => {
    const a = timeOnAir(haloSettings(HALO_TEXT_BYTES));
    // ceil((1520 - 36 + 28 + 16) / 36) = 43 blocks, 8 + 43 * 5 = 223 symbols
    expect(a.payloadSymbols).toBe(223);
    expect(a.totalMs).toBeCloseTo(963.584, 9);
    expect(a.totalMs.toFixed(1)).toBe("963.6");
  });

  it("SF7, 125 kHz, 10 B: 28 payload symbols, 41.216 ms", () => {
    // Tsym = 128 / 125 kHz = 1.024 ms; ceil((80 - 28 + 28 + 16) / 28) = ceil(3.43) = 4
    const a = timeOnAir(base);
    expect(a.symbolMs).toBeCloseTo(1.024, 9);
    expect(a.payloadSymbols).toBe(28);
    expect(a.preambleMs).toBeCloseTo(12.544, 9);
    expect(a.totalMs).toBeCloseTo(41.216, 9);
  });

  it("SF12, 125 kHz, 51 B: low data rate optimisation turns on, 2465.792 ms", () => {
    // Tsym = 4096 / 125 kHz = 32.768 ms > 16 ms, so DE = 1
    // ceil((408 - 48 + 28 + 16) / (4 * (12 - 2))) = ceil(10.1) = 11 blocks, 8 + 55 = 63 symbols
    const a = timeOnAir({ ...base, sf: 12, payloadBytes: 51 });
    expect(a.ldroAuto).toBe(true);
    expect(a.ldro).toBe(true);
    expect(a.payloadSymbols).toBe(63);
    expect(a.preambleMs).toBeCloseTo(401.408, 9);
    expect(a.totalMs).toBeCloseTo(2465.792, 9);
  });

  it("lets low data rate optimisation be forced off", () => {
    // DE = 0: ceil(404 / 48) = ceil(8.42) = 9 blocks, 8 + 45 = 53 symbols
    const a = timeOnAir({ ...base, sf: 12, payloadBytes: 51, ldro: "off" });
    expect(a.ldroAuto).toBe(true);
    expect(a.ldro).toBe(false);
    expect(a.payloadSymbols).toBe(53);
    expect(a.totalMs).toBeCloseTo(2138.112, 9);
  });

  it("lets low data rate optimisation be forced on at a short symbol time", () => {
    // SF9 with DE = 1: ceil(504 / 28) = 18 blocks, 8 + 90 = 98 symbols
    const a = timeOnAir({ ...haloSettings(HALO_BINARY_BYTES), ldro: "on" });
    expect(a.ldroAuto).toBe(false);
    expect(a.payloadSymbols).toBe(98);
    expect(a.totalMs).toBeCloseTo(50.176 + 98 * 4.096, 9);
  });

  it("implicit header, CRC off, 1 B at SF7 / 500 kHz / CR 4/8 floors at 8 payload symbols", () => {
    // Tsym = 0.256 ms; numerator 8 - 28 + 28 - 20 = -12, so the max(..., 0) term is 0
    const a = timeOnAir({
      ...base,
      payloadBytes: 1,
      bandwidthHz: 500_000,
      codingRate: 4,
      preambleLength: 6,
      explicitHeader: false,
      crc: false,
    });
    expect(a.numerator).toBe(-12);
    expect(a.codewordBlocks).toBe(0);
    expect(a.payloadSymbols).toBe(8);
    expect(a.preambleMs).toBeCloseTo(2.624, 9);
    expect(a.totalMs).toBeCloseTo(4.672, 9);
  });

  it("coding rate 4/8 on the HALO packet: 8 + 14 * 8 = 120 payload symbols", () => {
    const a = timeOnAir({ ...haloSettings(HALO_BINARY_BYTES), codingRate: 4 });
    expect(a.payloadSymbols).toBe(120);
    expect(a.totalMs).toBeCloseTo(541.696, 9);
  });

  it("reports the raw bit rate", () => {
    // 9 * 4/5 bits per 4.096 ms symbol
    expect(timeOnAir(haloSettings(HALO_BINARY_BYTES)).bitRate).toBeCloseTo(1757.8125, 6);
  });

  it("clamps the payload to 1..255 bytes and the preamble to 6..65535", () => {
    expect(timeOnAir({ ...base, payloadBytes: 0 }).totalMs).toBe(timeOnAir({ ...base, payloadBytes: 1 }).totalMs);
    expect(timeOnAir({ ...base, payloadBytes: 300 }).totalMs).toBe(timeOnAir({ ...base, payloadBytes: 255 }).totalMs);
    expect(timeOnAir({ ...base, preambleLength: 2 }).preambleSymbols).toBe(10.25);
  });

  it("matches the firmware formula for every SF, bandwidth, coding rate and payload size", () => {
    for (const sf of SPREADING_FACTORS) {
      for (const bw of BANDWIDTHS_HZ) {
        for (const cr of CODING_RATES) {
          for (let pl = 1; pl <= 255; pl++) {
            const ours = timeOnAir({ ...base, sf, bandwidthHz: bw, codingRate: cr, payloadBytes: pl }).totalMs;
            expect(ours).toBeCloseTo(firmwareAirtimeMs(pl, sf, bw, cr + 4, 8), 9);
          }
        }
      }
    }
  });
});

describe("autoLdro", () => {
  it("turns on only when the symbol time is above 16 ms", () => {
    expect(autoLdro(10, 125_000)).toBe(false); // 8.192 ms
    expect(autoLdro(11, 125_000)).toBe(true); // 16.384 ms
    expect(autoLdro(12, 250_000)).toBe(true); // 16.384 ms
    expect(autoLdro(12, 500_000)).toBe(false); // 8.192 ms
  });
});

describe("channelOccupancy", () => {
  it("reproduces the HALO occupancy figures", () => {
    const binary = timeOnAir(haloSettings(HALO_BINARY_BYTES)).totalMs;
    const text = timeOnAir(haloSettings(HALO_TEXT_BYTES)).totalMs;
    expect((channelOccupancy(binary, HALO_INTERVALS_MS.P0) * 100).toFixed(1)).toBe("37.0");
    expect((channelOccupancy(text, HALO_INTERVALS_MS.P0) * 100).toFixed(1)).toBe("96.4");
    expect((channelOccupancy(binary, HALO_INTERVALS_MS.P1) * 100).toFixed(1)).toBe("18.5");
    expect((channelOccupancy(binary, HALO_INTERVALS_MS.P2) * 100).toFixed(1)).toBe("7.4");
  });

  it("is infinite for a zero interval", () => {
    expect(channelOccupancy(100, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});
