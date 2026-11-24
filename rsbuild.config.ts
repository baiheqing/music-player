import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import path from 'node:path';

const DEV_PORT = 5273;

export default defineConfig({
  plugins: [pluginReact()],
  source: {
    entry: { index: './src/main.tsx' },
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@shared': path.resolve(import.meta.dirname, 'shared'),
    },
  },
  html: {
    template: './src/index.html',
  },
  output: {
    distPath: { root: 'dist' },
    // The renderer is served from a custom `app://` scheme in production, so
    // root-relative asset paths resolve correctly there and in dev.
    cleanDistPath: true,
  },
  server: {
    port: DEV_PORT,
    strictPort: true,
  },
  performance: {
    chunkSplit: { strategy: 'split-by-experience' },
  },
});
