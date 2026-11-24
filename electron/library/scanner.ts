import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseFile, selectCover, type IAudioMetadata } from 'music-metadata';
import {
  AUDIO_EXTENSIONS,
  LOSSLESS_EXTENSIONS,
  SKIPPED_DIRECTORIES,
  UNKNOWN_ALBUM,
  UNKNOWN_ARTIST,
} from '@shared/constants';
import type { ScanProgress, Track } from '@shared/types';
import { coversDir } from './store';

const MAX_DEPTH = 14;
const PARSE_CONCURRENCY = 6;

const AUDIO_EXT_SET = new Set<string>(AUDIO_EXTENSIONS);

function sha1(input: Buffer | string): string {
  return createHash('sha1').update(input).digest('hex');
}

export function trackIdFor(filePath: string): string {
  return sha1(path.win32.normalize(filePath).toLowerCase()).slice(0, 20);
}

function fileNameTitle(filePath: string): string {
  return path.basename(filePath, path.extname(filePath));
}

interface Collected {
  files: string[];
  skipped: number;
}

async function collectAudioFiles(
  roots: string[],
  onProgress: (progress: ScanProgress) => void,
): Promise<Collected> {
  const files: string[] = [];
  let skipped = 0;

  for (const root of roots) {
    const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
    while (stack.length > 0) {
      const { dir, depth } = stack.pop()!;
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        skipped += 1;
        continue;
      }

      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth >= MAX_DEPTH) continue;
          if (entry.name.startsWith('.') || SKIPPED_DIRECTORIES.has(entry.name.toLowerCase())) {
            continue;
          }
          stack.push({ dir: full, depth: depth + 1 });
          continue;
        }
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).slice(1).toLowerCase();
        if (!AUDIO_EXT_SET.has(ext)) continue;
        files.push(full);
        onProgress({ phase: 'walking', processed: files.length, total: 0, parsed: 0, currentFile: null });
      }
    }
  }

  return { files, skipped };
}

function extensionOf(filePath: string): string {
  return path.extname(filePath).slice(1).toLowerCase();
}

async function writeCover(picture: { data: Uint8Array; format: string } | null): Promise<string | null> {
  if (!picture || picture.data.byteLength === 0) return null;
  const ext = picture.format.includes('png')
    ? 'png'
    : picture.format.includes('webp')
      ? 'webp'
      : picture.format.includes('gif')
        ? 'gif'
        : 'jpg';
  const id = `${sha1(Buffer.from(picture.data)).slice(0, 24)}.${ext}`;
  const target = path.join(coversDir(), id);
  try {
    await fsp.access(target);
  } catch {
    try {
      await fsp.writeFile(target, Buffer.from(picture.data));
    } catch {
      return null;
    }
  }
  return id;
}

function toTrack(
  filePath: string,
  stat: { size: number; mtimeMs: number },
  metadata: IAudioMetadata | null,
  cover: string | null,
  addedAt: number,
): Track {
  const common = metadata?.common;
  const format = metadata?.format;
  const ext = extensionOf(filePath);
  const artist = common?.artist?.trim() || common?.albumartist?.trim() || UNKNOWN_ARTIST;

  return {
    id: trackIdFor(filePath),
    path: filePath,
    title: common?.title?.trim() || fileNameTitle(filePath),
    artist,
    album: common?.album?.trim() || UNKNOWN_ALBUM,
    albumArtist: common?.albumartist?.trim() || artist,
    genre: common?.genre?.[0] ?? null,
    year: common?.year ?? null,
    trackNo: common?.track?.no ?? null,
    discNo: common?.disk?.no ?? null,
    duration: format?.duration ?? 0,
    bitrate: format?.bitrate != null ? Math.round(format.bitrate / 1000) : null,
    sampleRate: format?.sampleRate ?? null,
    codec: format?.codec ?? null,
    lossless: LOSSLESS_EXTENSIONS.has(ext),
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    cover,
    addedAt,
  };
}

export interface ScanOutcome {
  tracks: Track[];
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  parseFailures: number;
}

export async function scanLibrary(
  roots: string[],
  previousTracks: Track[],
  onProgress: (progress: ScanProgress) => void,
): Promise<ScanOutcome> {
  const startedAt = Date.now();
  const previousById = new Map(previousTracks.map((track) => [track.id, track]));
  const { files } = await collectAudioFiles(roots, onProgress);
  const total = files.length;

  const tracks: Track[] = [];
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let parseFailures = 0;
  let processed = 0;
  let cursor = 0;

  const report = (currentFile: string | null) => {
    onProgress({ phase: 'parsing', processed, total, parsed: processed - skipped, currentFile });
  };

  async function worker(): Promise<void> {
    while (cursor < files.length) {
      const filePath = files[cursor];
      cursor += 1;
      if (filePath === undefined) break;
      processed += 1;

      const id = trackIdFor(filePath);
      const cached = previousById.get(id);

      let stat: { size: number; mtimeMs: number };
      try {
        const raw = await fsp.stat(filePath);
        stat = { size: raw.size, mtimeMs: raw.mtimeMs };
      } catch {
        skipped += 1;
        report(filePath);
        continue;
      }

      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        tracks.push(cached);
        skipped += 1;
        report(filePath);
        continue;
      }

      let metadata: IAudioMetadata | null = null;
      try {
        metadata = await parseFile(filePath, { duration: true, skipPostHeaders: true });
      } catch {
        parseFailures += 1;
      }

      let cover: string | null = null;
      const picture = selectCover(metadata?.common.picture ?? []);
      if (picture) {
        try {
          cover = await writeCover(picture as { data: Uint8Array; format: string });
        } catch {
          cover = null;
        }
      }

      const wasKnown = Boolean(cached);
      tracks.push(toTrack(filePath, stat, metadata, cover, cached?.addedAt ?? startedAt));
      if (wasKnown) updated += 1;
      else added += 1;

      if (processed % 5 === 0 || processed === total) report(filePath);
    }
  }

  await Promise.all(Array.from({ length: Math.min(PARSE_CONCURRENCY, total || 1) }, worker));

  const keptIds = new Set(tracks.map((track) => track.id));
  const removed = previousTracks.filter((track) => !keptIds.has(track.id)).length;

  onProgress({ phase: 'saving', processed: total, total, parsed: processed - skipped, currentFile: null });

  return { tracks, added, updated, removed, skipped, parseFailures };
}

/** Deletes cover files that no track references anymore. */
export async function pruneCovers(tracks: Track[]): Promise<void> {
  const used = new Set(tracks.map((track) => track.cover).filter(Boolean) as string[]);
  let entries: string[];
  try {
    entries = await fsp.readdir(coversDir());
  } catch {
    return;
  }
  await Promise.all(
    entries
      .filter((name) => !used.has(name))
      .map((name) => fsp.rm(path.join(coversDir(), name), { force: true }).catch(() => undefined)),
  );
}
