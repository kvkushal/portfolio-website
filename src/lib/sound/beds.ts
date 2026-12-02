import { dbToGain } from "./dsp";
import { rampGain, type Mixer } from "./mixer";
import { holdParam } from "./voice";

/**
 * The continuous layers. Each one builds its nodes when it starts and
 * disconnects them once it has faded out, so nothing runs while it is
 * silent and nothing is left behind.
 */

/** Room tone levels (output RMS, dBFS). Together about -33 dBFS. */
export const ROOM = {
  rumbleDb: -33.6,
  humDb: -46.5,
  buzzDb: -54,
} as const;

/** Gain corrections so each layer lands on its level above (measured offline, 2026-12-02). */
const ROOM_TRIM_DB = { rumble: 1.1, hum: 2.6, buzz: 3.5 } as const;

/** Camera air at full speed (output RMS, dBFS). */
export const AIR_MAX_DB = -31;
/** Team radio beds (output RMS, dBFS). */
export const CARRIER_DB = -50;
export const VOICE_DB = -45;

interface Live {
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  level: GainNode;
}

function teardown(live: Live): void {
  for (const s of live.sources) {
    try {
      s.stop();
    } catch {
      // never started or already stopped
    }
  }
  for (const n of live.nodes) {
    try {
      n.disconnect();
    } catch {
      // already disconnected
    }
  }
}

/** A bed that fades in and out and tears itself down once silent. */
abstract class Bed {
  protected live: Live | null = null;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;
  constructor(protected readonly m: Mixer) {}

  protected abstract build(): Live;

  get running(): boolean {
    return this.live !== null;
  }

  /** Fade to `level` (0..1) over `seconds`, building the nodes first if needed. */
  fadeTo(level: number, seconds: number, at = this.m.ctx.currentTime): void {
    clearTimeout(this.stopTimer);
    if (!this.live) {
      if (level <= 0) return;
      this.live = this.build();
    }
    rampGain(this.live.level.gain, this.m.ctx, level, seconds, at);
  }

  /** Fade out, then disconnect everything. */
  stop(seconds: number): void {
    if (!this.live) return;
    const live = this.live;
    rampGain(live.level.gain, this.m.ctx, 0, seconds);
    clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(
      () => {
        if (this.live === live) this.kill();
      },
      seconds * 1000 + 120,
    );
  }

  /** Disconnect at once (the context is going away or was already silent). */
  kill(): void {
    clearTimeout(this.stopTimer);
    if (this.live) teardown(this.live);
    this.live = null;
  }

  protected src(buffer: AudioBuffer, nodes: AudioNode[], sources: AudioScheduledSourceNode[], offset = 0): AudioBufferSourceNode {
    const s = this.m.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.start(this.m.ctx.currentTime, offset % buffer.duration);
    nodes.push(s);
    sources.push(s);
    return s;
  }

  protected node<T extends AudioNode>(n: T, nodes: AudioNode[]): T {
    nodes.push(n);
    return n;
  }

  protected filter(type: BiquadFilterType, hz: number, q: number, nodes: AudioNode[]): BiquadFilterNode {
    const f = this.node(this.m.ctx.createBiquadFilter(), nodes);
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }

  protected gainNode(v: number, nodes: AudioNode[]): GainNode {
    const g = this.node(this.m.ctx.createGain(), nodes);
    g.gain.value = v;
    return g;
  }
}

/**
 * The night garage: filtered brown noise for the room, 50 Hz mains hum
 * (India's line frequency, strongest at 100 Hz the way transformers hum) and
 * a faint fluorescent ballast buzz that flutters slowly.
 */
export interface RoomLayers {
  rumble: boolean;
  hum: boolean;
  buzz: boolean;
}

export class RoomTone extends Bed {
  constructor(
    m: Mixer,
    private readonly layers: RoomLayers = { rumble: true, hum: true, buzz: true },
  ) {
    super(m);
  }

  protected build(): Live {
    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const level = this.gainNode(0, nodes);
    level.connect(this.m.amb);
    if (this.layers.rumble) this.rumble(level, nodes, sources);
    if (this.layers.hum) this.hum(level, nodes, sources);
    if (this.layers.buzz) this.buzz(level, nodes, sources);
    return { nodes, sources, level };
  }

  private rumble(level: GainNode, nodes: AudioNode[], sources: AudioScheduledSourceNode[]) {
    const rumble = this.src(this.m.kit.brown, nodes, sources, 1.7);
    const hp = this.filter("highpass", 30, 0.7, nodes);
    const lp = this.filter("lowpass", 240, 0.5, nodes);
    const rg = this.gainNode(dbToGain(ROOM.rumbleDb + ROOM_TRIM_DB.rumble) / 0.5, nodes);
    rumble.connect(hp);
    hp.connect(lp);
    lp.connect(rg);
    rg.connect(level);
  }

  private hum(level: GainNode, nodes: AudioNode[], sources: AudioScheduledSourceNode[]) {
    const hum = this.node(this.m.ctx.createOscillator(), nodes);
    hum.setPeriodicWave(this.m.kit.mains);
    hum.frequency.value = 50;
    const hg = this.gainNode(dbToGain(ROOM.humDb + ROOM_TRIM_DB.hum) * Math.SQRT2, nodes);
    hum.connect(hg);
    hg.connect(level);
    hum.start();
    sources.push(hum);
  }

