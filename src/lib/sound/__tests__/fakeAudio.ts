/**
 * A minimal recording stand-in for the Web Audio API, for unit tests in Node.
 * Nodes remember their connections, params remember their automation events
 * and sources remember when they start and stop. Nothing makes sound.
 */

export type ParamEvent =
  | { kind: "set"; v: number; t: number }
  | { kind: "linear"; v: number; t: number }
  | { kind: "exp"; v: number; t: number }
  | { kind: "target"; v: number; t: number; tau: number }
  | { kind: "curve"; values: ArrayLike<number>; t: number; d: number }
  | { kind: "cancel"; t: number }
  | { kind: "hold"; t: number };

export class FakeParam {
  value: number;
  readonly events: ParamEvent[] = [];
  readonly inputs: FakeNode[] = [];
  constructor(v = 0) {
    this.value = v;
  }
  setValueAtTime(v: number, t: number) {
    this.events.push({ kind: "set", v, t });
    return this;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.events.push({ kind: "linear", v, t });
    return this;
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    if (v <= 0) throw new RangeError("exponential ramp to a value <= 0");
    this.events.push({ kind: "exp", v, t });
    return this;
  }
  setTargetAtTime(v: number, t: number, tau: number) {
    this.events.push({ kind: "target", v, t, tau });
    return this;
  }
  setValueCurveAtTime(values: ArrayLike<number>, t: number, d: number) {
    this.events.push({ kind: "curve", values, t, d });
    return this;
  }
  cancelScheduledValues(t: number) {
    this.events.push({ kind: "cancel", t });
    return this;
  }
  cancelAndHoldAtTime(t: number) {
    this.events.push({ kind: "hold", t });
    return this;
  }
  /** Value the automation ends on, and when. */
  last(): { v: number; t: number } | null {
    const e = this.events[this.events.length - 1];
    if (!e) return null;
    if (e.kind === "curve") return { v: e.values[e.values.length - 1], t: e.t + e.d };
    if (e.kind === "cancel" || e.kind === "hold") return null;
    return { v: e.v, t: e.t };
  }
}

export class FakeNode {
  readonly outputs: (FakeNode | FakeParam)[] = [];
  disconnected = false;
  constructor(
    readonly ctx: FakeContext,
    readonly kind: string,
  ) {
    ctx.created.push(this);
  }
  connect<T extends FakeNode | FakeParam>(target: T): T {
    this.outputs.push(target);
    if (target instanceof FakeParam) target.inputs.push(this);
    return target;
  }
  disconnect() {
    this.outputs.length = 0;
    this.disconnected = true;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
  constructor(ctx: FakeContext) {
    super(ctx, "gain");
  }
}

export class FakeFilter extends FakeNode {
  type = "lowpass";
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
  readonly gain = new FakeParam(0);
  constructor(ctx: FakeContext) {
    super(ctx, "filter");
  }
}

export class FakeSource extends FakeNode {
  startAt: number | null = null;
  stopAt: number | null = null;
  onended: (() => void) | null = null;
  constructor(ctx: FakeContext, kind: string) {
    super(ctx, kind);
  }
  start(t = 0) {
    this.startAt = t;
  }
  stop(t = 0) {
    this.stopAt = t;
  }
}

export class FakeOscillator extends FakeSource {
  type = "sine";
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
  wave: unknown = null;
  constructor(ctx: FakeContext) {
    super(ctx, "osc");
  }
  setPeriodicWave(w: unknown) {
    this.wave = w;
  }
}

export class FakeBufferSource extends FakeSource {
  buffer: FakeBuffer | null = null;
  loop = false;
  readonly playbackRate = new FakeParam(1);
  constructor(ctx: FakeContext) {
    super(ctx, "buffer");
  }
}

export class FakeBuffer {
  readonly data: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  copyToChannel(src: Float32Array, ch: number) {
    this.data[ch].set(src.subarray(0, this.length));
  }
  getChannelData(ch: number) {
    return this.data[ch];
  }
}

export class FakeContext {
  readonly created: FakeNode[] = [];
  currentTime = 0;
  sampleRate = 48000;
  state: "running" | "suspended" | "closed" = "running";
  readonly destination: FakeNode;
  constructor() {
    this.destination = new FakeNode(this, "destination");
  }
  createGain() {
    return new FakeGain(this);
  }
  createBiquadFilter() {
    return new FakeFilter(this);
  }
  createOscillator() {
    return new FakeOscillator(this);
  }
  createBufferSource() {
    return new FakeBufferSource(this);
  }
  createStereoPanner() {
    const n = new FakeNode(this, "panner") as FakeNode & { pan: FakeParam };
    n.pan = new FakeParam(0);
    return n;
  }
  createConvolver() {
    const n = new FakeNode(this, "convolver") as FakeNode & { buffer: unknown; normalize: boolean };
    n.buffer = null;
    n.normalize = true;
    return n;
  }
  createWaveShaper() {
    const n = new FakeNode(this, "shaper") as FakeNode & { curve: unknown; oversample: string };
    n.curve = null;
    n.oversample = "none";
    return n;
  }
  createBuffer(ch: number, len: number, sr: number) {
    return new FakeBuffer(ch, len, sr);
  }
  createPeriodicWave(real: Float32Array, imag: Float32Array) {
    return { real, imag };
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    return Promise.resolve();
  }
}

/** The fake as the real type, for code under test. */
export function asContext(ctx: FakeContext): BaseAudioContext {
  return ctx as unknown as BaseAudioContext;
}
