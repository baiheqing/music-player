import { create } from 'zustand';
import { bridge } from '@/lib/bridge';
import type { LibrarySnapshot, ScanProgress, ScanResult, Track } from '@shared/types';

interface LibraryState {
  initialized: boolean;
  loading: boolean;
  tracks: Track[];
  roots: string[];
  scannedAt: number;
  scanning: ScanProgress | null;
  lastResult: ScanResult | null;
  error: string | null;

  initialize: () => Promise<void>;
  chooseAndAddFolders: () => Promise<void>;
  rescan: () => Promise<void>;
  removeRoot: (root: string) => Promise<void>;
  dismissResult: () => void;
  dismissError: () => void;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '发生未知错误';
}

export const useLibrary = create<LibraryState>()((set, get) => ({
  initialized: false,
  loading: false,
  tracks: [],
  roots: [],
  scannedAt: 0,
  scanning: null,
  lastResult: null,
  error: null,

  initialize: async () => {
    if (get().initialized || get().loading) return;
    set({ loading: true });
    try {
      const snapshot = await bridge().library.snapshot();
      set({
        initialized: true,
        tracks: snapshot.tracks,
        roots: snapshot.roots,
        scannedAt: snapshot.scannedAt,
      });
    } catch (error) {
      set({ error: toErrorMessage(error) });
    } finally {
      set({ loading: false });
    }
  },

  chooseAndAddFolders: async () => {
    const chosen = await bridge().library.chooseFolders();
    if (!chosen || chosen.length === 0) return;
    const merged = Array.from(new Set([...get().roots, ...chosen]));
    set({ roots: merged, scanning: { phase: 'walking', processed: 0, total: 0, parsed: 0, currentFile: null } });
    try {
      const result = await bridge().library.scan(merged);
      set({
        tracks: result.snapshot.tracks,
        roots: result.snapshot.roots,
        scannedAt: result.snapshot.scannedAt,
        lastResult: result,
        scanning: null,
      });
    } catch (error) {
      set({ error: toErrorMessage(error), scanning: null });
    }
  },

  rescan: async () => {
    if (get().roots.length === 0) return;
    set({ scanning: { phase: 'walking', processed: 0, total: 0, parsed: 0, currentFile: null } });
    try {
      const result = await bridge().library.scan(get().roots);
      set({
        tracks: result.snapshot.tracks,
        roots: result.snapshot.roots,
        scannedAt: result.snapshot.scannedAt,
        lastResult: result,
        scanning: null,
      });
    } catch (error) {
      set({ error: toErrorMessage(error), scanning: null });
    }
  },

  removeRoot: async (root) => {
    try {
      const snapshot: LibrarySnapshot = await bridge().library.removeRoot(root);
      set({ roots: snapshot.roots, tracks: snapshot.tracks, scannedAt: snapshot.scannedAt });
    } catch (error) {
      set({ error: toErrorMessage(error) });
    }
  },

  dismissResult: () => set({ lastResult: null }),
  dismissError: () => set({ error: null }),
}));

/** Subscribe to main-process scan progress. Call once on mount. */
export function subscribeScanProgress(): () => void {
  return bridge().library.onProgress((progress) => {
    useLibrary.setState({ scanning: progress });
  });
}
