import { dbToGain, mulberry32, pitch } from "./dsp";
import type { Mixer } from "./mixer";
import { CHIP_BOUNCES_S, STRIKE_ONSETS_MS } from "./timings";
import { Voice, type Envelope, type FreqPoint } from "./voice";

/**
 * Every one-shot sound on the site. All synthesis, no files. Pitches come
 * from one tuning, A = 433 Hz (HALO's 433 MHz LoRa band scaled down a
 * million times), so the alert motifs, the lap beep, the palette blips and
 * Chip's blips belong together. Levels are output peaks in dBFS, measured
 * through the master bus.
 */

export const CUE_IDS = [
  "power-on",
  "power-off",
  "lights-on",
  "lap-forward",
  "lap-back",
  "ui-hover",
  "ui-press",
  "palette-open",
  "palette-close",
  "lora-packet",
  "hop-espnow",
  "hop-lora",
  "hop-usb",
  "hop-screen",
  "halo-fall",
  "halo-still",
  "halo-gas",
  "halo-vitals",
  "halo-device",
  "halo-link",
  "halo-clear",
  "squelch-open",
  "squelch-close",
  "radio-key",
  "radio-tail",
  "radio-down",
  "radio-bleep",
  "chip-land",
  "chip-detected",
  "chip-recover",
] as const;
export type CueId = (typeof CUE_IDS)[number];

export type CueGroup = "Power" | "Navigation" | "UI" | "HALO packet" | "HALO alerts" | "Team radio" | "Chip";

export interface CueParams {
  /** HALO alert priority: 0 = P0 MAYDAY, 1 = P1 warning. */
  priority?: 0 | 1;
  /** Radio bleep tone: "mark" 1200 Hz or "space" 2200 Hz (Bell 202 AFSK). */
  tone?: "mark" | "space";
  /** Extra gain in dB (reduced motion uses a negative trim). */
  trimDb?: number;
}

export interface CueContext {
  m: Mixer;
  t: number;
  rnd: () => number;
  params: CueParams;
}

export interface CueDef {
  id: CueId;
  group: CueGroup;
  label: string;
  /** What fires it on the site. */
  trigger: string;
  /** What it sounds like. */
  sound: string;
  bus: "ui" | "sfx" | "radio";
  /** Intended output peak, dBFS. */
  target: number;
  /** Duck the room tone by this many dB while it plays. */
  duck?: number;
  /** Level variants; `target` overrides the cue's (P1 variants default to 4 dB under). */
  variants?: readonly { label: string; params: CueParams; target?: number }[];
  build(c: CueContext, v: Voice, out: AudioNode): void;
}

// ---------------------------------------------------------------------------
// Pitches (semitones from A = 433 Hz)

const N = {
  A4: pitch(0), // 433
  B4: pitch(2),
  Cs5: pitch(4),
  D5: pitch(5),
  E5: pitch(7),
  Fs5: pitch(9),
  A5: pitch(12), // 866
  Cs6: pitch(16),
  E6: pitch(19),
  A6: pitch(24), // 1732
} as const;

/**
 * LoRa SF9 at 125 kHz around 433 MHz, scaled: the band is 125/433 of the
 * carrier, so a symbol sweeps 866 Hz +-14.4 % (741 to 991 Hz).
 */
const LORA_LO = N.A5 * (1 - 125 / 433 / 2);
const LORA_HI = N.A5 * (1 + 125 / 433 / 2);
/** HALO's LoRa packet on air (62 bytes, SF9): the hop-lora cue lasts exactly this long. */
export const LORA_AIRTIME_S = 0.3697;

// ---------------------------------------------------------------------------
// Builders

/** A sine (or wave) through its own envelope into `out`. Returns the envelope end. */
function tone(
  v: Voice,
  out: AudioNode,
  t: number,
  freq: number | readonly FreqPoint[],
  env: Envelope,
  o: { wave?: PeriodicWave; to?: number; glide?: number; detune?: number; type?: OscillatorType } = {},
): number {
  const e = v.env(t, env);
  const osc = v.tone(t, e.end + 0.005, { freq, ...o });
  osc.connect(e.node);
  e.node.connect(out);
  return e.end;
}

