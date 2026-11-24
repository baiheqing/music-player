import path from 'node:path';
import { statSync } from 'node:fs';
import { app, BrowserWindow, protocol, shell } from 'electron';
import { registerIpcHandlers } from './ipc';
import { registerAppProtocols } from './protocol';
import { isTranscodedFile, pruneTranscodeCache, transcodeToCache } from './decoder/ffmpeg';
import { coversDir, ensureDataDirs, isUnderKnownRoots, readLibrary } from './library/store';

const DEV_URL = process.env.RSBUILD_DEV_URL;

// Custom schemes must be registered before `app.ready`.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'music',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

let mainWindow: BrowserWindow | null = null;

const distDir = path.resolve(__dirname, '..', 'dist');

function resolveStartUrl(): string {
  if (DEV_URL) return DEV_URL;
  return 'app://bundle/index.html';
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#101114',
    title: 'Resonance',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#101114',
      symbolColor: '#9BA0A9',
      height: 44,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  if (process.env.SMOKE_TEST === '1') {
    const webContents = mainWindow.webContents;
    webContents.once('did-finish-load', () => {
      void (async () => {
        try {
          const state = (await webContents.executeJavaScript(`(() => ({
            title: document.title,
            mounted: (document.querySelector('#root')?.childElementCount ?? 0) > 0,
          }))()`)) as { title: string; mounted: boolean };
          console.log('[smoke] render:', JSON.stringify(state));
          if (!state.mounted || state.title !== 'Resonance') {
            console.error('[smoke] 渲染层未正确挂载');
            app.exit(1);
            return;
          }

          // Optional end-to-end check of the FFmpeg fallback: the first call
          // must transcode, the second must hit the cache.
          const probe = process.env.SMOKE_TRANSCODE;
          if (probe) {
            const first = await transcodeToCache(probe, 3, () => undefined);
            const second = await transcodeToCache(probe, 3, () => undefined);
            console.log(
              '[smoke] transcode:',
              JSON.stringify({
                firstCached: first.cached,
                secondCached: second.cached,
                bytes: statSync(first.path).size,
              }),
            );
            if (!second.cached || statSync(first.path).size < 1024) {
              console.error('[smoke] 转码缓存行为异常');
              app.exit(1);
              return;
            }

            // The cached FLAC must be playable through `music://stream`, which
            // also proves the transcode directory passes the path allowlist.
            const playback = (await webContents.executeJavaScript(`(() => new Promise((resolve) => {
              const audio = new Audio();
              audio.preload = 'metadata';
              const timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), 8000);
              audio.onloadedmetadata = () => {
                clearTimeout(timer);
                resolve({ ok: true, duration: audio.duration });
              };
              audio.onerror = () => {
                clearTimeout(timer);
                resolve({ ok: false, reason: 'media-error:' + (audio.error?.code ?? 'unknown') });
              };
              audio.src = ${JSON.stringify(`music://stream?src=${encodeURIComponent(first.path)}`)};
            }))()`)) as { ok: boolean; duration?: number; reason?: string };
            console.log('[smoke] decode:', JSON.stringify(playback));
            if (!playback.ok) {
              console.error('[smoke] 转码结果无法通过 music:// 播放');
              app.exit(1);
              return;
            }
          }

          console.log('[smoke] window ready');
          setTimeout(() => app.exit(0), 800);
        } catch (error) {
          console.error('[smoke] 检查失败:', error);
          app.exit(1);
        }
      })();
    });
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('app://');
    if (!allowed) event.preventDefault();
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[main] renderer gone:', details.reason);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(resolveStartUrl());
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    await ensureDataDirs();
    // Warm the roots cache so `music://stream` can authorise paths synchronously.
    await readLibrary();
    void pruneTranscodeCache();
    registerAppProtocols({
      distDir,
      coverDir: coversDir(),
      isAllowedAudioPath: (filePath) => isUnderKnownRoots(filePath) || isTranscodedFile(filePath),
    });
    registerIpcHandlers();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
