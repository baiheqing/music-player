import type { ResonanceBridge } from '@shared/bridge';

declare global {
  interface Window {
    resonance: ResonanceBridge;
  }
}

export {};
