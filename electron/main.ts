import path from 'node:path';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { app, BrowserWindow, protocol, shell } from 'electron';
import { registerIpcHandlers } from './ipc';
import { registerAppProtocols } from './protocol';
import {
  isTranscodedFile,
  pruneTranscodeCache,
  transcodeDir,
  transcodeToCache,
} from './decoder/ffmpeg';
import { coversDir, ensureDataDirs, isUnderKnownRoots, readLibrary } from './library/store';
import { createTray, currentTrayStatus, destroyTray, hasTray } from './tray';

const DEV_URL = process.env.RSBUILD_DEV_URL;

// Playback starts from the tray, a keyboard shortcut or the app shell rather
// than a page gesture, so Chromium's autoplay gate would block it outright.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Custom schemes must be registered before `app.ready`.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'music',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      // Without this the scheme is opaque: `fetch` fails and a media element
      // with `crossOrigin` is rejected outright, which would kill the mixer.
      corsEnabled: true,
    },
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

/** Smoke-test fixture: a short 440 Hz tone, written where `music://` allows reads. */
function writeSmokeTone(filePath: string, seconds = 1.5): void {
  const sampleRate = 44100;
  const frames = Math.floor(sampleRate * seconds);
  const dataSize = frames * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let index = 0; index < frames; index += 1) {
    const value = Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 0.5;
    buffer.writeInt16LE(Math.round(value * 32767), 44 + index * 2);
  }

  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, buffer);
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
    icon: app.isPackaged
      ? path.join(process.resourcesPath, 'icon.png')
      : path.resolve(__dirname, '..', 'resources', 'icon.png'),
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

          // Web Audio path. A real tone must survive MediaElementSource: if the
          // protocol is missing CORS headers Chromium taints the media and the
          // analyser reads pure silence, i.e. the mixer would mute all playback.
          const tonePath = path.join(transcodeDir(), `smoke-tone-${process.pid}.wav`);
          writeSmokeTone(tonePath);
          try {
            const audioProbe = (await webContents.executeJavaScript(`(() => new Promise((resolve) => {
              const audio = new Audio();
              audio.crossOrigin = 'anonymous';
              audio.volume = 0.1;
              audio.src = ${JSON.stringify(`music://stream?src=${encodeURIComponent(tonePath)}`)};
              const ctx = new AudioContext();
              void ctx.resume();
              const source = ctx.createMediaElementSource(audio);
              const analyser = ctx.createAnalyser();
              analyser.fftSize = 2048;
              source.connect(analyser);
              analyser.connect(ctx.destination);
              const settle = () => {
                const data = new Float32Array(analyser.fftSize);
                analyser.getFloatTimeDomainData(data);
                let sum = 0;
                for (const value of data) sum += value * value;
                resolve({ rms: Math.sqrt(sum / data.length), state: ctx.state });
              };
              audio.play()
                .then(() => setTimeout(settle, 500))
                .catch((error) => resolve({ rms: 0, state: ctx.state, error: String(error) }));
            }))()`)) as { rms: number; state: string; error?: string };
            console.log('[smoke] mixer:', JSON.stringify(audioProbe));
            if (!(audioProbe.rms > 0.001)) {
              console.error('[smoke] 混音器输出为静音（CORS 或 Web Audio 链路异常）');
              app.exit(1);
              return;
            }
          } finally {
            rmSync(tonePath, { force: true });
          }

          // The app's own graph must be attached: an unattached or suspended
          // context is the "everything is silent" failure mode.
          const graph = (await webContents.executeJavaScript(
            'window.resonanceDiagnostics?.mixer()',
          )) as { ready: boolean; state: string; level: number } | undefined;
          console.log('[smoke] mixer-graph:', JSON.stringify(graph));
          if (!graph?.ready) {
            console.error('[smoke] 混音器未挂到播放引擎');
            app.exit(1);
            return;
          }

          // Visual check hook: `pnpm smoke --shot[=light]` saves the mixer panel.
          if (process.env.SMOKE_SHOT) {
            const light = process.env.SMOKE_SHOT === 'light';
            await webContents.executeJavaScript(
              `document.documentElement.dataset.theme = ${JSON.stringify(light ? 'light' : 'dark')}`,
            );
            await webContents.executeJavaScript(
              `document.querySelector('.mixer-anchor button')?.click()`,
            );
            await new Promise((resolve) => setTimeout(resolve, 500));
            const image = await webContents.capturePage();
            const shot = path.resolve(
              process.cwd(),
              light ? '.smoke-mixer-light.png' : '.smoke-mixer.png',
            );
            writeFileSync(shot, image.toPNG());
            console.log('[smoke] shot:', shot);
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
