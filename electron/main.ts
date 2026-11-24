import path from 'node:path';
import { statSync } from 'node:fs';
import { app, BrowserWindow, protocol, shell } from 'electron';
import { registerIpcHandlers } from './ipc';
import { registerAppProtocols } from './protocol';
import { isTranscodedFile, pruneTranscodeCache, transcodeToCache } from './decoder/ffmpeg';
import { coversDir, ensureDataDirs, isUnderKnownRoots, readLibrary } from './library/store';
import { createTray, currentTrayStatus, destroyTray, hasTray } from './tray';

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
/** Set only by an explicit quit, so window close can mean "hide to tray". */
let isQuitting = false;

const distDir = path.resolve(__dirname, '..', 'dist');

function resolveStartUrl(): string {
  if (DEV_URL) return DEV_URL;
  return 'app://bundle/index.html';
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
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
    icon: path.resolve(__dirname, '..', 'resources', 'icon.png'),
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

          // Tray round-trip: renderer status must reach the tray, tray commands
          // must reach the renderer, and closing must park instead of destroy.
          if (!hasTray()) {
            console.error('[smoke] 托盘未创建');
            app.exit(1);
            return;
          }

          await webContents.executeJavaScript(
            `window.resonance.player.syncStatus({ hasTrack: true, title: 'Smoke Test', artist: 'Resonance', isPlaying: true })`,
          );
          await new Promise((resolve) => setTimeout(resolve, 120));
          const trayStatus = currentTrayStatus();
          console.log('[smoke] tray-status:', JSON.stringify(trayStatus));
          if (!trayStatus.hasTrack || trayStatus.title !== 'Smoke Test' || !trayStatus.isPlaying) {
            console.error('[smoke] 托盘状态同步失败');
            app.exit(1);
            return;
          }

          await webContents.executeJavaScript(`(() => {
            window.__resonanceCommands = [];
            window.resonance.player.onCommand((command) => window.__resonanceCommands.push(command));
          })()`);
          webContents.send('player:command', 'toggle');
          webContents.send('player:command', 'next');
          await new Promise((resolve) => setTimeout(resolve, 120));
          const received = (await webContents.executeJavaScript(
            'window.__resonanceCommands',
          )) as string[];
          console.log('[smoke] tray-commands:', JSON.stringify(received));
          if (received.join(',') !== 'toggle,next') {
            console.error('[smoke] 托盘命令通道异常');
            app.exit(1);
            return;
          }

          mainWindow?.close();
          await new Promise((resolve) => setTimeout(resolve, 150));
          const parked = Boolean(mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible());
          console.log('[smoke] close-to-tray:', parked);
          if (!parked) {
            console.error('[smoke] 关闭窗口后未隐藏到托盘');
            app.exit(1);
            return;
          }
          showMainWindow();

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

  // Closing the window parks the app in the tray. Only an explicit quit tears
  // the app down, and only when a tray actually exists — otherwise the user
  // would have no way back to the window.
  mainWindow.on('close', (event) => {
    if (isQuitting || !hasTray()) return;
    event.preventDefault();
    mainWindow?.hide();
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
    showMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    destroyTray();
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

    const trayReady = createTray({
      onShow: showMainWindow,
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
      onCommand: (command) => {
        mainWindow?.webContents.send('player:command', command);
      },
    });
    if (process.env.SMOKE_TEST === '1') console.log('[smoke] tray:', trayReady);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
