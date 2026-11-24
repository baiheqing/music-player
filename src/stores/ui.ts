import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PlayRecord, ThemeMode, ViewId } from '@shared/types';

interface UiState {
  theme: ThemeMode;
  view: ViewId;
  query: string;
  recent: PlayRecord[];
  setTheme: (theme: ThemeMode) => void;
  setView: (view: ViewId) => void;
  setQuery: (query: string) => void;
  recordPlay: (trackId: string) => void;
  clearRecent: () => void;
}

const RECENT_LIMIT = 200;

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      theme: 'dark',
      view: 'songs',
      query: '',
      recent: [],
      setTheme: (theme) => set({ theme }),
      setView: (view) => set({ view }),
      setQuery: (query) => set({ query }),
      recordPlay: (trackId) =>
        set((state) => {
          const withoutCurrent = state.recent.filter((entry) => entry.id !== trackId);
          return {
            recent: [{ id: trackId, playedAt: Date.now() }, ...withoutCurrent].slice(0, RECENT_LIMIT),
          };
        }),
      clearRecent: () => set({ recent: [] }),
    }),
    { name: 'resonance.ui', partialize: (state) => ({ theme: state.theme, recent: state.recent }) },
  ),
);
