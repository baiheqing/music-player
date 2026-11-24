import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { protocol } from 'electron';

const MIME_BY_EXTENSION: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wma': 'audio/x-ms-wma',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.ape': 'audio/ape',
  '.mka': 'audio/x-matroska',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json',
};

function contentTypeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
}

function toWebStream(nodeStream: fs.ReadStream): ReadableStream<Uint8Array> {
  return Readable.toWeb(nodeStream) as unknown as ReadableStream<Uint8Array>;
}

function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const rawStart = match[1];
  const rawEnd = match[2];
  if (rawStart === undefined || rawEnd === undefined) return null;
  if (rawStart === '' && rawEnd === '') return null;

  if (rawStart === '') {
    // Suffix range: the last N bytes.
    const suffix = Number.parseInt(rawEnd, 10);
    if (Number.isNaN(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  const end = rawEnd === '' ? size - 1 : Number.parseInt(rawEnd, 10);
  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

async function fileResponse(
  filePath: string,
  request: Request,
  { immutable = false, cors = false }: { immutable?: boolean; cors?: boolean } = {},
): Promise<Response> {
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  if (!stat.isFile()) return new Response('Not found', { status: 404 });

  const size = stat.size;
  const headers = new Headers({
    'content-type': contentTypeFor(filePath),
    'accept-ranges': 'bytes',
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  // `music://` media is routed through a MediaElementAudioSourceNode by the
  // mixer. Chromium marks cross-origin media as tainted and outputs silence
  // unless the response opts into CORS, so the audio endpoints must allow it.
  if (cors) {
    headers.set('access-control-allow-origin', '*');
    headers.set('access-control-expose-headers', 'content-range, accept-ranges, content-length');
  }

  const range = parseRange(request.headers.get('range'), size);
  if (range) {
    headers.set('content-range', `bytes ${range.start}-${range.end}/${size}`);
    headers.set('content-length', String(range.end - range.start + 1));
    return new Response(toWebStream(fs.createReadStream(filePath, range)), {
      status: 206,
      headers,
    });
  }

  headers.set('content-length', String(size));
  return new Response(toWebStream(fs.createReadStream(filePath)), { status: 200, headers });
}

function isInside(rootDir: string, target: string): boolean {
  const relative = path.relative(rootDir, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export interface ProtocolDirs {
  /** Built renderer assets, served through `app://bundle/...`. */
  distDir: string;
  /** Extracted cover art, served through `music://cover/<id>.<ext>`. */
  coverDir: string;
  /**
   * Guard for `music://stream`. Without it the renderer could read any file on
   * disk by crafting a `src` query, so callers restrict this to the library
   * folders plus the FFmpeg transcode cache.
   */
  isAllowedAudioPath: (absolutePath: string) => boolean;
}

export function registerAppProtocols(dirs: ProtocolDirs): void {
  protocol.handle('music', async (request) => {
    const url = new URL(request.url);

    if (url.host === 'cover') {
      const id = path.basename(decodeURIComponent(url.pathname));
      if (!id || id.includes('..')) return new Response('Bad request', { status: 400 });
      return fileResponse(path.join(dirs.coverDir, id), request, { immutable: true });
    }

    if (url.host === 'stream') {
      const src = url.searchParams.get('src');
      if (!src) return new Response('Bad request', { status: 400 });
      const filePath = path.resolve(decodeURIComponent(src));
      if (!dirs.isAllowedAudioPath(filePath)) {
        return new Response('Forbidden', { status: 403 });
      }
      return fileResponse(filePath, request, { cors: true });
    }

    return new Response('Not found', { status: 404 });
  });

  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/' || pathname === '') pathname = '/index.html';

    const target = path.resolve(dirs.distDir, `.${pathname}`);
    if (!isInside(dirs.distDir, target)) return new Response('Forbidden', { status: 403 });

    if (!fs.existsSync(target)) {
      // SPA fallback: unknown paths render the shell.
      return fileResponse(path.join(dirs.distDir, 'index.html'), request);
    }
    return fileResponse(target, request);
  });
}

export function streamUrlFor(filePath: string): string {
  return `music://stream?src=${encodeURIComponent(filePath)}`;
}

export function coverUrlFor(coverId: string): string {
  return `music://cover/${coverId}`;
}
