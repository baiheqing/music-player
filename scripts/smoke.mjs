import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, electronBinary, electronEnv } from './esbuild-config.mjs';

/**
 * Headless-ish smoke test: boots the packaged renderer path, waits for the
 * window to report ready, then quits. Catches main-process crashes early.
 *
 * Pass `--transcode <file>` to also exercise the FFmpeg fallback end to end
 * (transcode → cache hit) against a real file.
 * Pass `--shot` (or `--shot=light`) to open the mixer and save a screenshot
 * to `.smoke-mixer.png` / `.smoke-mixer-light.png`.
 */
const TIMEOUT_MS = 25_000;

const probeIndex = process.argv.indexOf('--transcode');
const probe = probeIndex !== -1 ? process.argv[probeIndex + 1] : undefined;
const shotArg = process.argv.find((arg) => arg === '--shot' || arg.startsWith('--shot='));
const shot = shotArg ? (shotArg.includes('=') ? shotArg.split('=')[1] : 'dark') : null;

const child = spawn(electronBinary(), ['.'], {
  cwd: ROOT,
  env: electronEnv({
    SMOKE_TEST: '1',
    NODE_ENV: 'production',
    ...(probe ? { SMOKE_TRANSCODE: path.resolve(probe) } : {}),
    ...(shot ? { SMOKE_SHOT: shot } : {}),
  }),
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
