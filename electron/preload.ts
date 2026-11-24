import { contextBridge, ipcRenderer } from 'electron';
import type { ResonanceBridge } from '@shared/bridge';

const bridge: ResonanceBridge = {
  app: {
    info: () => ipcRenderer.invoke('app:info'),
  },
  library: {
    snapshot: () => ipcRenderer.invoke('library:snapshot'),
    chooseFolders: () => ipcRenderer.invoke('library:choose-folders'),
    scan: (roots) => ipcRenderer.invoke('library:scan', roots),
    removeRoot: (root) => ipcRenderer.invoke('library:remove-root', root),
    reveal: (filePath) => ipcRenderer.invoke('library:reveal', filePath),
    onProgress: (callback) => {
      const handler = (_event: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
      ipcRenderer.on('library:progress', handler);
      return () => {
        ipcRenderer.off('library:progress', handler);
      };
    },
  },
  decoder: {
    info: () => ipcRenderer.invoke('decoder:info'),
    transcode: (filePath, duration) => ipcRenderer.invoke('decoder:transcode', filePath, duration),
    onProgress: (callback) => {
      const handler = (_event: unknown, progress: Parameters<typeof callback>[0]) => callback(progress);
      ipcRenderer.on('decoder:progress', handler);
      return () => {
        ipcRenderer.off('decoder:progress', handler);
      };
    },
  },
  player: {
    syncStatus: (status) => ipcRenderer.send('player:sync-status', status),
    onCommand: (callback) => {
      const handler = (_event: unknown, command: Parameters<typeof callback>[0]) =>
        callback(command);
      ipcRenderer.on('player:command', handler);
      return () => {
        ipcRenderer.off('player:command', handler);
      };
    },
  },
  window: {
    setTitleBar: (options) => ipcRenderer.invoke('window:set-titlebar', options),
  },
};

contextBridge.exposeInMainWorld('resonance', bridge);
