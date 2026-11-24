import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type {
  AppInfo,
  DecoderInfo,
  LibrarySnapshot,
  PlaybackStatus,
  ScanProgress,
  ScanResult,
  TranscodeProgress,
  TranscodeResult,
} from '@shared/types';
import { decoderInfo, transcodeToCache } from '../decoder/ffmpeg';
import { pruneCovers, scanLibrary } from '../library/scanner';
import {
  ensureDataDirs,
  isUnderKnownRoots,
  readLibrary,
  userDataRoot,
  writeLibrary,
} from '../library/store';
import { updateTrayStatus } from '../tray';

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload);
  }
}

function registerAppIpc(): void {
  ipcMain.handle('app:info', (): AppInfo => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    userDataPath: userDataRoot(),
  }));
}

function registerLibraryIpc(): void {
  ipcMain.handle('library:snapshot', (): Promise<LibrarySnapshot> => readLibrary());

  ipcMain.handle('library:choose-folders', async (): Promise<string[] | null> => {
    const window = BrowserWindow.getFocusedWindow();
    const options = {
      title: '选择音乐文件夹',
      properties: ['openDirectory', 'multiSelections'] as Array<
        'openDirectory' | 'multiSelections'
      >,
      buttonLabel: '添加',
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : result.filePaths;
  });

  ipcMain.handle('library:reveal', async (_event, filePath: string): Promise<boolean> => {
    if (typeof filePath !== 'string' || filePath.length === 0) return false;
    shell.showItemInFolder(filePath);
    return true;
  });

  ipcMain.handle(
    'library:scan',
    async (_event, roots: string[]): Promise<ScanResult> => {
      await ensureDataDirs();
      const startedAt = Date.now();
      const previous = await readLibrary();
      const cleanRoots = Array.isArray(roots)
        ? roots.filter((root) => typeof root === 'string' && root.length > 0)
        : [];

      const onProgress = (progress: ScanProgress) => broadcast('library:progress', progress);
      const outcome = await scanLibrary(cleanRoots, previous.tracks, onProgress);

      const snapshot: LibrarySnapshot = {
        version: 1,
        roots: cleanRoots,
        tracks: outcome.tracks,
        scannedAt: Date.now(),
      };
      await writeLibrary(snapshot);
      await pruneCovers(snapshot.tracks);

      broadcast('library:progress', {
        phase: 'saving',
        processed: snapshot.tracks.length,
        total: snapshot.tracks.length,
        parsed: 0,
        currentFile: null,
      });

      return {
        snapshot,
        added: outcome.added,
        updated: outcome.updated,
        removed: outcome.removed,
        skipped: outcome.skipped,
        durationMs: Date.now() - startedAt,
      };
    },
  );

  ipcMain.handle('library:remove-root', async (_event, root: string): Promise<LibrarySnapshot> => {
    const snapshot = await readLibrary();
    const normalized = path.win32.normalize(root).toLowerCase();
    const roots = snapshot.roots.filter((entry) => path.win32.normalize(entry).toLowerCase() !== normalized);
    const tracks = snapshot.tracks.filter(
      (track) => !path.win32.normalize(track.path).toLowerCase().startsWith(normalized),
    );
    const next: LibrarySnapshot = { ...snapshot, roots, tracks };
    await writeLibrary(next);
    await pruneCovers(next.tracks);
    return next;
  });
}

function registerDecoderIpc(): void {
  ipcMain.handle('decoder:info', (): Promise<DecoderInfo> => decoderInfo());

  ipcMain.handle(
    'decoder:transcode',
    async (_event, filePath: string, duration: number): Promise<TranscodeResult> => {
      if (typeof filePath !== 'string' || filePath.length === 0) {
        throw new Error('无效的文件路径');
      }
      // Only library files may be decoded; never let the renderer point the
      // decoder at arbitrary paths on disk.
      if (!isUnderKnownRoots(filePath)) {
        throw new Error('该文件不在曲库目录中');
      }
      const seconds =
        typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? duration : 0;
      return transcodeToCache(filePath, seconds, (progress: TranscodeProgress) => {
        broadcast('decoder:progress', progress);
      });
    },
  );
}

function registerPlayerIpc(): void {
  ipcMain.on('player:sync-status', (_event, status: Partial<PlaybackStatus>) => {
    if (!status || typeof status !== 'object') return;
    updateTrayStatus({
      hasTrack: Boolean(status.hasTrack),
      title: typeof status.title === 'string' ? status.title : '',
      artist: typeof status.artist === 'string' ? status.artist : '',
      isPlaying: Boolean(status.isPlaying),
    });
  });
}

function registerWindowIpc(): void {
  ipcMain.handle('window:set-titlebar', (_event, options: { color: string; symbolColor: string }) => {
    const window = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    if (!window || typeof window.setTitleBarOverlay !== 'function') return false;
    if (process.platform !== 'win32') return false;
    window.setTitleBarOverlay({
      color: options.color,
      symbolColor: options.symbolColor,
      height: 44,
    });
    return true;
  });
}

export function registerIpcHandlers(): void {
  registerAppIpc();
  registerLibraryIpc();
  registerDecoderIpc();
  registerPlayerIpc();
  registerWindowIpc();
}
