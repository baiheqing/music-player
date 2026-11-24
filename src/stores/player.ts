import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { engine } from '@/audio/engine';
import { streamUrl } from '@/lib/bridge';
import { useUi } from '@/stores/ui';
import type { RepeatMode, Track } from '@shared/types';

interface PlayerState {
  queue: Track[];
  index: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  error: string | null;
  stalled: boolean;

  playTracks: (tracks: Track[], startIndex?: number) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMuted: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  dismissError: () => void;
  playAt: (index: number, autoplay: boolean) => void;
}

export const usePlayer = create<PlayerState>()(
  persist(
    (set, get) => ({
      queue: [],
      index: -1,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      volume: 0.8,
      muted: false,
      shuffle: false,
      repeat: 'off',
      error: null,
      stalled: false,

      playAt: (index, autoplay) => {
        const { queue } = get();
        const track = queue[index];
        if (!track) return;
        set({
          index,
          currentTime: 0,
          duration: track.duration || 0,
          error: null,
          isPlaying: autoplay,
        });
        engine.load(streamUrl(track.path), autoplay);
        if (autoplay) useUi.getState().recordPlay(track.id);
      },

      playTracks: (tracks, startIndex = 0) => {
        if (tracks.length === 0) return;
        const clamped = Math.min(Math.max(startIndex, 0), tracks.length - 1);
        set({ queue: tracks });
        get().playAt(clamped, true);
      },

      toggle: () => {
        const { queue, index, isPlaying } = get();
        const track = queue[index];
        if (!track) return;
        if (isPlaying) {
          engine.pause();
          set({ isPlaying: false });
          return;
        }
        engine.play();
        set({ isPlaying: true, error: null });
        useUi.getState().recordPlay(track.id);
      },

      next: () => {
        const { queue, index, shuffle, repeat } = get();
        if (queue.length === 0) return;

        if (shuffle && queue.length > 1) {
          let candidate = index;
          while (candidate === index) {
            candidate = Math.floor(Math.random() * queue.length);
          }
          get().playAt(candidate, true);
          return;
        }

        const nextIndex = index + 1;
        if (nextIndex >= queue.length) {
          if (repeat === 'all') {
            get().playAt(0, true);
            return;
          }
          engine.pause();
          engine.seek(0);
          set({ isPlaying: false, currentTime: 0 });
          return;
        }
        get().playAt(nextIndex, true);
      },

      previous: () => {
        const { queue, index, currentTime } = get();
        if (queue.length === 0) return;
        if (currentTime > 3 || index <= 0) {
          engine.seek(0);
          set({ currentTime: 0 });
          return;
        }
        get().playAt(index - 1, true);
      },

      seek: (seconds) => {
        engine.seek(seconds);
        set({ currentTime: seconds });
      },

      setVolume: (volume) => {
        set({ volume: Math.min(1, Math.max(0, volume)) });
      },

      toggleMuted: () => set((state) => ({ muted: !state.muted })),
      toggleShuffle: () => set((state) => ({ shuffle: !state.shuffle })),
      cycleRepeat: () =>
        set((state) => ({
          repeat: state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off',
        })),
      dismissError: () => set({ error: null }),
    }),
    {
      name: 'resonance.player',
      partialize: (state) => ({
        volume: state.volume,
        muted: state.muted,
        shuffle: state.shuffle,
        repeat: state.repeat,
      }),
    },
  ),
);

let bound = false;

/** Wire the audio element to the store. Call once when the app mounts. */
export function bindEngine(): () => void {
  if (bound) return () => undefined;
  bound = true;

  engine.onTime = (seconds) => {
    if (usePlayer.getState().isPlaying) usePlayer.setState({ currentTime: seconds });
  };
  engine.onDuration = (seconds) => usePlayer.setState({ duration: seconds });
  engine.onEnded = () => {
    if (usePlayer.getState().repeat === 'one') {
      engine.seek(0);
      engine.play();
      return;
    }
    usePlayer.getState().next();
  };
  engine.onError = (message) => {
    usePlayer.setState({ error: message, isPlaying: false });
  };
  engine.onStalled = (stalled) => usePlayer.setState({ stalled });

  usePlayer.subscribe((state, previous) => {
    if (state.volume !== previous.volume || state.muted !== previous.muted) {
      engine.setVolume(state.volume, state.muted);
    }
  });

  const { volume, muted } = usePlayer.getState();
  engine.setVolume(volume, muted);

  return () => {
    bound = false;
  };
}
