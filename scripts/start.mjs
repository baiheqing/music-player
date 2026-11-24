import { spawn } from 'node:child_process';
import { ROOT, electronBinary, electronEnv } from './esbuild-config.mjs';

/**
 * Launch the built app (run `pnpm build` first).
 * Uses electronEnv() so an inherited ELECTRON_RUN_AS_NODE cannot silently
 * downgrade Electron into plain Node.js.
 */
const child = spawn(electronBinary(), ['.'], {
  cwd: ROOT,
  env: electronEnv({ NODE_ENV: 'production' }),
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 0));
