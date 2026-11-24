import { memo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { FolderOpen, Play } from '@phosphor-icons/react';
import { CoverArt } from '@/components/cover-art';
import { bridge } from '@/lib/bridge';
import { formatTime } from '@/lib/format';
import { usePlayer } from '@/stores/player';
import type { Track } from '@shared/types';

interface TrackListProps {
  tracks: Track[];
}

function TrackRowInner({
  track,
  index,
  playing,
  onPlay,
  start,
}: {
  track: Track;
  index: number;
  playing: boolean;
  onPlay: (index: number) => void;
  start: number;
}) {
  return (
    <div
      className={`track-row${playing ? ' is-playing' : ''}`}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        transform: `translateY(${start}px)`,
      }}
      onClick={() => onPlay(index)}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onPlay(index);
      }}
      aria-label={`播放 ${track.title}`}
    >
      <div className="track-index">
        {playing ? (
          <span className="eq" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        ) : (
          <>
            <span>{index + 1}</span>
            <span className="track-play-hint" aria-hidden="true">
              <Play size={13} weight="fill" />
            </span>
          </>
        )}
      </div>

      <div className="track-main">
        <CoverArt cover={track.cover} className="track-cover" alt="" />
        <div style={{ minWidth: 0 }}>
          <div className="track-title" title={track.title}>
            {track.title}
          </div>
          <div className="track-artist" title={track.artist}>
            {track.artist}
          </div>
        </div>
      </div>

      <div className="track-album" title={`${track.album}${track.year ? ` (${track.year})` : ''}`}>
        {track.album}
      </div>

      <div className="track-end">
        <span className="track-duration">
          {track.duration > 0 ? formatTime(track.duration) : '--:--'}
        </span>
        <span className="track-actions">
          <button
            type="button"
            className="icon-button"
            title="打开文件位置"
            aria-label="打开文件位置"
            onClick={(event) => {
              event.stopPropagation();
              void bridge().library.reveal(track.path);
            }}
          >
            <FolderOpen size={15} weight="regular" />
          </button>
        </span>
      </div>
    </div>
  );
}

const TrackRow = memo(TrackRowInner);

/** Virtualized track table, shared by the library and recent-plays views. */
export function TrackList({ tracks }: TrackListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const playTracks = usePlayer((state) => state.playTracks);
  const currentId = usePlayer((state) =>
    state.index >= 0 ? (state.queue[state.index]?.id ?? null) : null,
  );

  const virtualizer = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 56,
    overscan: 10,
  });

  return (
    <div className="list-wrap">
      <div className="list-header" aria-hidden="true">
        <span>#</span>
        <span>标题</span>
        <span>专辑</span>
        <span style={{ textAlign: 'right' }}>时长</span>
      </div>

      <div className="track-scroll" ref={scrollRef}>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative', minWidth: '100%' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const track = tracks[item.index];
            if (!track) return null;
            return (
              <TrackRow
                key={track.id}
                track={track}
                index={item.index}
                start={item.start}
                playing={track.id === currentId}
                onPlay={(rowIndex) => playTracks(tracks, rowIndex)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
