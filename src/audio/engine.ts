/**
 * Single HTMLAudioElement for the whole app. Chromium decodes MP3, AAC,
 * FLAC, WAV and OGG natively, which covers the target formats without any
 * native dependency. The custom `music://` protocol serves the bytes and
 * supports HTTP range requests so seeking stays instant.
 */
class AudioEngine {
  private readonly element: HTMLAudioElement;

  onTime: ((seconds: number) => void) | null = null;
  onDuration: ((seconds: number) => void) | null = null;
  onEnded: (() => void) | null = null;
  onError: ((message: string) => void) | null = null;
  onStalled: ((stalled: boolean) => void) | null = null;

  constructor() {
    this.element = new Audio();
    this.element.preload = 'auto';
    // Required for Web Audio: without it Chromium treats `music://` media as
    // cross-origin and the mixer would output silence.
    this.element.crossOrigin = 'anonymous';

    this.element.addEventListener('timeupdate', () => {
      this.onTime?.(this.element.currentTime);
    });
    this.element.addEventListener('durationchange', () => {
      const duration = this.element.duration;
      this.onDuration?.(Number.isFinite(duration) ? duration : 0);
    });
    this.element.addEventListener('ended', () => {
      this.onEnded?.();
    });
    this.element.addEventListener('waiting', () => this.onStalled?.(true));
    this.element.addEventListener('playing', () => this.onStalled?.(false));
    this.element.addEventListener('canplay', () => this.onStalled?.(false));

    this.element.addEventListener('error', () => {
      const mediaError = this.element.error;
      const message =
        mediaError?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
          ? '浏览器无法解码该文件的编码格式'
          : mediaError?.code === MediaError.MEDIA_ERR_NETWORK
            ? '读取音频数据失败'
            : '播放出错';
      this.onError?.(message);
    });
  }

  get currentTime(): number {
    return this.element.currentTime;
  }

  /** The shared media element, for attaching the Web Audio mixer graph. */
  get mediaElement(): HTMLAudioElement {
    return this.element;
  }

  load(url: string, autoplay: boolean): void {
    this.element.src = url;
    if (autoplay) void this.element.play().catch(() => undefined);
  }

  play(): void {
    void this.element.play().catch(() => undefined);
  }

  pause(): void {
    this.element.pause();
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    this.element.currentTime = Math.max(0, seconds);
  }

  setVolume(volume: number, muted: boolean): void {
    this.element.volume = Math.min(1, Math.max(0, volume));
    this.element.muted = muted;
  }

  unload(): void {
    this.element.pause();
    this.element.removeAttribute('src');
    this.element.load();
  }
}

export const engine = new AudioEngine();
