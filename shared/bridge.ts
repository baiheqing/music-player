import type { AppInfo, LibrarySnapshot, ScanProgress, ScanResult } from './types';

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
  window: {
    setTitleBar(options: TitleBarOptions): Promise<boolean>;
  };
}
