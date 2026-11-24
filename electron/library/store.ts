import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import type { LibrarySnapshot } from '@shared/types';

const LIBRARY_VERSION = 1;
const LIBRARY_FILE = 'library.json';

export function userDataRoot(): string {
  return app.getPath('userData');
}

export function coversDir(): string {
  return path.join(userDataRoot(), 'covers');
}

export async function ensureDataDirs(): Promise<void> {
  await fsp.mkdir(coversDir(), { recursive: true });
}

function libraryFile(): string {
  return path.join(userDataRoot(), LIBRARY_FILE);
}

const EMPTY_SNAPSHOT: LibrarySnapshot = {
  version: LIBRARY_VERSION,
  roots: [],
  tracks: [],
  scannedAt: 0,
};

/**
 * Roots of the current library, kept in memory so the `music://stream`
 * handler can synchronously decide whether a path may be served.
 */
let knownRoots: string[] = [];

export function getKnownRoots(): string[] {
  return knownRoots;
}

/** True when `target` sits inside one of the configured music folders. */
export function isUnderKnownRoots(target: string): boolean {
  const resolved = path.resolve(target);
  return knownRoots.some((root) => {
    const relative = path.relative(path.resolve(root), resolved);
    if (relative === '') return true;
    return !relative.startsWith('..') && !path.isAbsolute(relative);
  });
}

export async function readLibrary(): Promise<LibrarySnapshot> {
  const file = libraryFile();
  try {
    const raw = await fsp.readFile(file, 'utf8');
    const parsed = JSON.parse(raw) as LibrarySnapshot;
    if (!Array.isArray(parsed.tracks) || !Array.isArray(parsed.roots)) return EMPTY_SNAPSHOT;
    knownRoots = parsed.roots;
    return {
      version: LIBRARY_VERSION,
      roots: parsed.roots,
      tracks: parsed.tracks,
      scannedAt: typeof parsed.scannedAt === 'number' ? parsed.scannedAt : 0,
    };
  } catch {
    return EMPTY_SNAPSHOT;
  }
}

export async function writeLibrary(snapshot: LibrarySnapshot): Promise<void> {
  const file = libraryFile();
  const temp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temp, JSON.stringify(snapshot), 'utf8');
  // Atomic-ish swap: rename fails on Windows if the target exists, so remove first.
  if (fs.existsSync(file)) await fsp.rm(file);
  await fsp.rename(temp, file);
  knownRoots = snapshot.roots;
}