/** Filtered noise through an envelope. `filters` are [type, Hz, Q]. */
function noise(
  v: Voice,
  out: AudioNode,
  t: number,
  env: Envelope,
  filters: readonly (readonly [BiquadFilterType, number, number])[],
  c: CueContext,
  buffer: AudioBuffer = c.m.kit.white,
): number {
  const e = v.env(t, env);
  const src = v.noise(t, e.end + 0.005, { buffer, offset: c.rnd() * buffer.duration });
  let node: AudioNode = src;
  for (const [type, hz, q] of filters) {
    const f = v.filter(type, hz, q);
    node.connect(f);
    node = f;
  }
  node.connect(e.node);
  e.node.connect(out);
  return e.end;
}

/**
 * A soft struck tone: a sine fundamental and a quiet inharmonic partial
 * (x2.76, like a small glass bar) that dies away faster.
 */
function bell(v: Voice, out: AudioNode, t: number, hz: number, peak: number, decay = 0.42): number {
  const end = tone(v, out, t, hz, { peak, attack: 0.006, decay });
  tone(v, out, t, hz * 2.76, { peak: peak * 0.14, attack: 0.004, decay: decay * 0.3 });
  return end;
}

/** Chirp breakpoints: `n` up-sweeps across the scaled LoRa band, each `sym` seconds. */
function upChirps(n: number, sym: number, from = 0): FreqPoint[] {
  const pts: FreqPoint[] = [];
  for (let i = 0; i < n; i++) {
    const t = from + i * sym;
    pts.push([t, LORA_LO, i > 0], [t + sym, LORA_HI]);
  }
  return pts;
}

function downChirps(n: number, sym: number, from: number): FreqPoint[] {
  const pts: FreqPoint[] = [];
  for (let i = 0; i < n; i++) {
    const t = from + i * sym;
    pts.push([t, LORA_HI, true], [t + sym, LORA_LO]);
  }
  return pts;
}

/**
 * A data symbol: a chirp that starts part-way up the band (its value),
 * wraps at the top and finishes where it started, the way LoRa encodes bits.
 */
function symbolChirp(sym: number, from: number, shift: number): FreqPoint[] {
  const span = LORA_HI - LORA_LO;
  const start = LORA_LO + span * shift;
  const tWrap = from + sym * (1 - shift);
  return [
    [from, start, true],
    [tWrap, LORA_HI],
    [tWrap, LORA_LO, true],
    [from + sym, start],
  ];
}

const db = dbToGain;

/** Output gain for a cue: its target level plus any trim. */
function level(c: CueContext, v: Voice, out: AudioNode, baseDb: number): GainNode {
  const g = v.gain(db(baseDb + (c.params.trimDb ?? 0)));
  g.connect(out);
  return g;
}

// ---------------------------------------------------------------------------
// HALO alert motifs: one family per kind of alert, P0 one note longer and louder

function motif(c: CueContext, v: Voice, out: AudioNode, notes: readonly number[], p0Extra: number | null, step: number) {
  const p0 = (c.params.priority ?? 0) === 0;
  const g = level(c, v, out, p0 ? 0 : -4);
  const list = p0 && p0Extra !== null ? [...notes, p0Extra] : notes;
  list.forEach((hz, i) => bell(v, g, c.t + i * step, hz, db(-18.1) * (i === list.length - 1 ? 1 : 0.92), 0.5));
}

// ---------------------------------------------------------------------------

