import type {
  AppInfo,
  DecoderInfo,
  LibrarySnapshot,
  ScanProgress,
  ScanResult,
  TranscodeProgress,
  TranscodeResult,
} from './types';

/** Payload for the native Windows title bar overlay, kept in sync with the theme. */
export interface TitleBarOptions {
  color: string;
  symbolColor: string;
}

/** The only surface the renderer can talk to the main process through. */
export interface ResonanceBridge {
  app: {
    info(): Promise<AppInfo>;
  };
  library: {
    snapshot(): Promise<LibrarySnapshot>;
    chooseFolders(): Promise<string[] | null>;
    scan(roots: string[]): Promise<ScanResult>;
    removeRoot(root: string): Promise<LibrarySnapshot>;
    reveal(filePath: string): Promise<boolean>;
    onProgress(callback: (progress: ScanProgress) => void): () => void;
  };
  decoder: {
    info(): Promise<DecoderInfo>;
    /** Decode a non-native format into a cached FLAC and return its path. */
    transcode(filePath: string, duration: number): Promise<TranscodeResult>;
    onProgress(callback: (progress: TranscodeProgress) => void): () => void;
  };
  window: {
    setTitleBar(options: TitleBarOptions): Promise<boolean>;
  };
}
