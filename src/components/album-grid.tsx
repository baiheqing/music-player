import { Play } from '@phosphor-icons/react';
import { CoverArt } from '@/components/cover-art';
import { formatTime } from '@/lib/format';
import type { AlbumGroup } from '@shared/types';
import { usePlayer } from '@/stores/player';

interface AlbumGridProps {
  albums: AlbumGroup[];
}

/** Album wall. Clicking a cover starts the album from its first track. */
export function AlbumGrid({ albums }: AlbumGridProps) {
  const playTracks = usePlayer((state) => state.playTracks);

  return (
    <div className="album-grid">
      {albums.map((album) => (
        <button
          key={album.key}
          type="button"
          className="album-card"
          onClick={() => playTracks(album.tracks, 0)}
          aria-label={`播放专辑 ${album.name}`}
        >
          <div className="album-cover">
            <CoverArt cover={album.cover} alt={`${album.name} 封面`} />
            <span className="album-play" aria-hidden="true">
              <Play size={17} weight="fill" />
            </span>
          </div>
          <div className="album-name" title={album.name}>
            {album.name}
          </div>
          <div className="album-artist" title={album.artist}>
            {album.artist}
          </div>
          <div className="album-meta">
            {album.year ?? ''}
            {album.year ? ' · ' : ''}
            {album.trackCount} 首 · {formatTime(album.duration)}
          </div>
        </button>
      ))}
    </div>
  );
}
