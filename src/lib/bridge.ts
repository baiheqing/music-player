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