  private buzz(level: GainNode, nodes: AudioNode[], sources: AudioScheduledSourceNode[]) {
    const { ctx } = this.m;
    const buzz = this.node(ctx.createOscillator(), nodes);
    buzz.setPeriodicWave(this.m.kit.buzz);
    buzz.frequency.value = 100;
    const bp = this.filter("bandpass", 2100, 0.7, nodes);
    const base = dbToGain(ROOM.buzzDb + ROOM_TRIM_DB.buzz) * 4;
    const bg = this.gainNode(base, nodes);
    buzz.connect(bp);
    bp.connect(bg);
    bg.connect(level);
    buzz.start();
    sources.push(buzz);
    // slow, uneven flutter: two LFOs at unrelated rates move the buzz +-30 %
    for (const [hz, depth] of [
      [0.21, 0.2],
      [0.53, 0.1],
    ] as const) {
      const lfo = this.node(ctx.createOscillator(), nodes);
      lfo.frequency.value = hz;
      const d = this.gainNode(base * depth, nodes);
      lfo.connect(d);
      d.connect(bg.gain);
      lfo.start();
      sources.push(lfo);
    }
  }
}

/**
 * Air moving past the camera: pink noise through a band that opens with
 * speed. Level and brightness follow the camera's speed (set() every few
 * frames); at rest it fades out and its nodes are released.
 */
export class AirBed extends Bed {
  private band: BiquadFilterNode | null = null;
  private quietSince = -1;

  protected build(): Live {
    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const level = this.gainNode(0, nodes);
    level.connect(this.m.air);
    const src = this.src(this.m.kit.pink, nodes, sources, Math.random() * 4);
    const band = this.filter("bandpass", 300, 0.6, nodes);
    const lp = this.filter("lowpass", 5000, 0.5, nodes);
    const g = this.gainNode(dbToGain(AIR_MAX_DB) / 0.5 / 0.45, nodes);
    src.connect(band);
    band.connect(lp);
    lp.connect(g);
    g.connect(level);
    this.band = band;
    return { nodes, sources, level };
  }

  /**
   * `amount` 0..1 (0 is still). Smoothed on the audio clock, so a call every
   * 50 ms is enough and there is no zipper noise.
   */
  set(amount: number, nowMs: number): void {
    const a = Math.min(1, Math.max(0, amount));
    const t = this.m.ctx.currentTime;
    if (a < 0.004) {
      if (!this.live) return;
      if (this.quietSince < 0) this.quietSince = nowMs;
      this.live.level.gain.setTargetAtTime(0, t, 0.12);
      // still for a while: release the nodes
      if (nowMs - this.quietSince > 900) this.kill();
      return;
    }
    this.quietSince = -1;
    if (!this.live) {
      this.live = this.build();
      this.live.level.gain.setValueAtTime(0, t);
    }
    this.live.level.gain.setTargetAtTime(a ** 1.5, t, 0.08);
    this.band?.frequency.setTargetAtTime(260 * 2 ** (a * 2.7), t, 0.1);
  }

  override kill(): void {
    super.kill();
    this.band = null;
    this.quietSince = -1;
  }
}

/**
 * The team radio's two beds. While Chip waits for the model: a faint carrier
 * hiss that breathes. While Chip speaks: band-limited noise whose level
 * follows the mouth shapes (radioSignal.amplitude()), under the data bleeps.
 */
export class RadioCarrier extends Bed {
  protected build(): Live {
    const { ctx, kit } = this.m;
    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const level = this.gainNode(0, nodes);
    level.connect(this.m.radio);
    const src = this.src(kit.white, nodes, sources, Math.random() * 2);
    const hp = this.filter("highpass", 450, 0.7, nodes);
    const lp = this.filter("lowpass", 2600, 0.7, nodes);
    const base = dbToGain(CARRIER_DB) / 0.5 / 0.44;
    const g = this.gainNode(base, nodes);
    src.connect(hp);
    hp.connect(lp);
    lp.connect(g);
    g.connect(level);
    const lfo = this.node(ctx.createOscillator(), nodes);
    lfo.frequency.value = 0.6;
    const d = this.gainNode(base * 0.25, nodes);
    lfo.connect(d);
    d.connect(g.gain);
    lfo.start();
    sources.push(lfo);
    return { nodes, sources, level };
  }
}

export class RadioVoice extends Bed {
  private shaper: GainNode | null = null;

  protected build(): Live {
    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const level = this.gainNode(0, nodes);
    level.connect(this.m.radio);
    const src = this.src(this.m.kit.white, nodes, sources, Math.random() * 2);
    const bp = this.filter("bandpass", 1150, 0.9, nodes);
    const shaper = this.gainNode(0, nodes);
    const g = this.gainNode(dbToGain(VOICE_DB) / 0.5 / 0.36, nodes);
    src.connect(bp);
    bp.connect(shaper);
    shaper.connect(g);
    g.connect(level);
    this.shaper = shaper;
    return { nodes, sources, level };
  }

  /** Follow the trace amplitude (0..1), from now or from audio time `at` (offline renders). */
  follow(amplitude: number, at = this.m.ctx.currentTime): void {
    if (!this.shaper) return;
    holdParam(this.shaper.gain, at);
    this.shaper.gain.setTargetAtTime(Math.min(1, Math.max(0, amplitude)), at, 0.018);
  }

  override kill(): void {
    super.kill();
    this.shaper = null;
  }
}
