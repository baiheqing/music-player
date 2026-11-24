import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_MIXER, EQ_BANDS, MIXER_RANGE, flatGains } from '@/audio/mixer';

export type PresetId = 'flat' | 'pop' | 'rock' | 'classical' | 'vocal' | 'bass';
export type MixerPresetId = PresetId | 'custom';

export interface MixerPreset {
  id: PresetId;
  label: string;
  /** Compensation baked into the preset so boosted curves do not clip. */
  preamp: number;
  gains: number[];
}

/**
 * Gentle tone curves, not extreme smiley faces: +/-7 dB at the edges, and a
 * matching negative preamp wherever the curve adds energy.
 */
export const PRESETS: MixerPreset[] = [
  { id: 'flat', label: '平直', preamp: 0, gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'pop', label: '流行', preamp: -2, gains: [1, 3, 4, 2, -1, -1, 0, 2, 3, 2] },
  { id: 'rock', label: '摇滚', preamp: -3, gains: [5, 4, 2, 0, -1, 0, 1, 3, 4, 4] },
  { id: 'classical', label: '古典', preamp: -1, gains: [3, 2, 1, 0, -1, -1, 0, 1, 2, 3] },
  { id: 'vocal', label: '人声', preamp: -2, gains: [-3, -2, 0, 2, 4, 4, 3, 1, -1, -2] },
  { id: 'bass', label: '低频增强', preamp: -4, gains: [7, 6, 4, 2, 0, 0, 0, 0, 1, 1] },
];

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));

interface MixerState {
  enabled: boolean;
  preamp: number;
  balance: number;
  gains: number[];
  preset: MixerPresetId;

  setGain: (index: number, gain: number) => void;
  setPreamp: (db: number) => void;
  setBalance: (balance: number) => void;
  applyPreset: (id: PresetId) => void;
  setEnabled: (enabled: boolean) => void;
  reset: () => void;
}

export const useMixer = create<MixerState>()(
  persist(
    (set) => ({
      ...DEFAULT_MIXER,
      gains: flatGains(),
      preset: 'flat',

      setGain: (index, gain) =>
        set((state) => {
          if (index < 0 || index >= EQ_BANDS.length) return {};
          const gains = state.gains.slice();
          gains[index] = clamp(gain, -MIXER_RANGE, MIXER_RANGE);
          return { gains, preset: 'custom' };
        }),

      setPreamp: (db) => set({ preamp: clamp(db, -MIXER_RANGE, MIXER_RANGE) }),
      setBalance: (balance) => set({ balance: clamp(balance, -1, 1) }),

      applyPreset: (id) => {
        const preset = PRESETS.find((entry) => entry.id === id);
        if (!preset) return;
        set({ preset: preset.id, preamp: preset.preamp, gains: [...preset.gains] });
      },

      setEnabled: (enabled) => set({ enabled }),

      reset: () =>
        set({
          enabled: true,
          preset: 'flat',
          preamp: 0,
          balance: 0,
          gains: flatGains(),
        }),
    }),
    {
      name: 'resonance.mixer',
      version: 1,
      partialize: (state) => ({
        enabled: state.enabled,
        preamp: state.preamp,
        balance: state.balance,
        gains: state.gains,
        preset: state.preset,
      }),
      // A saved profile from an older band count must never leave a stage
      // without a value, so normalise every field on rehydrate.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<MixerState>;
        return {
          ...current,
          enabled: typeof saved.enabled === 'boolean' ? saved.enabled : current.enabled,
          preamp: clamp(Number(saved.preamp ?? 0), -MIXER_RANGE, MIXER_RANGE),
          balance: clamp(Number(saved.balance ?? 0), -1, 1),
          gains: EQ_BANDS.map((_, index) =>
            clamp(Number(saved.gains?.[index] ?? 0), -MIXER_RANGE, MIXER_RANGE),
          ),
          preset: saved.preset ?? current.preset,
        };
      },
    },
  ),
);
