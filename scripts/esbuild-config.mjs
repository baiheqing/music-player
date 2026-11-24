import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DEV_PORT = 5273;
export const DEV_URL = `http://localhost:${DEV_PORT}`;

/** Absolute path to a package's bin entry script. */
export function resolveBin(pkgName, binName) {
  const pkgPath = require.resolve(`${pkgName}/package.json`);
  const pkg = require(pkgPath);
  const rel =
    typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.[binName ?? pkgName.split('/').pop()];
  if (!rel) throw new Error(`Cannot resolve bin "${binName}" for ${pkgName}`);
  return path.join(path.dirname(pkgPath), rel);
}

/** The Electron executable path, as resolved by the `electron` package. */
export function electronBinary() {
  return require('electron');
}

/**
 * Build a clean env for spawning Electron.
 *
 * Some hosts (including WorkBuddy, which is itself an Electron app) export
 * ELECTRON_RUN_AS_NODE=1. If inherited, electron.exe runs as plain Node.js:
 * `require('electron')` returns the binary path string instead of the API,
 * and the whole main process crashes. Always strip it before launching.
 */
export function electronEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

/**
 * Shared esbuild options for the two node-side bundles.
 * Everything is bundled so the packaged app does not depend on node_modules.
 */
export function electronBuildOptions({ minify = false, sourcemap = true } = {}) {
  const common = {
    bundle: true,
    platform: 'node',
    target: 'node22',
    external: ['electron'],
    alias: {
      '@shared': path.join(ROOT, 'shared'),
      '@': path.join(ROOT, 'src'),
    },
    minify,
    sourcemap,
    logLevel: 'info',
    define: {
      'process.env.NODE_ENV': JSON.stringify(minify ? 'production' : 'development'),
    },
  };

  return [
    {
      ...common,
      entryPoints: [path.join(ROOT, 'electron/main.ts')],
      outfile: path.join(ROOT, 'dist-electron/main.js'),
      format: 'esm',
      // ESM bundles need a shim because some CJS deps reference __dirname.
      banner: {
        js: [
          "import { createRequire as __cr } from 'node:module';",
          "import { fileURLToPath as __furl } from 'node:url';",
          "import { dirname as __dn } from 'node:path';",
          'const require = __cr(import.meta.url);',
          'const __filename = __furl(import.meta.url);',
          'const __dirname = __dn(__filename);',
        ].join('\n'),
      },
    },
    {
      ...common,
      entryPoints: [path.join(ROOT, 'electron/preload.ts')],
      outfile: path.join(ROOT, 'dist-electron/preload.cjs'),
      format: 'cjs',
    },
  ];
}
