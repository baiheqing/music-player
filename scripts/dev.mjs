import { spawn } from 'node:child_process';
import { context } from 'esbuild';
import {
  ROOT,
  DEV_URL,
  electronBinary,
  electronEnv,
  electronBuildOptions,
  resolveBin,
} from './esbuild-config.mjs';

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  setTimeout(() => process.exit(code), 150);
}

async function waitForServer(url, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.ok) return true;
    } catch {
      /* server not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

async function main() {
  // 1. Bundle the node-side code once, then keep it in sync on change.
  const contexts = await Promise.all(
    electronBuildOptions({ minify: false, sourcemap: true }).map((options) =>
      context({
        ...options,
        plugins: [
          {
            name: 'notify-restart',
            setup(b) {
              // The explicit rebuild() and watch()'s initial build both fire
              // onEnd. Neither reflects a user edit, so skip both.
              let initialBuilds = 0;
              b.onEnd((result) => {
                if (result.errors.length > 0) return;
                if (initialBuilds < 2) {
                  initialBuilds += 1;
                  return;
                }
                console.log('[dev] 主进程已重新构建，重启应用后生效');
              });
            },
          },
        ],
      }),
    ),
  );
  await Promise.all(contexts.map((ctx) => ctx.rebuild()));

  // 2. Renderer dev server (HMR).
  const rsbuild = spawn(process.execPath, [resolveBin('@rsbuild/core', 'rsbuild'), 'dev'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });
  children.push(rsbuild);
  rsbuild.on('exit', (code) => {
    if (!shuttingDown) {
      console.error('[dev] 渲染进程开发服务器退出');
      shutdown(code ?? 1);
    }
  });

  const ready = await waitForServer(DEV_URL);
  if (!ready) {
    console.error(`[dev] 等待开发服务器超时: ${DEV_URL}`);
    shutdown(1);
    return;
  }

  // 3. Electron shell pointing at the dev server.
  const electron = spawn(electronBinary(), ['.'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: electronEnv({ RSBUILD_DEV_URL: DEV_URL, NODE_ENV: 'development' }),
  });
  children.push(electron);
  electron.on('exit', (code) => {
    if (!shuttingDown) shutdown(code ?? 0);
  });

  // 4. Keep main-process bundles fresh (manual restart to apply).
  for (const ctx of contexts) await ctx.watch();

  console.log(`\n[dev] Resonance 已启动 -> ${DEV_URL}\n`);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

main().catch((error) => {
  console.error('[dev] failed:', error);
  shutdown(1);
});
