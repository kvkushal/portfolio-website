/**
 * LoRa time on air, from the Semtech SX1276/77/78 datasheet (section 4.1.1.7):
 *
 *   Tsym      = 2^SF / BW
 *   Tpreamble = (nPreamble + 4.25) * Tsym
 *   nPayload  = 8 + max(ceil((8PL - 4SF + 28 + 16CRC - 20IH) / (4(SF - 2DE))) * (CR + 4), 0)
 *   Tpacket   = Tpreamble + nPayload * Tsym
 *
 * PL is the payload in bytes, CR is 1..4 for coding rates 4/5..4/8, IH is 1 for
 * an implicit header, DE is 1 when low data rate optimisation is on. HALO's
 * chest strap computes the same thing in lora_airtime_ms() (chest_strap_v2.ino),
 * with an explicit header and CRC fixed on.
 */

export const SPREADING_FACTORS = [7, 8, 9, 10, 11, 12] as const;
export type SpreadingFactor = (typeof SPREADING_FACTORS)[number];

export const BANDWIDTHS_HZ = [125_000, 250_000, 500_000] as const;
export type BandwidthHz = (typeof BANDWIDTHS_HZ)[number];

/** CR in the coding rate 4/(4 + CR). */
export const CODING_RATES = [1, 2, 3, 4] as const;
export type CodingRate = (typeof CODING_RATES)[number];

export type LdroSetting = "auto" | "on" | "off";

export interface LoraSettings {
  payloadBytes: number;
  sf: SpreadingFactor;
  bandwidthHz: BandwidthHz;
  codingRate: CodingRate;
  /** Programmed preamble length in symbols (the modem adds 4.25). */
  preambleLength: number;
  explicitHeader: boolean;
  crc: boolean;
  ldro: LdroSetting;
}

export interface Airtime {
  symbolMs: number;
  /** Low data rate optimisation as used in the formula. */
  ldro: boolean;
  /** What the automatic rule would pick (symbol time above 16 ms). */
  ldroAuto: boolean;
  /** Preamble length plus the 4.25 symbols the modem adds. */
  preambleSymbols: number;
  preambleMs: number;
  /** The ceil(...) term before it is multiplied by (CR + 4). */
  codewordBlocks: number;
  /** Numerator and denominator inside the ceil, for showing the working. */
  numerator: number;
  denominator: number;
  payloadSymbols: number;
  payloadMs: number;
  totalMs: number;
  /** Raw bit rate SF * 4/(4 + CR) / Tsym, in bit/s. */
  bitRate: number;
}

/** The LoRa library turns low data rate optimisation on above this symbol time. */
export const LDRO_SYMBOL_MS = 16;
export const MIN_PAYLOAD_BYTES = 1;
export const MAX_PAYLOAD_BYTES = 255;
/** SX127x preamble register range. */
export const MIN_PREAMBLE = 6;
export const MAX_PREAMBLE = 65_535;

export function symbolTimeMs(sf: SpreadingFactor, bandwidthHz: BandwidthHz): number {
  return (2 ** sf / bandwidthHz) * 1000;
}

export function autoLdro(sf: SpreadingFactor, bandwidthHz: BandwidthHz): boolean {
  return symbolTimeMs(sf, bandwidthHz) > LDRO_SYMBOL_MS;
}

function clampInt(x: number, lo: number, hi: number): number {
  if (!Number.isFinite(x)) return lo;
  return Math.min(hi, Math.max(lo, Math.round(x)));
}

export function timeOnAir(settings: LoraSettings): Airtime {
  const { sf, bandwidthHz, codingRate, explicitHeader, crc } = settings;
  const payloadBytes = clampInt(settings.payloadBytes, MIN_PAYLOAD_BYTES, MAX_PAYLOAD_BYTES);
  const preambleLength = clampInt(settings.preambleLength, MIN_PREAMBLE, MAX_PREAMBLE);

  const symbolMs = symbolTimeMs(sf, bandwidthHz);
  const ldroAuto = symbolMs > LDRO_SYMBOL_MS;
  const ldro = settings.ldro === "auto" ? ldroAuto : settings.ldro === "on";
  const de = ldro ? 1 : 0;
  const ih = explicitHeader ? 0 : 1;

  const preambleSymbols = preambleLength + 4.25;
  const numerator = 8 * payloadBytes - 4 * sf + 28 + 16 * (crc ? 1 : 0) - 20 * ih;
  const denominator = 4 * (sf - 2 * de);
  const codewordBlocks = Math.max(Math.ceil(numerator / denominator), 0);
  const payloadSymbols = 8 + codewordBlocks * (codingRate + 4);

  const preambleMs = preambleSymbols * symbolMs;
  const payloadMs = payloadSymbols * symbolMs;

  return {
    symbolMs,
    ldro,
    ldroAuto,
    preambleSymbols,
    preambleMs,
    codewordBlocks,
    numerator,
    denominator,
    payloadSymbols,
    payloadMs,
    totalMs: preambleMs + payloadMs,
    bitRate: (sf * (4 / (4 + codingRate))) / (symbolMs / 1000),
  };
}

/** Share of time the channel is busy when one packet goes out every intervalMs. */
export function channelOccupancy(airtimeMs: number, intervalMs: number): number {
  if (!(intervalMs > 0)) return Number.POSITIVE_INFINITY;
  return airtimeMs / intervalMs;
}

/** HALO chest strap radio: RA-02 (SX1278), 433 MHz, SF9, 125 kHz, CR 4/5, preamble 8, CRC on. */
export const HALO_RADIO = {
  sf: 9,
  bandwidthHz: 125_000,
  codingRate: 1,
  preambleLength: 8,
  explicitHeader: true,
  crc: true,
  ldro: "auto",
} as const satisfies Omit<LoraSettings, "payloadBytes">;

/** v2 binary packet (lora_packet_t). */
export const HALO_BINARY_BYTES = 62;
/** The earlier text packet, about 190 bytes (HALO capstone report, ablation table). */
export const HALO_TEXT_BYTES = 190;

/** Chest strap send intervals per priority (HALO report and poster). */
export const HALO_INTERVALS_MS = { P0: 1000, P1: 2000, P2: 5000 } as const;

export function haloSettings(payloadBytes: number): LoraSettings {
  return { ...HALO_RADIO, payloadBytes };
}

export function sameRadio(a: LoraSettings, b: Omit<LoraSettings, "payloadBytes">): boolean {
  return (
    a.sf === b.sf &&
    a.bandwidthHz === b.bandwidthHz &&
    a.codingRate === b.codingRate &&
    a.preambleLength === b.preambleLength &&
    a.explicitHeader === b.explicitHeader &&
    a.crc === b.crc &&
    a.ldro === b.ldro
  );
}
