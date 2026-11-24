import { UNKNOWN_ALBUM } from '@shared/constants';
import type { AlbumGroup, Track } from '@shared/types';

/** Case-insensitive substring match over title, artist and album. */
export function filterTracks(tracks: Track[], query: string): Track[] {
  const q = query.trim().toLowerCase();
  if (!q) return tracks;
  return tracks.filter(
    (track) =>
      track.title.toLowerCase().includes(q) ||
      track.artist.toLowerCase().includes(q) ||
      track.album.toLowerCase().includes(q),
  );
}

/** Library order: artist, then album, then disc/track number. */
export function sortTracks(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) => {
    const artistCompare = a.albumArtist.localeCompare(b.albumArtist, 'zh-Hans-CN');
    if (artistCompare !== 0) return artistCompare;
    const albumCompare = a.album.localeCompare(b.album, 'zh-Hans-CN');
    if (albumCompare !== 0) return albumCompare;
    const discA = a.discNo ?? 1;
    const discB = b.discNo ?? 1;
    if (discA !== discB) return discA - discB;
    const trackA = a.trackNo ?? 0;
    const trackB = b.trackNo ?? 0;
    if (trackA !== trackB) return trackA - trackB;
    return a.title.localeCompare(b.title, 'zh-Hans-CN');
  });
}

export function groupAlbums(tracks: Track[]): AlbumGroup[] {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) {
    const key = `${track.albumArtist}::${track.album}`;
    const bucket = groups.get(key);
    if (bucket) bucket.push(track);
    else groups.set(key, [track]);
  }

  const albums: AlbumGroup[] = [];
  for (const [key, albumTracks] of groups) {
    const sorted = sortTracks(albumTracks);
    // Groups are only created when at least one track exists.
    const first = sorted[0]!;
    albums.push({
      key,
      name: first.album || UNKNOWN_ALBUM,
      artist: first.albumArtist,
      cover: sorted.find((track) => track.cover)?.cover ?? null,
      year: sorted.find((track) => track.year != null)?.year ?? null,
      trackCount: sorted.length,
      duration: sorted.reduce((sum, track) => sum + track.duration, 0),
      tracks: sorted,
    });
  }

  albums.sort((a, b) => b.key.localeCompare(a.key, 'zh-Hans-CN'));
  return albums;
}
