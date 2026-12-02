import type { Project } from "../types";
import { cell, gridSize } from "./diagram";

/** P1. Facts: docs/CONTENT-SOURCES.md, "P1 HALO" and the HALO additions. */
export const halo: Project = {
  slug: "halo",
  p: 1,
  title: "HALO",
  kicker: "Wearable · ESP32 · LoRa",
  oneLiner:
    "A two-strap ESP32 wearable that sends a first responder's vital signs, falls, gas readings and position to a command dashboard over a LoRa link that needs no mobile network.",
  context: "Capstone project, BMS College of Engineering, Feb to Nov 2026",
  team: {
    note: "Team capstone project at BMS College of Engineering with Hemanth Raj MV and Rohan R.",
  },
  stack: ["C++", "ESP32", "LoRa", "ESP-NOW", "Python", "FastAPI", "Firebase", "React"],
  problem: [
    "Carbon monoxide, smoke and heat can build up around a responder without warning, while their heart rate and SpO2 change where the command post cannot see them.",
    "Gas detectors and health monitors are usually separate devices, so the command team has to combine their readings by hand.",
    "Responders work inside buildings and at sites with weak or no cellular coverage, so the wearable needs its own radio path to the base station.",
    "Routine readings must never hold up a packet that signals an emergency.",
  ],
  built: [
    {
      heading: "Arm strap firmware",
      points: [
        "One ESP32 reads a MAX30102 pulse sensor at 50 samples a second, an MPU6050 at 100 Hz and a BME280 once a second.",
        "The clone MAX30102 board made the library's beat detector report false beats, so a new pulse pipeline replaced it: a 0.5 to 4 Hz band-pass filter, beat-interval checks, a quality score and motion gating.",
        "Fall detection has three stages: an impact above 2.5 g or a free fall, then 1.5 s of stillness, then an orientation change of at least 35° (or a very hard impact or a long free fall).",
        "The arm sends a 60-byte packet to the chest over ESP-NOW once a second, and at once when it confirms a fall.",
      ],
    },
    {
      heading: "Chest strap firmware and LoRa link",
      points: [
        "Every 250 ms the chest strap gives its next packet a priority. P0 MAYDAY repeats every 1 s, P1 WARNING every 2 s and P2 NOMINAL every 5 s, and a rise in priority sends a packet at once.",
        "Readings travel in a 62-byte binary packet at 433 MHz (SF9, 125 kHz, CR 4/5, CRC on). It replaced a text packet of about 190 bytes.",
        "The firmware reads the radio's registers back every 2 s. If they are wrong it re-initialises the radio with a 1 to 30 s back-off, with no reboot and no pause in sensing.",
        "GPS fixes are accepted at HDOP 3 or better (6 after 5 s without a fix) and averaged while the wearer stands still. In tests this cut stationary wander from about 11 m to 2 m RMS.",
      ],
    },
    {
      heading: "Gateway, backend and dashboard",
      points: [
        "The gateway is an ESP32 with an RA-02 radio. It drops packets that fail the CRC check and prints one KEY:VALUE line per packet over USB serial at 115200 baud.",
        "The FastAPI backend estimates core temperature from heart rate with a Kalman filter, computes the heat index, the Physiological Strain Index and a 15-minute CO average, and runs the alert state machine.",
        "An alert is raised at once and cleared only after the reading has been normal for 10 s, so a value that hovers at a threshold does not flood the alert log.",
        "The backend writes to Firebase Realtime Database, and the React dashboard reads it live. A Python simulator drives every alert path without the hardware.",
      ],
    },
  ],
  metrics: [
    {
      value: "369.7",
      unit: "ms",
      label: "LoRa airtime per packet",
      context: "963.6 ms with the old text packet",
      source: "HALO-POSTER results table; HALO-REPORT effect-of-optimization table",
    },
    {
      value: "37.0",
      unit: "%",
      label: "Channel busy at one packet a second",
      context: "96.4% with the text packet",
      source: "HALO-POSTER results table",
    },
    {
      value: "1",
      unit: "s",
      label: "Max delay before an emergency packet",
      context: "priority checked every 250 ms",
      source: "R-HALO; HALO-REPORT test T-11",
    },
    {
      value: "2",
      unit: "bpm",
      label: "Largest heart-rate gap to a Galaxy Watch",
      context: "5 subjects at rest; SpO2 within 1%",
      source: "HALO-POSTER results table",
    },
    {
      value: "17/17",
      label: "Priority test cases correct",
      context: "covering every threshold",
      source: "HALO-POSTER results table; HALO-REPORT Appendix C",
    },
    {
      value: "0",
      label: "Resets in 30-minute runs",
      context: "sensor read cycle under 100 ms",
      source: "HALO-POSTER results table",
    },
  ],
  decisions: [
    "Two nodes instead of one. The optical sensor needs firm skin contact on the arm, while the gas sensors and the GPS antenna work better on the chest. The cost is a second board, a second battery and a wireless link to watch: if the arm is silent for 4 s, the chest raises the priority to P1.",
    "A binary packet. Going from about 190 bytes of text to 62 bytes cut airtime from 963.6 to 369.7 ms, which made the 2 s and 5 s intervals possible. In exchange the gateway has to decode each packet, and both boards must run the same packet version.",
    "Send rates set by priority. P0 goes out every second, P1 every 2 s and routine data every 5 s. At those rates the binary packet keeps the channel busy 37.0%, 18.5% and 7.4% of the time, which leaves room for emergencies and for other units.",
    "Confirmed falls. A fall is reported 1.5 to 5 s after the impact, and an ordinary knock no longer raises a MAYDAY. One known gap: a knock harder than 3.5 g followed by standing still is reported as a fall.",
    "Heart rate is held during heavy motion and published only when its quality score is 40 or more. A poor signal shows up on the dashboard as missing data.",
  ],
  diagram: {
    ...gridSize(6, 2),
    nodes: [
      { id: "arm", label: "Arm strap", sublabel: "ESP32 · pulse, motion", ...cell(0, 0), kind: "device" },
      { id: "chest", label: "Chest strap", sublabel: "ESP32 · gas, GPS", ...cell(1, 0), kind: "device" },
      { id: "gateway", label: "Gateway", sublabel: "ESP32 + RA-02", ...cell(2, 0), kind: "radio" },
      { id: "backend", label: "FastAPI backend", sublabel: "alerts, PSI, CO average", ...cell(3, 0), kind: "service" },
      { id: "firebase", label: "Firebase", sublabel: "Realtime Database", ...cell(4, 0), kind: "store" },
      { id: "dashboard", label: "Command dashboard", sublabel: "React", ...cell(5, 0), kind: "ui" },
      { id: "simulator", label: "Simulator", sublabel: "tests without hardware", ...cell(3, 1), kind: "service" },
    ],
    edges: [
      { from: "arm", to: "chest", label: "ESP-NOW · 60 B", animated: true },
      { from: "chest", to: "gateway", label: "LoRa 433 MHz · 62 B", animated: true },
      { from: "gateway", to: "backend", label: "USB serial", animated: true },
      { from: "backend", to: "firebase", label: "Admin SDK", animated: true },
      { from: "firebase", to: "dashboard", label: "live listeners", animated: true },
      { from: "simulator", to: "backend", label: "HTTP /ingest", animated: false, dashed: true },
    ],
  },
  links: [{ label: "GitHub", href: "https://github.com/kvkushal/Project-HALO", kind: "github" }],
  images: [
    {
      src: "/images/projects/halo/hardware-setup.webp",
      width: 2400,
      height: 1370,
      alt: "The three HALO boards on a white table: the LoRa gateway on a breadboard at left, the chest strap board in the middle with its blue 2000 mAh cell, gas sensors, GPS patch antenna and a whip antenna, and the smaller arm strap board at right.",
      caption: "The prototype from the lab tests: gateway, chest strap and arm strap.",
    },
    {
      src: "/images/projects/halo/arm-strap.webp",
      width: 2400,
      height: 1543,
      alt: "Arm strap board on green perf board: an ESP32 development board, a purple BME280 breakout, a TP4056 USB-C charger, an MT3608 boost converter and an 800 mAh pouch cell, with the MAX30102 pulse sensor on a cable and a power switch.",
      caption: "Arm strap: ESP32, MAX30102, BME280, charger, boost converter and 800 mAh cell.",
    },
    {
      src: "/images/projects/halo/chest-strap.webp",
      width: 2400,
      height: 1756,
      alt: "Chest strap board: an ESP32, MQ7 and MQ135 gas sensor modules, an RA-02 LoRa module, a NEO-6M GPS module with its ceramic patch antenna, a TP4056 charger, an MT3608 boost converter and a 2000 mAh cylindrical cell, with a whip antenna on an SMA lead.",
      caption: "Chest strap: MQ7, MQ135, NEO-6M GPS, RA-02 LoRa radio and 2000 mAh cell.",
    },
    {
      src: "/images/projects/halo/command-center-live.webp",
      width: 2400,
      height: 1441,
      alt: "HALO command dashboard, live view: three simulated responders, a street map around BMSCE with responder markers and hazard zones, HALO-02 selected in critical state at 175 bpm with heart-rate, SpO2 and core-temperature charts, and an alert log of P0 and P1 events.",
      caption: "Live view during a simulator run. Every responder is badged SIM.",
    },
    {
      src: "/images/projects/halo/analytics-summary.webp",
      width: 2400,
      height: 1441,
      alt: "Analytics tab for simulated responder HALO-02: summary tiles for duration, training load, heart rate, peak strain, time in heat danger, CO dose, minimum SpO2, active minutes and falls, a list of insights, and heart-rate and strain charts.",
      caption: "Session summary for one simulated responder, with the insights the dashboard writes from it.",
    },
    {
      src: "/images/projects/halo/analytics-trends.webp",
      width: 2400,
      height: 1441,
      alt: "Analytics trend charts for the same simulated session: heart rate and time in heart-rate zones, physiological strain and estimated core temperature, heat exposure, CO exposure and dose, activity intensity, SpO2 and heart-rate recovery.",
      caption: "Trend charts for the same session: strain, heat, CO exposure, activity and SpO2.",
    },
  ],
  chipNotes: [
    "HALO stands for Hazard And Life Observation. It was a 3-person team capstone at BMS College of Engineering, Feb to Nov 2026.",
    "Team: Kushal KV, Hemanth Raj MV and Rohan R.",
    "Arm strap: ESP32 WROOM-32, MAX30102 (heart rate, SpO2), MPU6050 (motion, falls), BME280 (temperature, humidity, pressure), 800 mAh cell.",
    "Chest strap: ESP32, MQ7 (carbon monoxide), MQ135 (relative air quality), NEO-6M GPS, RA-02 LoRa radio at 433 MHz, 2000 mAh cell.",
    "The arm sends a 60-byte ESP-NOW packet once a second, and at once on a confirmed fall.",
    "The chest sends a 62-byte LoRa packet every 1 s at P0 MAYDAY, every 2 s at P1 WARNING and every 5 s at P2 NOMINAL, plus one at once whenever the priority rises.",
    "LoRa runs at 433 MHz, SF9, 125 kHz, CR 4/5 with CRC. Each packet is 369.7 ms on air, down from 963.6 ms for the old text packet; at one packet a second the channel is busy 37.0% of the time instead of 96.4%.",
    "Lab results at BMSCE (about 26 °C, 60% RH): heart rate within 2 bpm and SpO2 within 1% of a Samsung Galaxy Watch for 5 subjects at rest, GPS HDOP 1.6, about −85 dBm over 5 m indoors, no resets in 30-minute runs, 17 of 17 priority cases correct.",
    "Fall detection needs an impact or free fall, then stillness, then an orientation change, a very hard impact or a long free fall, so an ordinary knock is rejected.",
    "HALO is a lab prototype: there have been no trials with response teams, the gas sensors give estimates, and core temperature is estimated from heart rate.",
    "The dashboard screenshots on this site come from simulator runs. No real responder data is published.",
  ],
};