export const CUES: Readonly<Record<CueId, CueDef>> = {
  "power-on": {
    id: "power-on",
    group: "Power",
    label: "Garage mains on",
    trigger: "Sound turned on (tower toggle or palette)",
    sound: "A relay clunk, then two fluorescent starter tinks; the room tone fades in under them",
    bus: "sfx",
    target: -22,
    build(c, v, out) {
      const g = level(c, v, out, 1.9);
      tone(v, g, c.t, 112, { peak: db(-25), attack: 0.0015, decay: 0.12 }, { to: 58, glide: 0.06 });
      noise(v, g, c.t, { peak: db(-21), attack: 0.001, decay: 0.022 }, [["bandpass", 1300, 0.9]], c);
      for (const [dt, hz] of [
        [0.17, 3150],
        [0.29, 2870],
      ] as const) {
        noise(v, g, c.t + dt, { peak: db(-25), attack: 0.001, decay: 0.06 }, [["bandpass", hz, 9]], c);
      }
    },
  },
  "power-off": {
    id: "power-off",
    group: "Power",
    label: "Garage mains off",
    trigger: "Sound turned off",
    sound: "A softer relay release while the room tone drops away",
    bus: "sfx",
    target: -28,
    build(c, v, out) {
      const g = level(c, v, out, 2.8);
      noise(v, g, c.t, { peak: db(-27), attack: 0.001, decay: 0.016 }, [["bandpass", 2000, 1.1]], c);
      tone(v, g, c.t, 150, { peak: db(-33), attack: 0.0015, decay: 0.05 }, { to: 92, glide: 0.035 });
    },
  },
  "lights-on": {
    id: "lights-on",
    group: "Power",
    label: "Boot: tube lights strike",
    trigger: "Boot overlay ends (bootDone) while sound is already playing",
    sound: "The relay, then one faint starter tick per light strike, timed to the garage's flicker",
    bus: "sfx",
    target: -24,
    build(c, v, out) {
      const g = level(c, v, out, 1.9);
      tone(v, g, c.t, 112, { peak: db(-27), attack: 0.0015, decay: 0.12 }, { to: 58, glide: 0.06 });
      noise(v, g, c.t, { peak: db(-23), attack: 0.001, decay: 0.022 }, [["bandpass", 1300, 0.9]], c);
      for (const ms of STRIKE_ONSETS_MS) {
        const hz = 2600 + c.rnd() * 900;
        noise(v, g, c.t + ms / 1000, { peak: db(-32 - c.rnd() * 5), attack: 0.001, decay: 0.035 }, [["bandpass", hz, 8]], c);
      }
    },
  },
  "lap-forward": {
    id: "lap-forward",
    group: "Navigation",
    label: "Lap beep, forward",
    trigger: "Tower chapter locks in further down the page",
    sound: "A short timing pip at A6 (1732 Hz) over a faint relay tick",
    bus: "ui",
    target: -31.5,
    build(c, v, out) {
      const g = level(c, v, out, -3);
      tone(v, g, c.t, N.A6, { peak: db(-28.5), attack: 0.003, hold: 0.03, decay: 0.09 });
      noise(v, g, c.t, { peak: db(-41), attack: 0.001, decay: 0.008 }, [["bandpass", 2600, 1.5]], c);
    },
  },
  "lap-back": {
    id: "lap-back",
    group: "Navigation",
    label: "Lap beep, back",
    trigger: "Tower chapter locks in further up the page",
    sound: "The same pip a fourth lower, at E6 (1298 Hz)",
    bus: "ui",
    target: -32.5,
    build(c, v, out) {
      const g = level(c, v, out, -3);
      tone(v, g, c.t, N.E6, { peak: db(-29.5), attack: 0.003, hold: 0.03, decay: 0.09 });
      noise(v, g, c.t, { peak: db(-42), attack: 0.001, decay: 0.008 }, [["bandpass", 2300, 1.5]], c);
    },
  },
  "ui-hover": {
    id: "ui-hover",
    group: "UI",
    label: "Hover tick",
    trigger: "Mouse moves onto a tower row, palette item or radio question (never from scrolling)",
    sound: "A tiny dry tick",
    bus: "ui",
    target: -40,
    build(c, v, out) {
      const g = level(c, v, out, 10.2);
      noise(v, g, c.t, { peak: db(-37), attack: 0.001, decay: 0.012 }, [["bandpass", 3400 * (0.94 + c.rnd() * 0.12), 2.5]], c);
    },
  },
  "ui-press": {
    id: "ui-press",
    group: "UI",
    label: "Press click",
    trigger: "Pressing a tower row, palette item, radio question or HALO scenario button",
    sound: "A short key click with a little low body",
    bus: "ui",
    target: -30,
    build(c, v, out) {
      const g = level(c, v, out, 2.6);
      noise(v, g, c.t, { peak: db(-29), attack: 0.001, decay: 0.018 }, [["bandpass", 1700, 1.2]], c);
      tone(v, g, c.t, 180, { peak: db(-34), attack: 0.002, decay: 0.05 }, { to: 120, glide: 0.04 });
    },
  },
  "palette-open": {
    id: "palette-open",
    group: "UI",
    label: "Palette open",
    trigger: "Command palette opens",
    sound: "Two rising terminal blips, E6 then A6",
    bus: "ui",
    target: -32,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      tone(v, g, c.t, N.E6, { peak: db(-33), attack: 0.003, hold: 0.012, decay: 0.06 });
      tone(v, g, c.t + 0.05, N.A6, { peak: db(-32.5), attack: 0.003, hold: 0.016, decay: 0.08 });
    },
  },
  "palette-close": {
    id: "palette-close",
    group: "UI",
    label: "Palette close",
    trigger: "Command palette closes",
    sound: "The same blips falling, quieter",
    bus: "ui",
    target: -34,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      tone(v, g, c.t, N.A6, { peak: db(-35.5), attack: 0.003, hold: 0.01, decay: 0.05 });
      tone(v, g, c.t + 0.045, N.E6, { peak: db(-35), attack: 0.003, hold: 0.012, decay: 0.07 });
    },
  },
  "lora-packet": {
    id: "lora-packet",
    group: "HALO packet",
    label: "LoRa packet received",
    trigger: "A simulated chest strap's packet reaches the gateway (HALO chapter, command center running); a ping reply in the palette",
    sound: "One quiet LoRa up-chirp: an SF9 symbol scaled to 741-991 Hz",
    bus: "sfx",
    target: -32,
    build(c, v, out) {
      const g = level(c, v, out, -4.9);
      const bp = v.filter("bandpass", N.A5, 0.8);
      bp.connect(g);
      const detune = (c.rnd() - 0.5) * 60;
      tone(v, bp, c.t, upChirps(1, 0.1), { peak: db(-29.5), attack: 0.006, hold: 0.072, decay: 0.04 }, { detune });
    },
  },
  "hop-espnow": {
    id: "hop-espnow",
    group: "HALO packet",
    label: "Journey: ESP-NOW hop",
    trigger: "Scrolling the HALO packet from the arm strap to the chest strap (3D tier)",
    sound: "A crisp pip at 2.4 kHz, the 2.4 GHz link scaled the same way",
    bus: "sfx",
    target: -32,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      tone(v, g, c.t, 2480, { peak: db(-32.5), attack: 0.002, hold: 0.012, decay: 0.035 }, { to: 2400, glide: 0.014 });
    },
  },
  "hop-lora": {
    id: "hop-lora",
    group: "HALO packet",
    label: "Journey: LoRa hop",
    trigger: "Scrolling the packet from the chest strap to the gateway (3D tier)",
    sound: "A whole LoRa frame in miniature, preamble up-chirps, two sync down-chirps and data symbols, lasting the real 369.7 ms airtime",
    bus: "sfx",
    target: -28,
    duck: 4,
    build(c, v, out) {
      const g = level(c, v, out, -5.1);
      const bp = v.filter("bandpass", N.A5, 0.7);
      bp.connect(g);
      const sym = 0.031;
      const pre = 6;
      const sync = 2;
      const pts: FreqPoint[] = [...upChirps(pre, sym), ...downChirps(sync, sym, pre * sym)];
      let at = (pre + sync) * sym;
      const shifts = [0.62, 0.18, 0.83, 0.37];
      const dataSym = (LORA_AIRTIME_S - at) / shifts.length;
      for (const s of shifts) {
        pts.push(...symbolChirp(dataSym, at, s));
        at += dataSym;
      }
      const hold = LORA_AIRTIME_S - 0.008 - 0.03;
      tone(v, bp, c.t, pts, { peak: db(-26), attack: 0.008, hold, decay: 0.03 });
      // the faint floor of an open channel under it
      noise(v, g, c.t, { peak: db(-47), attack: 0.02, hold: LORA_AIRTIME_S - 0.05, decay: 0.05 }, [["highpass", 500, 0.7], ["lowpass", 3000, 0.7]], c);
    },
  },
  "hop-usb": {
    id: "hop-usb",
    group: "HALO packet",
    label: "Journey: to the backend",
    trigger: "Scrolling the packet from the gateway to the laptop (3D tier)",
    sound: "A very quiet burst of serial-line ticks",
    bus: "sfx",
    target: -38,
    build(c, v, out) {
      const g = level(c, v, out, 7.7);
      const bits = [1, 0, 1, 1, 0, 1, 0, 0, 1, 1];
      bits.forEach((b, i) => {
        if (!b) return;
        noise(v, g, c.t + i * 0.0062, { peak: db(-36), attack: 0.001, decay: 0.006 }, [["bandpass", 3600, 3]], c);
      });
    },
  },
  "hop-screen": {
    id: "hop-screen",
    group: "HALO packet",
    label: "Journey: lands on the pit wall",
    trigger: "The packet reaches the HALO screen (3D tier)",
    sound: "A soft two-note chime, A5 and E6",
    bus: "sfx",
    target: -28,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      bell(v, g, c.t, N.A5, db(-30.5), 0.5);
      bell(v, g, c.t + 0.06, N.E6, db(-31), 0.55);
    },
  },
  "halo-fall": {
    id: "halo-fall",
    group: "HALO alerts",
    label: "Fall",
    trigger: "HALO sim raises FALL (fall scenario)",
    sound: "A falling arpeggio E5, C#5, A4; P0 lands on A4 once more",
    bus: "sfx",
    target: -17,
    duck: 6,
    variants: [{ label: "P0", params: { priority: 0 } }],
    build(c, v, out) {
      motif(c, v, out, [N.E5, N.Cs5, N.A4], N.A4, 0.13);
    },
  },
  "halo-still": {
    id: "halo-still",
    group: "HALO alerts",
    label: "No motion",
    trigger: "HALO sim raises NO_MOTION (fall scenario, after 30 s and 60 s still)",
    sound: "One low A4, struck twice (three times at P0)",
    bus: "sfx",
    target: -17,
    duck: 6,
    variants: [
      { label: "P1", params: { priority: 1 } },
      { label: "P0", params: { priority: 0 } },
    ],
    build(c, v, out) {
      motif(c, v, out, [N.A4, N.A4], N.A4, 0.3);
    },
  },
  "halo-gas": {
    id: "halo-gas",
    group: "HALO alerts",
    label: "Gas or air",
    trigger: "HALO sim raises CO, CO_TWA, AIR or FIRE_SUSPECTED (co-leak scenario)",
    sound: "B4 and D5 swaying, a minor third; P0 adds one more sway",
    bus: "sfx",
    target: -17,
    duck: 6,
    variants: [
      { label: "P1", params: { priority: 1 } },
      { label: "P0", params: { priority: 0 } },
    ],
    build(c, v, out) {
      motif(c, v, out, [N.B4, N.D5, N.B4], N.D5, 0.15);
    },
  },
  "halo-vitals": {
    id: "halo-vitals",
    group: "HALO alerts",
    label: "Vitals",
    trigger: "HALO sim raises HR, SPO2, CORE_TEMP or HEAT (heat-stress scenario)",
    sound: "A rising step A4, B4, C#5; P0 climbs on to E5",
    bus: "sfx",
    target: -17,
    duck: 6,
    variants: [
      { label: "P1", params: { priority: 1 } },
      { label: "P0", params: { priority: 0 } },
    ],
    build(c, v, out) {
      motif(c, v, out, [N.A4, N.B4, N.Cs5], N.E5, 0.12);
    },
  },
  "halo-device": {
    id: "halo-device",
    group: "HALO alerts",
    label: "Device",
    trigger: "HALO sim raises ARM_LINK, ARM_IMU or CO_SENSOR (arm-dropout scenario)",
    sound: "Two short dry blips on F#5, no room",
    bus: "ui",
    target: -24,
    duck: 4,
    variants: [{ label: "P1", params: { priority: 1 }, target: -24 }],
    build(c, v, out) {
      const g = level(c, v, out, 0);
      tone(v, g, c.t, N.Fs5, { peak: db(-24.5), attack: 0.004, hold: 0.025, decay: 0.09 });
      tone(v, g, c.t + 0.13, N.Fs5, { peak: db(-24.5), attack: 0.004, hold: 0.025, decay: 0.12 });
    },
  },
  "halo-link": {
    id: "halo-link",
    group: "HALO alerts",
    label: "Link lost",
    trigger: "HALO sim raises LINK (link-loss scenario, 20 s without a packet)",
    sound: "A LoRa chirp running backwards and breaking up into hiss",
    bus: "sfx",
    target: -20,
    duck: 6,
    variants: [
      { label: "P1", params: { priority: 1 } },
      { label: "P0", params: { priority: 0 } },
    ],
    build(c, v, out) {
      const p0 = (c.params.priority ?? 1) === 0;
      const g = level(c, v, out, p0 ? 0 : -4);
      const bp = v.filter("bandpass", N.A5, 0.8);
      bp.connect(g);
      // three fragments of one falling sweep, each quieter
      const frags = [
        [0, 0.07, -20.5],
        [0.095, 0.055, -24],
        [0.175, 0.04, -28],
      ] as const;
      for (const [dt, len, peakDb] of frags) {
        const f0 = LORA_HI - (LORA_HI - LORA_LO) * (dt / 0.215);
        const f1 = LORA_HI - (LORA_HI - LORA_LO) * ((dt + len) / 0.215);
        tone(v, bp, c.t + dt, [
          [0, f0],
          [len, f1],
        ], { peak: db(peakDb), attack: 0.005, hold: len - 0.017, decay: 0.012 });
      }
      noise(v, g, c.t + 0.16, { peak: db(-34), attack: 0.02, hold: 0.05, decay: 0.18 }, [["highpass", 600, 0.7], ["lowpass", 3200, 0.7]], c);
    },
  },
  "halo-clear": {
    id: "halo-clear",
    group: "HALO alerts",
    label: "Cleared",
    trigger: "A HALO alert clears (calm, or a scenario ending)",
    sound: "A gentle rising fourth, E5 to A5",
    bus: "sfx",
    target: -25,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      bell(v, g, c.t, N.E5, db(-27.5), 0.45);
      bell(v, g, c.t + 0.14, N.A5, db(-26.5), 0.6);
    },
  },
  "squelch-open": {
    id: "squelch-open",
    group: "Team radio",
    label: "Squelch open",
    trigger: "Team radio panel opens",
    sound: "A click and a short breath of channel noise",
    bus: "radio",
    target: -27,
    build(c, v, out) {
      const g = level(c, v, out, 0.9);
      noise(v, g, c.t, { peak: db(-37), attack: 0.001, decay: 0.006 }, [["bandpass", 2500, 1.5]], c);
      noise(v, g, c.t + 0.004, { peak: db(-26), attack: 0.006, hold: 0.025, decay: 0.15 }, [["highpass", 500, 0.7], ["lowpass", 3000, 0.7]], c);
    },
  },
  "squelch-close": {
    id: "squelch-close",
    group: "Team radio",
    label: "Squelch tail",
    trigger: "Team radio panel closes",
    sound: "The squelch tail: a burst of noise that cuts off quickly but cleanly",
    bus: "radio",
    target: -26,
    build(c, v, out) {
      const g = level(c, v, out, -0.8);
      noise(v, g, c.t, { peak: db(-24.5), attack: 0.002, hold: 0.06, decay: 0.014, release: 0.004 }, [["highpass", 450, 0.7], ["lowpass", 3400, 0.7]], c);
    },
  },
  "radio-key": {
    id: "radio-key",
    group: "Team radio",
    label: "Chip keys up",
    trigger: "Chip starts an answer (radio signal goes to speaking)",
    sound: "A short push-to-talk hiss and a 1200 Hz data pip",
    bus: "radio",
    target: -34,
    build(c, v, out) {
      const g = level(c, v, out, 3);
      noise(v, g, c.t, { peak: db(-34), attack: 0.002, hold: 0.012, decay: 0.012 }, [["highpass", 600, 0.7], ["lowpass", 2800, 0.7]], c);
      tone(v, g, c.t + 0.03, 1200, { peak: db(-37), attack: 0.002, hold: 0.008, decay: 0.012 });
    },
  },
  "radio-tail": {
    id: "radio-tail",
    group: "Team radio",
    label: "Chip unkeys",
    trigger: "Chip finishes speaking",
    sound: "A brief, quiet squelch tail",
    bus: "radio",
    target: -32,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      noise(v, g, c.t, { peak: db(-31), attack: 0.002, hold: 0.035, decay: 0.012 }, [["highpass", 450, 0.7], ["lowpass", 3400, 0.7]], c);
    },
  },
  "radio-down": {
    id: "radio-down",
    group: "Team radio",
    label: "Radio down",
    trigger: "Radio signal goes down (quota out or no key)",
    sound: "Two falling tones, E5 to C#5, then a cut of noise",
    bus: "radio",
    target: -26,
    build(c, v, out) {
      const g = level(c, v, out, 1.9);
      tone(v, g, c.t, N.E5, { peak: db(-28), attack: 0.005, hold: 0.04, decay: 0.16 });
      tone(v, g, c.t + 0.13, N.Cs5, { peak: db(-28), attack: 0.005, hold: 0.05, decay: 0.2 });
      noise(v, g, c.t + 0.3, { peak: db(-33), attack: 0.003, hold: 0.04, decay: 0.012 }, [["highpass", 450, 0.7], ["lowpass", 3400, 0.7]], c);
    },
  },
  "radio-bleep": {
    id: "radio-bleep",
    group: "Team radio",
    label: "Data bleep",
    trigger: "Chip's widest mouth shapes (a, o) while it speaks, at most one every 180 ms",
    sound: "A 16 ms tone on the Bell 202 packet-radio pair, 1200 or 2200 Hz",
    bus: "radio",
    target: -36,
    variants: [
      { label: "mark", params: { tone: "mark" } },
      { label: "space", params: { tone: "space" } },
    ],
    build(c, v, out) {
      const g = level(c, v, out, 0);
      const hz = c.params.tone === "space" ? 2200 : 1200;
      // a Hann window as the envelope: it starts and ends at exactly 0
      const env = v.gain(0);
      env.gain.setValueCurveAtTime(c.m.kit.hann, c.t, 0.016);
      const peak = v.gain(db(-36.5));
      const osc = v.tone(c.t, c.t + 0.02, { freq: hz });
      osc.connect(env);
      env.connect(peak);
      peak.connect(g);
    },
  },
  "chip-land": {
    id: "chip-land",
    group: "Chip",
    label: "Chip lands",
    trigger: "Chip tips over; timed to its board meeting the desk (about 390 ms after the knock) and its two bounces",
    sound: "A small board clacking onto a desk: a short knock with a dull body, then two smaller bounces",
    bus: "sfx",
    target: -22,
    duck: 4,
    build(c, v, out) {
      const g = level(c, v, out, 3);
      const hits: [number, number][] = [[0, 0]];
      CHIP_BOUNCES_S.forEach((dt, i) => hits.push([dt, i === 0 ? -9 : -17]));
      for (const [dt, trim] of hits) {
        tone(v, g, c.t + dt, 168, { peak: db(-25 + trim), attack: 0.0015, decay: 0.08 }, { to: 96, glide: 0.05 });
        noise(v, g, c.t + dt, { peak: db(-24 + trim), attack: 0.001, decay: 0.03 }, [["bandpass", 950, 1.1]], c);
        noise(v, g, c.t + dt, { peak: db(-33 + trim), attack: 0.001, decay: 0.012 }, [["bandpass", 3100, 2]], c);
      }
    },
  },
  "chip-detected": {
    id: "chip-detected",
    group: "Chip",
    label: "Chip fall detected",
    trigger: "The FALL DETECTED · CHIP alert (HALO's three-stage detector confirms it)",
    sound: "HALO's fall motif in miniature: E5 falling to A4",
    bus: "sfx",
    target: -24,
    duck: 4,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      bell(v, g, c.t, N.E5, db(-25.5), 0.35);
      bell(v, g, c.t + 0.12, N.A4, db(-25), 0.45);
    },
  },
  "chip-recover": {
    id: "chip-recover",
    group: "Chip",
    label: "Chip gets up",
    trigger: "Chip starts getting up",
    sound: "Two quick rising blips, A5 then E6",
    bus: "sfx",
    target: -28,
    build(c, v, out) {
      const g = level(c, v, out, 0);
      tone(v, g, c.t, N.A5, { peak: db(-30), attack: 0.003, hold: 0.02, decay: 0.07 });
      tone(v, g, c.t + 0.075, N.E6, { peak: db(-29.5), attack: 0.003, hold: 0.02, decay: 0.1 }, { to: N.E6 * 1.012, glide: 0.03 });
    },
  },
};

let seq = 0;

/**
 * Build one cue at audio time `t` into its bus. Returns the sealed Voice
 * (already set to disconnect itself when it ends).
 */
export function buildCue(
  m: Mixer,
  id: CueId,
  t: number,
  params: CueParams = {},
  onDone?: () => void,
  seed?: number,
): Voice {
  const def = CUES[id];
  const v = new Voice(m.ctx);
  const rnd = mulberry32(seed ?? (CUE_IDS.indexOf(id) + 1) * 1009 + ++seq * 7);
  const out = m[def.bus];
  def.build({ m, t, rnd, params }, v, out);
  return v.finish(onDone);
}
