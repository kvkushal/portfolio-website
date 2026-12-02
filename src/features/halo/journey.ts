import type { HopName } from "./timeline";

/**
 * Copy and numbers for the packet journey. Every value is in
 * docs/CONTENT-SOURCES.md (HALO section): ESP-NOW 60-byte packet once a
 * second; LoRa 433 MHz, SF9, 62-byte binary packet; time on air 369.7 ms
 * binary vs 963.6 ms text; channel busy at 1 packet/s 37.0% vs 96.4%;
 * FastAPI backend writing to Firebase, read by the React dashboard. The
 * bench scene runs the gateway from a USB power bank (Kushal's call,
 * 2026-12-02), so the third hop is labelled by what it carries, one decoded
 * text line per packet, and not by the cable.
 */
export const HOP_LABELS: Record<HopName, { title: string; detail: string }> = {
  espnow: { title: "ESP-NOW", detail: "60 B · every 1 s" },
  lora: { title: "LoRa 433 MHz", detail: "SF9 · 62 B" },
  usb: { title: "To the backend", detail: "one text line per packet" },
  handoff: { title: "FastAPI · Firebase", detail: "to the command center" },
};

export interface AirtimeRow {
  label: string;
  value: number;
  unit: string;
  /** Formatted for display, e.g. "963.6". */
  display: string;
}

export const AIRTIME = {
  title: "Time on air per packet",
  max: 963.6,
  rows: [
    { label: "text", value: 963.6, unit: "ms", display: "963.6" },
    { label: "binary", value: 369.7, unit: "ms", display: "369.7" },
  ] satisfies AirtimeRow[],
};

export const CHANNEL_BUSY = {
  title: "Channel busy at 1 packet/s",
  max: 100,
  rows: [
    { label: "text", value: 96.4, unit: "%", display: "96.4" },
    { label: "binary", value: 37.0, unit: "%", display: "37.0" },
  ] satisfies AirtimeRow[],
};

/** Plain-text version of the journey for screen readers and the reduced-motion path. */
export const JOURNEY_SUMMARY =
  "The arm strap sends a 60-byte ESP-NOW packet to the chest strap every second. " +
  "The chest strap sends a 62-byte binary LoRa packet at 433 MHz and SF9 to the gateway. " +
  "That packet is on air for 369.7 ms (963.6 ms as text), so at one packet a second the channel is busy 37.0% of the time instead of 96.4%. " +
  "The gateway decodes each packet to one text line for the FastAPI backend, which writes it to Firebase for the command center.";
