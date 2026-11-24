import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { ROOT, electronBuildOptions, resolveBin } from './esbuild-config.mjs';

const clean = async () => {
  await Promise.all([
    fs.rm(path.join(ROOT, 'dist'), { recursive: true, force: true }),
    fs.rm(path.join(ROOT, 'dist-electron'), { recursive: true, force: true }),
  ]);
};

const run = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Command exited with code ${code}`)),
    );
  });

const main = async () => {
  const startedAt = Date.now();
  await clean();

  console.log('[build] renderer -> dist');
  await run([resolveBin('@rsbuild/core', 'rsbuild'), 'build']);

  console.log('[build] electron main + preload -> dist-electron');
  for (const options of electronBuildOptions({ minify: true, sourcemap: false })) {
    await build(options);
  }

  console.log(`[build] done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
};

main().catch((error) => {
  console.error('[build] failed:', error);
  process.exit(1);
});
