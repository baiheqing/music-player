/** File extensions the scanner picks up. */
export const AUDIO_EXTENSIONS = [
  'mp3',
  'flac',
  'm4a',
  'aac',
  'wav',
  'ogg',
  'oga',
  'opus',
  'wma',
  'aiff',
  'aif',
  'alac',
  'ape',
  'mka',
] as const;

export const LOSSLESS_EXTENSIONS = new Set(['flac', 'wav', 'aiff', 'aif', 'alac', 'ape']);

/** Directories never worth descending into while scanning a music folder. */
export const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  '$recycle.bin',
  'system volume information',
  'appdata',
  'windows',
]);

export const UNKNOWN_ARTIST = '未知艺术家';
export const UNKNOWN_ALBUM = '未知专辑';

export const FORMAT_LABEL = 'MP3 / FLAC / M4A / AAC / WAV / OGG / Opus';
