import path from 'node:path';
import { app, BrowserWindow, protocol, shell } from 'electron';
import { registerIpcHandlers } from './ipc';
import { registerAppProtocols } from './protocol';
import { coversDir, ensureDataDirs } from './library/store';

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
          console.log('[smoke] window ready');
          setTimeout(() => app.exit(0), 800);
        } catch (error) {
          console.error('[smoke] 渲染层检查失败:', error);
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
    registerAppProtocols({ distDir, coverDir: coversDir() });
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
