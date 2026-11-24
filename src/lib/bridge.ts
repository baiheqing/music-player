import { NATIVE_PLAYABLE_EXTENSIONS } from '@shared/constants';

export function bridge() {
  if (typeof window === 'undefined' || !window.resonance) {
    throw new Error('Resonance bridge unavailable outside the Electron shell');
  }
  return window.resonance;
}

export function coverUrl(cover: string | null): string | null {
  return cover ? `music://cover/${cover}` : null;
}

export function streamUrl(filePath: string): string {
  return `music://stream?src=${encodeURIComponent(filePath)}`;
}

/** True when the file needs the FFmpeg fallback before it can be played. */
export function needsTranscode(filePath: string): boolean {
  const dot = filePath.lastIndexOf('.');
  if (dot < 0) return true;
  const extension = filePath.slice(dot + 1).toLowerCase();
  return !NATIVE_PLAYABLE_EXTENSIONS.has(extension);
}
