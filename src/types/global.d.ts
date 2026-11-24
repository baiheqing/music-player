import type { ResonanceBridge } from '@shared/bridge';

/** Read-only runtime probes for smoke tests and user bug reports. */
export interface ResonanceDiagnostics {
  mixer(): { ready: boolean; state: string; level: number };
}

declare global {
  interface Window {
    resonance: ResonanceBridge;
    resonanceDiagnostics?: ResonanceDiagnostics;
  }
}

export {};
