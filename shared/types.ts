/**
 * Types shared between the Electron main process and the React renderer.
 * Types only: anything with a runtime value belongs in `constants.ts`.
 */

export interface Track {
  /** Stable id derived from the file path. */
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string | null;
  year: number | null;
  trackNo: number | null;
  discNo: number | null;
  /** Seconds. 0 when the header could not be read. */
  duration: number;
  bitrate: number | null;
  sampleRate: number | null;
  codec: string | null;
  lossless: boolean;
  /** Bytes on disk. */
  size: number;
  mtimeMs: number;
  /** Cover id, resolvable through the `music://cover/<id>` scheme. */
  cover: string | null;
  addedAt: number;
}

export interface LibrarySnapshot {
  version: number;
  roots: string[];
  tracks: Track[];
  scannedAt: number;
}

export interface ScanProgress {
  phase: 'walking' | 'parsing' | 'saving';
  processed: number;
  total: number;
  /** Files that were read this run, i.e. not served from the index. */
  parsed: number;
  currentFile: string | null;
}

export interface ScanResult {
  snapshot: LibrarySnapshot;
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  durationMs: number;
}

export interface AppInfo {
  version: string;
  electron: string;
  chrome: string;
  platform: NodeJS.Platform;
  userDataPath: string;
}

export interface AlbumGroup {
  key: string;
  name: string;
  artist: string;
  cover: string | null;
  year: number | null;
  trackCount: number;
  duration: number;
  tracks: Track[];
}

export type RepeatMode = 'off' | 'all' | 'one';

export type ViewId = 'songs' | 'albums' | 'recent';

export interface PlayRecord {
  id: string;
  playedAt: number;
}

export type ThemeMode = 'dark' | 'light';

/** Availability of the optional FFmpeg fallback decoder. */
export interface DecoderInfo {
  available: boolean;
  /** Resolved binary path, or null when nothing usable was found. */
  binary: string | null;
  /** First line of `ffmpeg -version`. */
  version: string | null;
  /** Where the binary came from, useful when troubleshooting a user machine. */
  source: 'env' | 'bundled' | 'system' | null;
}

export interface TranscodeResult {
  /** Absolute path of the cached, natively playable file. */
  path: string;
  /** True when an existing cache entry was reused. */
  cached: boolean;
  /** Wall-clock time spent decoding; 0 for cache hits. */
  durationMs: number;
}

export interface TranscodeProgress {
  /** Source file being decoded. */
  source: string;
  /** 0..1, or -1 when the total duration is unknown. */
  ratio: number;
}

/** What the tray menu needs to render, pushed from the renderer on change. */
export interface PlaybackStatus {
  hasTrack: boolean;
  title: string;
  artist: string;
  isPlaying: boolean;
}

/** Transport actions the tray can trigger in the renderer. */
export type TrayCommand = 'toggle' | 'next' | 'previous';
