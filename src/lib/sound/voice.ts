/**
 * Building blocks for one-shot cues. A Voice owns every node a cue creates;
 * when its last source ends it disconnects all of them, so a long visit does
 * not pile up nodes. Envelopes always start from 0 and return to exactly 0
 * before a source stops, which is what keeps the cues free of clicks:
 *
 *   0 ─linear→ peak (attack ≥ 1 ms) ─[hold]─ exponential → -60 dB ─linear→ 0
 */

export interface Envelope {
  peak: number;
  /** Seconds to reach the peak (at least 1 ms). */
  attack: number;
  /** Seconds held at the peak. */
  hold?: number;
  /** Seconds from the peak to -60 dB. */
  decay: number;
  /** Final linear ramp to 0 after the decay. */
  release?: number;
}

export const MIN_ATTACK = 0.001;
const DEFAULT_RELEASE = 0.004;
const FLOOR = 1e-3; // -60 dB below the peak

/** Length of an envelope in seconds. */
export function envelopeLength(e: Envelope): number {
  return Math.max(MIN_ATTACK, e.attack) + (e.hold ?? 0) + e.decay + (e.release ?? DEFAULT_RELEASE);
}

/** Schedule an envelope on `param` (a gain) from `t0`. Returns the time it reaches 0. */
export function applyEnvelope(param: AudioParam, t0: number, e: Envelope): number {
  const attack = Math.max(MIN_ATTACK, e.attack);
  const hold = e.hold ?? 0;
  const release = e.release ?? DEFAULT_RELEASE;
  const peak = Math.max(1e-6, e.peak);
  param.setValueAtTime(0, t0);
  param.linearRampToValueAtTime(peak, t0 + attack);
  if (hold > 0) param.setValueAtTime(peak, t0 + attack + hold);
  param.exponentialRampToValueAtTime(peak * FLOOR, t0 + attack + hold + e.decay);
  const end = t0 + attack + hold + e.decay + release;
  param.linearRampToValueAtTime(0, end);
  return end;
}

/**
 * Breakpoints [time offset, value] joined by linear ramps, starting at 0 and
 * forced back to 0 at the end.
 */
export function applyRamps(param: AudioParam, t0: number, points: readonly (readonly [number, number])[]): number {
  param.setValueAtTime(0, t0);
  let end = t0;
  for (const [dt, v] of points) {
    end = t0 + dt;
    param.linearRampToValueAtTime(v, end);
  }
  if (points.length === 0 || points[points.length - 1][1] !== 0) {
    end += DEFAULT_RELEASE;
    param.linearRampToValueAtTime(0, end);
  }
  return end;
}

/**
 * A frequency breakpoint: [time offset, Hz]. With `jump` the frequency steps
 * there (phase stays continuous, so there is no click); otherwise it ramps
 * linearly from the previous point, which is how a LoRa chirp moves.
 */
export type FreqPoint = readonly [dt: number, hz: number, jump?: boolean];

export interface ToneOptions {
  type?: OscillatorType;
  wave?: PeriodicWave;
  /** Frequency, or breakpoints for a chirp. */
  freq: number | readonly FreqPoint[];
  /** Exponential glide to this frequency over `glide` seconds (thuds, drops). */
  to?: number;
  glide?: number;
  detune?: number;
}

export interface NoiseOptions {
  buffer: AudioBuffer;
  /** Start offset inside the loop in seconds (vary it so repeats differ). */
  offset?: number;
  playbackRate?: number;
}

export class Voice {
  readonly ctx: BaseAudioContext;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: { node: AudioScheduledSourceNode; stop: number }[] = [];
  private disposed = false;
  private onDone: (() => void) | null = null;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
  }

  private keep<T extends AudioNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }

  gain(value = 0): GainNode {
    const n = this.keep(this.ctx.createGain());
    n.gain.value = value;
    return n;
  }

  filter(type: BiquadFilterType, frequency: number, Q = 0.707, gainDb = 0): BiquadFilterNode {
    const f = this.keep(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = Q;
    f.gain.value = gainDb;
    return f;
  }

  pan(value: number): AudioNode {
    if (typeof this.ctx.createStereoPanner !== "function") return this.gain(1);
    const p = this.keep(this.ctx.createStereoPanner());
    p.pan.value = value;
    return p;
  }

  /** An oscillator that plays from t0 to t1. */
  tone(t0: number, t1: number, o: ToneOptions): OscillatorNode {
    const osc = this.keep(this.ctx.createOscillator());
    if (o.wave) osc.setPeriodicWave(o.wave);
    else osc.type = o.type ?? "sine";
    if (o.detune) osc.detune.value = o.detune;
    const f = osc.frequency;
    if (typeof o.freq === "number") {
      f.setValueAtTime(o.freq, t0);
      if (o.to && o.glide) f.exponentialRampToValueAtTime(o.to, t0 + o.glide);
    } else if (o.freq.length > 0) {
      const [[dt0, hz0], ...rest] = o.freq;
      f.setValueAtTime(hz0, t0 + dt0);
      for (const [dt, hz, jump] of rest) {
        if (jump) f.setValueAtTime(hz, t0 + dt);
        else f.linearRampToValueAtTime(hz, t0 + dt);
      }
    }
    osc.start(t0);
    osc.stop(t1);
    this.sources.push({ node: osc, stop: t1 });
    return osc;
  }

  /** A looping noise buffer from t0 to t1. */
  noise(t0: number, t1: number, o: NoiseOptions): AudioBufferSourceNode {
    const src = this.keep(this.ctx.createBufferSource());
    src.buffer = o.buffer;
    src.loop = true;
    if (o.playbackRate) src.playbackRate.value = o.playbackRate;
    src.start(t0, Math.max(0, o.offset ?? 0) % o.buffer.duration);
    src.stop(t1);
    this.sources.push({ node: src, stop: t1 });
    return src;
  }

  /** A gain node with an envelope applied from t0, and the time it reaches 0. */
  env(t0: number, e: Envelope): { node: GainNode; end: number } {
    const node = this.gain(0);
    const end = applyEnvelope(node.gain, t0, e);
    return { node, end };
  }

  /** Time the last source stops. */
  get endTime(): number {
    let end = 0;
    for (const s of this.sources) if (s.stop > end) end = s.stop;
    return end;
  }

  get nodeCount(): number {
    return this.nodes.length;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /**
   * Seal the voice: when the source that stops last has ended, disconnect
   * every node. Call once, after building.
   */
  finish(onDone?: () => void): this {
    this.onDone = onDone ?? null;
    let last: AudioScheduledSourceNode | null = null;
    let lastStop = -Infinity;
    for (const s of this.sources) {
      if (s.stop >= lastStop) {
        lastStop = s.stop;
        last = s.node;
      }
    }
    if (last) last.onended = () => this.dispose();
    else this.dispose();
    return this;
  }

  /** Disconnect everything now. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.sources) s.node.onended = null;
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        // already disconnected
      }
    }
    this.nodes.length = 0;
    this.sources.length = 0;
    const done = this.onDone;
    this.onDone = null;
    done?.();
  }
}

/** Hold a param where it is now (no jump) so a new ramp can start from there. */
export function holdParam(p: AudioParam, at: number): void {
  const hold = (p as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam }).cancelAndHoldAtTime;
  if (typeof hold === "function") hold.call(p, at);
  else {
    const v = p.value;
    p.cancelScheduledValues(at);
    p.setValueAtTime(v, at);
  }
}
