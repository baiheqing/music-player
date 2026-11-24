import { createRequire } from 'node:module';
import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * Copies the prebuilt FFmpeg binary shipped by `@ffmpeg-installer/ffmpeg` into
 * `resources/ffmpeg/`, where the main process expects it.
 *
 * Keeping a plain copy (rather than importing the package at runtime) means:
 *  - esbuild never has to trace/copy a 60 MB binary,
 *  - electron-builder can ship it via `extraResources`,
 *  - users can drop in their own build by replacing the file.
 *
 * Runs on postinstall. Missing package is not an error: the app then falls
 * back to a system `ffmpeg` on PATH.
 */
const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const BIN_NAME = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const DEST_DIR = path.join(ROOT, 'resources', 'ffmpeg');
const DEST = path.join(DEST_DIR, BIN_NAME);

function megabyte(bytes) {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

async function main() {
  let source;
  try {
    source = require('@ffmpeg-installer/ffmpeg').path;
  } catch {
    console.warn('[ffmpeg] @ffmpeg-installer/ffmpeg 未安装，跳过拷贝。');
    console.warn('[ffmpeg] 兜底解码将回退到系统 PATH 中的 ffmpeg。');
    return;
  }

  const sourceStat = await fsp.stat(source).catch(() => null);
  if (!sourceStat) {
    console.warn(`[ffmpeg] 未找到预编译二进制: ${source}`);
    return;
  }

  const existing = await fsp.stat(DEST).catch(() => null);
  if (existing && existing.size === sourceStat.size) {
    console.log(`[ffmpeg] 已就绪 resources/ffmpeg/${BIN_NAME} (${megabyte(sourceStat.size)})`);
    return;
  }

  await fsp.mkdir(DEST_DIR, { recursive: true });
  await fsp.copyFile(source, DEST);
  if (process.platform !== 'win32') await fsp.chmod(DEST, 0o755);
  console.log(`[ffmpeg] 已拷贝 resources/ffmpeg/${BIN_NAME} (${megabyte(sourceStat.size)})`);
}

main().catch((error) => {
  console.warn('[ffmpeg] 拷贝失败:', error instanceof Error ? error.message : String(error));
});
