import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { engine } from '@/audio/engine';
import { mixer } from '@/audio/mixer';
import { bridge, needsTranscode, streamUrl } from '@/lib/bridge';
import { useMixer } from '@/stores/mixer';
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
  /** True while an unsupported format is being decoded through FFmpeg. */
  transcoding: boolean;
  /** 0..1 progress of the running transcode. */
  transcodeRatio: number;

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

/** Guards against a slow transcode finishing after the user moved on. */
let loadSequence = 0;

function describeIpcError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/, '')
    .replace(/^Error:\s*/, '');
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
      transcoding: false,
      transcodeRatio: 0,

      playAt: (index, autoplay) => {
        const { queue } = get();
        const track = queue[index];
        if (!track) return;

        const token = ++loadSequence;
        const fallback = needsTranscode(track.path);

        set({
          index,
          currentTime: 0,
          duration: track.duration || 0,
          error: null,
          isPlaying: autoplay && !fallback,
          transcoding: fallback,
          transcodeRatio: 0,
        });

        if (!fallback) {
          engine.load(streamUrl(track.path), autoplay);
          if (autoplay) useUi.getState().recordPlay(track.id);
          return;
        }

        // Chromium cannot decode this container: run the FFmpeg fallback once,
        // then play the cached FLAC through the normal streaming path.
        void (async () => {
          try {
            const result = await bridge().decoder.transcode(track.path, track.duration || 0);
            if (token !== loadSequence) return;
            set({ transcoding: false, transcodeRatio: 1, isPlaying: autoplay });
            engine.load(streamUrl(result.path), autoplay);
            if (autoplay) useUi.getState().recordPlay(track.id);
          } catch (error) {
            if (token !== loadSequence) return;
            set({
              transcoding: false,
              transcodeRatio: 0,
              isPlaying: false,
              error: `无法解码「${track.title}」：${describeIpcError(error)}`,
            });
          }
        })();
      },

      playTracks: (tracks, startIndex = 0) => {
        if (tracks.length === 0) return;
        const clamped = Math.min(Math.max(startIndex, 0), tracks.length - 1);
        set({ queue: tracks });
        get().playAt(clamped, true);
      },

      toggle: () => {
        const { queue, index, isPlaying, transcoding } = get();
        const track = queue[index];
        if (!track || transcoding) return;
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
        if (get().transcoding) return;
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

  const stopTranscodeProgress = bridge().decoder.onProgress((progress) => {
    if (!usePlayer.getState().transcoding) return;
    if (progress.ratio >= 0) usePlayer.setState({ transcodeRatio: progress.ratio });
  });

  // Tray transport: menu clicks arrive as commands, never as direct audio control.
  const stopTrayCommands = bridge().player.onCommand((command) => {
    const player = usePlayer.getState();
    if (command === 'toggle') player.toggle();
    else if (command === 'next') player.next();
    else if (command === 'previous') player.previous();
  });

  // Push what the tray menu needs, but only when it actually changed: the
  // store ticks on every timeupdate and this must not cross IPC 4x a second.
  let lastStatus = '';
  const syncTrayStatus = () => {
    const state = usePlayer.getState();
    const track = state.queue[state.index];
    const status = {
      hasTrack: Boolean(track),
      title: track?.title ?? '',
      artist: track?.artist ?? '',
      isPlaying: state.isPlaying,
    };
    const key = `${status.hasTrack}|${status.isPlaying}|${status.title}|${status.artist}`;
    if (key === lastStatus) return;
    lastStatus = key;
    bridge().player.syncStatus(status);
  };
  syncTrayStatus();
  const unsubscribeTrayStatus = usePlayer.subscribe(syncTrayStatus);

  usePlayer.subscribe((state, previous) => {
    if (state.volume !== previous.volume || state.muted !== previous.muted) {
      engine.setVolume(state.volume, state.muted);
    }
  });

  // Mixer: the graph must exist before the element plays, and a failure here
  // must never break playback — an unattached element still outputs audio.
  try {
    mixer.attach(engine.mediaElement);
  } catch (error) {
    console.error('[mixer] 初始化失败，音频将直通输出', error);
  }
  const applyMixer = (state: ReturnType<typeof useMixer.getState>) => {
    mixer.apply({
      enabled: state.enabled,
      preamp: state.preamp,
      balance: state.balance,
      gains: state.gains,
    });
  };
  applyMixer(useMixer.getState());
  const unsubscribeMixer = useMixer.subscribe(applyMixer);

  const { volume, muted } = usePlayer.getState();
  engine.setVolume(volume, muted);

  return () => {
    stopTranscodeProgress();
    stopTrayCommands();
    unsubscribeTrayStatus();
    unsubscribeMixer();
    bound = false;
  };
}
