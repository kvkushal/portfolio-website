/**
 * The boot overlay's serial log. The first block is the ESP32 ROM bootloader
 * output every ESP32-WROOM-32 prints at power-on (Arduino core 2.x layout);
 * the second block is what HALO's chest strap firmware prints in setup()
 * (firmware/chest_strap_v2/chest_strap_v2.ino in the Project-HALO repo), with
 * its constants filled in: unit HALO-01, ESP-NOW channel 1, arm packet v2 of
 * 60 bytes, a 62-byte LoRa packet at 369.7 ms on air, SF9, 125 kHz, CR 4/5,
 * preamble 8, 433 MHz, 17 dBm. The check marks the firmware prints are left
 * out. `at` is when the line appears, in ms after first paint.
 */

export type BootTone = "rom" | "fw" | "ok" | "banner";

export interface BootLine {
  at: number;
  text: string;
  tone: BootTone;
}

export const BOOT_LOG: readonly BootLine[] = [
  { at: 0, text: "ets Jun  8 2016 00:22:57", tone: "rom" },
  { at: 50, text: "rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)", tone: "rom" },
  { at: 80, text: "configsip: 0, SPIWP:0xee", tone: "rom" },
  { at: 100, text: "clk_drv:0x00,q_drv:0x00,d_drv:0x00,cs0_drv:0x00,hd_drv:0x00,wp_drv:0x00", tone: "rom" },
  { at: 120, text: "mode:DIO, clock div:1", tone: "rom" },
  { at: 145, text: "load:0x3fff0030,len:1344", tone: "rom" },
  { at: 170, text: "load:0x40078000,len:13964", tone: "rom" },
  { at: 195, text: "load:0x40080400,len:3600", tone: "rom" },
  { at: 220, text: "entry 0x400805f0", tone: "rom" },
  { at: 380, text: "=== CHEST STRAP STARTING (HALO-01, Session 4) ===", tone: "banner" },
  { at: 440, text: "CPU 80 MHz (set to 80 MHz to save power; WiFi needs >= 80)", tone: "fw" },
  { at: 510, text: "ESP-NOW receiver ready on channel 1: arm packet v2, 60 bytes, unit 1, any sender", tone: "fw" },
  { at: 580, text: "GPS NEO6M on UART2 (RX 16, TX 17) at 9600 baud", tone: "fw" },
  { at: 660, text: "LoRa: 62-byte packet = 369.7 ms on air (SF9, BW 125 kHz, CR 4/5, CRC, preamble 8)", tone: "fw" },
  { at: 750, text: "radio: OK (433 MHz, SF9, BW 125 kHz, CR 4/5, CRC on, 17 dBm; registers verified)", tone: "ok" },
  { at: 860, text: "=== CHEST STRAP READY ===", tone: "banner" },
];

/** When the overlay starts to fade, and how long the fade takes (ms). Keep in sync with home.css. */
export const BOOT_FADE_AT = 1040;
export const BOOT_FADE_MS = 240;
