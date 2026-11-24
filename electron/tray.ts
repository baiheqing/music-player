import { existsSync } from 'node:fs';
import path from 'node:path';
import { Menu, Tray, app, nativeImage } from 'electron';
import type { PlaybackStatus, TrayCommand } from '@shared/types';

/**
 * System tray. The renderer owns playback state, so this module only mirrors
 * what it is told and forwards menu clicks back as commands — it never tries
 * to control the audio element directly.
 */
interface TrayOptions {
  onShow: () => void;
  onQuit: () => void;
  onCommand: (command: TrayCommand) => void;
}

let tray: Tray | null = null;
let actions: TrayOptions | null = null;

const EMPTY_STATUS: PlaybackStatus = {
  hasTrack: false,
  title: '',
  artist: '',
  isPlaying: false,
};

let status: PlaybackStatus = EMPTY_STATUS;

export function trayIconPath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'tray.png');
  return path.resolve(__dirname, '..', 'resources', 'tray.png');
}

function truncate(text: string, limit = 48): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

function nowPlayingLabel(): string {
  if (!status.hasTrack) return '尚未播放';
  const suffix = status.artist ? ` — ${status.artist}` : '';
  return truncate(`${status.title}${suffix}`);
}

function buildMenu(): Menu {
  const { onShow, onQuit, onCommand } = actions ?? {
    onShow: () => undefined,
    onQuit: () => app.quit(),
    onCommand: () => undefined,
  };

  return Menu.buildFromTemplate([
    { label: nowPlayingLabel(), enabled: false },
    { type: 'separator' },
    {
      label: status.isPlaying ? '暂停' : '播放',
      enabled: status.hasTrack,
      click: () => onCommand('toggle'),
    },
    {
      label: '上一首',
      enabled: status.hasTrack,
      click: () => onCommand('previous'),
    },
    {
      label: '下一首',
      enabled: status.hasTrack,
      click: () => onCommand('next'),
    },
    { type: 'separator' },
    { label: '显示主窗口', click: () => onShow() },
    { label: '退出 Resonance', click: () => onQuit() },
  ]);
}

function paint(): void {
  if (!tray) return;
  const tooltip = status.hasTrack
    ? `Resonance · ${status.isPlaying ? '正在播放' : '已暂停'}：${nowPlayingLabel()}`
    : 'Resonance · 本地音乐播放器';
  tray.setToolTip(tooltip);
  // Rebuilt rather than mutated: Electron menus are immutable snapshots.
  tray.setContextMenu(buildMenu());
}

/** Creates the tray once. Returns false when the icon cannot be loaded. */
export function createTray(options: TrayOptions): boolean {
  if (tray) {
    actions = options;
    return true;
  }

  const iconPath = trayIconPath();
  if (!existsSync(iconPath)) {
    console.warn('[tray] 图标不存在，跳过托盘:', iconPath);
    return false;
  }

  const icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) {
    console.warn('[tray] 图标无法解析，跳过托盘:', iconPath);
    return false;
  }

  actions = options;
  tray = new Tray(icon);
  tray.on('click', () => options.onShow());
  paint();
  return true;
}

export function updateTrayStatus(next: PlaybackStatus): void {
  const changed =
    next.hasTrack !== status.hasTrack ||
    next.isPlaying !== status.isPlaying ||
    next.title !== status.title ||
    next.artist !== status.artist;
  if (!changed) return;

  status = {
    hasTrack: Boolean(next.hasTrack),
    title: typeof next.title === 'string' ? next.title : '',
    artist: typeof next.artist === 'string' ? next.artist : '',
    isPlaying: Boolean(next.isPlaying),
  };
  paint();
}

export function hasTray(): boolean {
  return tray !== null;
}

/** Current mirrored state; used by the smoke test to assert the IPC round-trip. */
export function currentTrayStatus(): PlaybackStatus {
  return { ...status };
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}
