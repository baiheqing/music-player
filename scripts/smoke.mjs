import { spawn } from 'node:child_process';
import { ROOT, electronBinary, electronEnv } from './esbuild-config.mjs';

/**
 * Headless-ish smoke test: boots the packaged renderer path, waits for the
 * window to report ready, then quits. Catches main-process crashes early.
 */
const TIMEOUT_MS = 25_000;

const child = spawn(electronBinary(), ['.'], {
  cwd: ROOT,
  env: electronEnv({ SMOKE_TEST: '1', NODE_ENV: 'production' }),
  stdio: 'inherit',
});

let finished = false;
const timer = setTimeout(() => {
  if (finished) return;
  console.error('[smoke] timeout: 应用未在预期时间内退出');
  child.kill();
  process.exitCode = 1;
}, TIMEOUT_MS);

child.on('exit', (code) => {
  finished = true;
  clearTimeout(timer);
  if (code === 0) {
    console.log('[smoke] ok: 应用正常启动并退出');
  } else {
    console.error(`[smoke] failed: 退出码 ${code}`);
    process.exitCode = code ?? 1;
  }
});
