import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import type { DecoderInfo, TranscodeProgress, TranscodeResult } from '@shared/types';

/**
 * FFmpeg fallback decoder.
 *
 * Chromium's <audio> handles the common formats natively, so this module only
 * runs for files it cannot decode (APE, WMA, AIFF, DSD, MKA, …). Those are
 * transcoded once into a FLAC cache, after which playback — including seeking —
 * goes through the normal `music://stream` path with HTTP range support.
 *
 * Transcoding instead of streaming raw PCM keeps the renderer simple: no
 * AudioWorklet pipeline, no custom seek protocol, and repeat plays are instant.
 */

const BIN_NAME = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const VERSION_TIMEOUT_MS = 8_000;
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function transcodeDir(): string {
  return path.join(app.getPath('userData'), 'transcode');
}

function bundledBinary(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'ffmpeg', BIN_NAME)
    : path.join(app.getAppPath(), 'resources', 'ffmpeg', BIN_NAME);
}

interface Candidate {
  binary: string;
  source: NonNullable<DecoderInfo['source']>;
}

function candidates(): Candidate[] {
  const list: Candidate[] = [];
  const override = process.env.RESONANCE_FFMPEG_PATH;
  if (override) list.push({ binary: override, source: 'env' });
  list.push({ binary: bundledBinary(), source: 'bundled' });
  list.push({ binary: BIN_NAME, source: 'system' });
  return list;
}

function readVersion(binary: string): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    let child;
    try {
      child = spawn(binary, ['-version'], {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch {
      finish(null);
      return;
    }

    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, VERSION_TIMEOUT_MS);
    timer.unref();

    child.stdout?.on('data', (chunk: Buffer) => {
      if (output.length < 8192) output += chunk.toString('utf8');
    });
    child.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      finish(code === 0 ? output.split('\n')[0]?.trim() || 'ffmpeg' : null);
    });
  });
}

let cachedInfo: DecoderInfo | null = null;

/** Resolve the first working ffmpeg binary. Result is memoised. */
export async function decoderInfo(force = false): Promise<DecoderInfo> {
  if (cachedInfo && !force) return cachedInfo;

  for (const candidate of candidates()) {
    const version = await readVersion(candidate.binary);
    if (version) {
      cachedInfo = {
        available: true,
        binary: candidate.binary,
        version,
        source: candidate.source,
      };
      return cachedInfo;
    }
  }

  cachedInfo = { available: false, binary: null, version: null, source: null };
  return cachedInfo;
}

function cacheKey(filePath: string, size: number, mtimeMs: number): string {
  return createHash('sha1')
    .update(`${filePath}|${size}|${Math.round(mtimeMs)}`)
    .digest('hex');
}

const inFlight = new Map<string, Promise<TranscodeResult>>();

/**
 * Decoding is CPU heavy, so run one transcode at a time. Rapid track skipping
 * would otherwise spawn several ffmpeg processes and stall the UI.
 */
let queueTail: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queueTail.then(task, task);
  queueTail = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/**
 * Decode `filePath` into `<userData>/transcode/<hash>.flac` and return it.
 * Concurrent requests for the same file share one ffmpeg process.
 */
export async function transcodeToCache(
  filePath: string,
  duration: number,
  onProgress: (progress: TranscodeProgress) => void,
): Promise<TranscodeResult> {
  const info = await decoderInfo();
  const binary = info.binary;
  if (!info.available || !binary) {
    throw new Error('未找到 FFmpeg，无法解码该格式。请安装 FFmpeg 或设置 RESONANCE_FFMPEG_PATH。');
  }

  const stat = await fsp.stat(filePath).catch(() => null);
  if (!stat || !stat.isFile()) throw new Error('源文件不存在或不可读');

  const dir = transcodeDir();
  await fsp.mkdir(dir, { recursive: true });
  const target = path.join(dir, `${cacheKey(filePath, stat.size, stat.mtimeMs)}.flac`);

  const cached = await fsp.stat(target).catch(() => null);
  if (cached && cached.size > 1024) {
    // Touch so the LRU-style prune keeps recently used entries.
    const now = new Date();
    await fsp.utimes(target, now, now).catch(() => undefined);
    return { path: target, cached: true, durationMs: 0 };
  }

  const running = inFlight.get(target);
  if (running) return running;

  const job = enqueue(() => runTranscode(binary, filePath, target, duration, onProgress)).finally(
    () => {
      inFlight.delete(target);
    },
  );
  inFlight.set(target, job);
  return job;
}

function runTranscode(
  binary: string,
  source: string,
  target: string,
  duration: number,
  onProgress: (progress: TranscodeProgress) => void,
): Promise<TranscodeResult> {
  const startedAt = Date.now();
  const temporary = `${target}.part`;
  // DSD streams run at 2.8 MHz; without a resample target the FLAC would be
  // enormous. 88.2 kHz keeps the full DSD64-derived bandwidth.
  const isDsd = /\.(dsf|dff)$/i.test(source);

  const args = [
    '-hide_banner',
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-i',
    source,
    '-map',
    '0:a:0',
    '-vn',
    '-sn',
    '-dn',
    '-map_metadata',
    '0',
    ...(isDsd ? ['-ar', '88200'] : []),
    '-c:a',
    'flac',
    '-compression_level',
    '5',
    '-progress',
    'pipe:1',
    '-nostats',
    '-f',
    'flac',
    temporary,
  ];

  return new Promise<TranscodeResult>((resolve, reject) => {
    let child;
    try {
      child = spawn(binary, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (error) {
      reject(new Error(`无法启动 FFmpeg：${error instanceof Error ? error.message : String(error)}`));
      return;
    }

    let stderr = '';

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      // ffmpeg reports progress in microseconds under both key names.
      const match = /out_time_(?:us|ms)=(\d+)/.exec(text);
      const raw = match?.[1];
      if (!raw) return;
      const seconds = Number.parseInt(raw, 10) / 1_000_000;
      if (duration > 0) {
        onProgress({ source, ratio: Math.max(0, Math.min(1, seconds / duration)) });
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-2000);
    });

    child.on('error', (error) => {
      reject(new Error(`无法启动 FFmpeg：${error.message}`));
    });

    child.on('close', (code) => {
      void (async () => {
        if (code !== 0) {
          await fsp.rm(temporary, { force: true }).catch(() => undefined);
          const detail = stderr.trim().split('\n').slice(-3).join(' ').trim();
          reject(new Error(detail || `FFmpeg 退出码 ${code}`));
          return;
        }
        await fsp.rename(temporary, target);
        onProgress({ source, ratio: 1 });
        resolve({ path: target, cached: false, durationMs: Date.now() - startedAt });
      })();
    });
  });
}

/** Delete cache entries untouched for `maxAgeMs` (default 30 days). */
export async function pruneTranscodeCache(maxAgeMs = MAX_CACHE_AGE_MS): Promise<void> {
  const dir = transcodeDir();
  const entries = await fsp.readdir(dir).catch(() => [] as string[]);
  const cutoff = Date.now() - maxAgeMs;
  await Promise.all(
    entries.map(async (name) => {
      const full = path.join(dir, name);
      const stat = await fsp.stat(full).catch(() => null);
      if (!stat) return;
      if (stat.mtimeMs < cutoff) await fsp.rm(full, { force: true }).catch(() => undefined);
    }),
  );
}

/** Whether `target` lives inside the transcode cache. */
export function isTranscodedFile(target: string): boolean {
  const relative = path.relative(transcodeDir(), path.resolve(target));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}
