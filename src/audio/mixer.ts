/**
 * Web Audio graph for the mixer.
 *
 * The whole app shares one `HTMLAudioElement`, so the graph is built once and
 * stays connected for the lifetime of the window:
 *
 *   <audio> → MediaElementSource → preamp → 10× peaking EQ → balance → analyser → out
 *
 * Volume and mute stay on the element itself (cheap, keyboard-friendly); the
 * mixer only shapes tone. A disabled mixer writes flat values instead of
 * bypassing the graph, which keeps A/B comparison click-free.
 */

export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

/** Boost/cut limit for every gain stage, in dB. */
export const MIXER_RANGE = 12;

export interface MixerSettings {
  enabled: boolean;
  /** Preamp gain in dB; negative values buy headroom for boosted bands. */
  preamp: number;
  /** -1 = hard left, 1 = hard right. */
  balance: number;
  /** dB per EQ band, aligned with `EQ_BANDS`. */
  gains: number[];
}

export function flatGains(): number[] {
  return EQ_BANDS.map(() => 0);
}

export const DEFAULT_MIXER: MixerSettings = {
  enabled: true,
  preamp: 0,
  balance: 0,
  gains: flatGains(),
};

const dbToLinear = (db: number) => 10 ** (db / 20);

/** Time constant for parameter ramps; long enough to avoid zipper noise. */
const RAMP_SECONDS = 0.02;

class MixerGraph {
  private ctx: AudioContext | null = null;
  private preampNode: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private panner: StereoPannerNode | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Float32Array<ArrayBuffer> | null = null;
  private settings: MixerSettings = DEFAULT_MIXER;

  get ready(): boolean {
    return this.ctx !== null;
  }

  get state(): AudioContextState | 'unavailable' {
    return this.ctx?.state ?? 'unavailable';
  }

  /**
   * Builds the graph. Must run before the element starts playing, otherwise
   * Chromium re-routes its output mid-playback.
   */
  attach(element: HTMLAudioElement): void {
    if (this.ctx) return;

    const ctx = new AudioContext({ latencyHint: 'playback' });
    const source = ctx.createMediaElementSource(element);
    const preamp = ctx.createGain();
    // Broad Q: these are tone-shaping bands, not surgical notches.
    const filters = EQ_BANDS.map((frequency) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = frequency;
      filter.Q.value = 1.1;
      filter.gain.value = 0;
      return filter;
    });
    const panner = ctx.createStereoPanner();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.5;

    let node: AudioNode = source;
    node.connect(preamp);
    node = preamp;
    for (const filter of filters) {
      node.connect(filter);
      node = filter;
    }
    node.connect(panner);
    panner.connect(analyser);
    analyser.connect(ctx.destination);

    this.ctx = ctx;
    this.preampNode = preamp;
    this.filters = filters;
    this.panner = panner;
    this.analyser = analyser;

    // The graph now owns the element's output: a suspended context is silence,
    // not a pass-through, so resume eagerly and again on every play.
    void this.resume();
    element.addEventListener('play', () => void this.resume());

    this.apply(this.settings);
  }

  async resume(): Promise<void> {
    if (this.ctx?.state === 'suspended') {
      await this.ctx.resume().catch(() => undefined);
    }
  }

  apply(settings: MixerSettings): void {
    this.settings = settings;
    if (!this.ctx || !this.preampNode || !this.panner) return;

    const now = this.ctx.currentTime;
    const active = settings.enabled;

    this.preampNode.gain.setTargetAtTime(
      active ? dbToLinear(settings.preamp) : 1,
      now,
      RAMP_SECONDS,
    );
    for (let index = 0; index < this.filters.length; index += 1) {
      const filter = this.filters[index];
      if (!filter) continue;
      const target = active ? (settings.gains[index] ?? 0) : 0;
      filter.gain.setTargetAtTime(target, now, RAMP_SECONDS);
    }
    this.panner.pan.setTargetAtTime(active ? settings.balance : 0, now, RAMP_SECONDS);
  }

  /** Output level mapped to 0..1 over a -60..0 dBFS scale, for the VU meter. */
  level(): number {
    const analyser = this.analyser;
    if (!analyser || this.ctx?.state !== 'running') return 0;

    this.samples ??= new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
    const buffer = this.samples;
    analyser.getFloatTimeDomainData(buffer);

    let sum = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      const value = buffer[index] ?? 0;
      sum += value * value;
    }
    const rms = Math.sqrt(sum / buffer.length);
    if (!(rms > 0)) return 0;

    const db = 20 * Math.log10(rms);
    return Math.min(1, Math.max(0, (db + 60) / 60));
  }
}

export const mixer = new MixerGraph();
