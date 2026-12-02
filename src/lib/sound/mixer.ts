import {
  brownNoise,
  ceilingCurve,
  dbToGain,
  hannCurve,
  harmonics,
  makeLoopable,
  mulberry32,
  normalizeRms,
  pinkNoise,
  roomImpulse,
  whiteNoise,
  type F32,
} from "./dsp";
import { holdParam } from "./voice";

/**
 * The master bus. It takes any BaseAudioContext, so the same graph can be
 * built on a live AudioContext or on an OfflineAudioContext.
 *
 *   room tone ─ amb ─┐
 *   camera air ─ air ┴ duck ─┐
 *   UI ticks ───────── ui ───┤
 *   cues ───────────── sfx ──┼─ master ─ ceiling ─ out
 *     └ room send ─ convolver┤
 *   team radio ─────── radio ┘
 *
 * The limiter is the ceiling: a WaveShaper that is exactly linear up to -7.5
 * dBFS and bends towards -6.02 dBFS without ever reaching it, whatever goes
 * in. Cues peak at -16 dBFS or lower and the director caps how many play at
 * once, so in use it never engages; it is the guarantee.
 *
 * Not a DynamicsCompressorNode: measured in Chromium, after any silence it
 * starts about 9 dB down and climbs back over its release time, and it delays
 * everything by its 6 ms look-ahead. On a site whose sounds are short cues
 * after silence, that smeared every attack and moved every level.
 */

export const CEILING = 0.5; // -6.02 dBFS
export const CEILING_KNEE = dbToGain(-7.5);

export interface Kit {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
  room: AudioBuffer;
  mains: PeriodicWave;
  buzz: PeriodicWave;
  hann: F32;
}

export interface Mixer {
  ctx: BaseAudioContext;
  kit: Kit;
  amb: GainNode;
  air: GainNode;
  ui: GainNode;
  sfx: GainNode;
  radio: GainNode;
  /** Ducks the room tone and the air under cues and Chip's voice. */
  duck: GainNode;
  roomSend: GainNode;
  /** Fades the whole mix in and out (sound on/off, tab hidden). */
  master: GainNode;
  /** The last node; connected to the destination. */
  out: AudioNode;
  dispose(): void;
}

const kits = new WeakMap<BaseAudioContext, Kit>();

function buffer(ctx: BaseAudioContext, data: F32[]): AudioBuffer {
  const b = ctx.createBuffer(data.length, data[0].length, ctx.sampleRate);
  data.forEach((d, i) => b.copyToChannel(d, i));
  return b;
}

/**
 * A PeriodicWave from harmonic amplitudes with seeded random phases. Aligned
 * phases would stack every harmonic into one spike per cycle (a click train);
 * random phases give the same spectrum as a steady hum.
 */
function wave(ctx: BaseAudioContext, amps: F32, seed: number): PeriodicWave {
  const rnd = mulberry32(seed);
  const real = new Float32Array(amps.length);
  const imag = new Float32Array(amps.length);
  for (let k = 1; k < amps.length; k++) {
    const phi = rnd() * Math.PI * 2;
    real[k] = amps[k] * Math.sin(phi);
    imag[k] = amps[k] * Math.cos(phi);
  }
  return ctx.createPeriodicWave(real, imag);
}

/** Noise loops, the room impulse and the hum waves for one context, made once. */
export function getKit(ctx: BaseAudioContext): Kit {
  const cached = kits.get(ctx);
  if (cached) return cached;
  const sr = ctx.sampleRate;
  const fade = Math.round(sr * 0.25);
  const kit: Kit = {
    white: buffer(ctx, [normalizeRms(makeLoopable(whiteNoise(Math.round(sr * 2) + fade, 433), fade), 0.5)]),
    pink: buffer(ctx, [normalizeRms(makeLoopable(pinkNoise(Math.round(sr * 4) + fade, 125), fade), 0.5)]),
    brown: buffer(ctx, [normalizeRms(makeLoopable(brownNoise(Math.round(sr * 8) + fade, 9), fade), 0.5)]),
    room: buffer(
      ctx,
      roomImpulse(sr, {
        seconds: 0.62,
        rt60: 0.5,
        predelay: 0.004,
        // bench top, floor, side wall, back wall
        early: [
          [0.0061, 0.5],
          [0.0093, 0.42],
          [0.0147, 0.3],
          [0.0223, 0.22],
          [0.0311, 0.16],
        ],
        damping: 0.75,
        seed: 2026,
      }),
    ),
    mains: wave(ctx, harmonics("mains"), 50),
    buzz: wave(ctx, harmonics("buzz"), 100),
    hann: hannCurve(128),
  };
  kits.set(ctx, kit);
  return kit;
}

export function createMixer(ctx: BaseAudioContext, destination: AudioNode = ctx.destination): Mixer {
  const kit = getKit(ctx);
  const g = (v: number) => {
    const n = ctx.createGain();
    n.gain.value = v;
    return n;
  };
  const amb = g(1);
  const air = g(1);
  const ui = g(1);
  const sfx = g(1);
  const radio = g(1);
  const duck = g(1);
  const roomSend = g(dbToGain(-15));
  const roomReturn = g(1);
  const master = g(0);

  const convolver = ctx.createConvolver();
  convolver.normalize = false;
  convolver.buffer = kit.room;

  const ceiling = ctx.createWaveShaper();
  ceiling.curve = ceilingCurve(4097, CEILING_KNEE, CEILING);
  ceiling.oversample = "none";

  amb.connect(duck);
  air.connect(duck);
  duck.connect(master);
  ui.connect(master);
  sfx.connect(master);
  sfx.connect(roomSend);
  roomSend.connect(convolver);
  convolver.connect(roomReturn);
  roomReturn.connect(master);
  radio.connect(master);
  master.connect(ceiling);
  ceiling.connect(destination);

  const nodes: AudioNode[] = [amb, air, ui, sfx, radio, duck, roomSend, convolver, roomReturn, master, ceiling];
  return {
    ctx,
    kit,
    amb,
    air,
    ui,
    sfx,
    radio,
    duck,
    roomSend,
    master,
    out: ceiling,
    dispose() {
      for (const n of nodes) n.disconnect();
    },
  };
}

/**
 * Move a gain smoothly from wherever it is now. cancelAndHoldAtTime keeps the
 * current value (no jump); browsers without it get the closest equivalent.
 */
export function rampGain(param: AudioParam, ctx: BaseAudioContext, to: number, seconds: number, at = ctx.currentTime): void {
  holdParam(param, at);
  param.linearRampToValueAtTime(to, at + Math.max(0.005, seconds));
}

/** Pull the room tone and the air down under a cue, then let them back up. */
export function duckFor(m: Mixer, depthDb: number, holdS: number, at = m.ctx.currentTime): void {
  const p = m.duck.gain;
  const low = dbToGain(-Math.abs(depthDb));
  rampGain(p, m.ctx, Math.min(p.value, low), 0.06, at);
  p.setTargetAtTime(1, at + 0.06 + holdS, 0.35);
}
