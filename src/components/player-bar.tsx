import {
  Pause,
  Play,
  Repeat,
  RepeatOnce,
  Shuffle,
  SkipBack,
  SkipForward,
  SpeakerHigh,
  SpeakerX,
} from '@phosphor-icons/react';
import { CoverArt } from '@/components/cover-art';
import { Slider } from '@/components/slider';
import { formatTime } from '@/lib/format';
import { usePlayer } from '@/stores/player';
import type { RepeatMode } from '@shared/types';

const REPEAT_ICON: Record<RepeatMode, typeof Repeat> = {
  off: Repeat,
  all: Repeat,
  one: RepeatOnce,
};

const REPEAT_TITLE: Record<RepeatMode, string> = {
  off: '列表循环：关',
  all: '列表循环：开',
  one: '单曲循环',
};

export function PlayerBar() {
  const queue = usePlayer((state) => state.queue);
  const index = usePlayer((state) => state.index);
  const isPlaying = usePlayer((state) => state.isPlaying);
  const currentTime = usePlayer((state) => state.currentTime);
  const duration = usePlayer((state) => state.duration);
  const volume = usePlayer((state) => state.volume);
  const muted = usePlayer((state) => state.muted);
  const shuffle = usePlayer((state) => state.shuffle);
  const repeat = usePlayer((state) => state.repeat);
  const hasQueue = queue.length > 0 && index >= 0;
  const current = hasQueue ? queue[index] : null;

  const toggle = usePlayer((state) => state.toggle);
  const next = usePlayer((state) => state.next);
  const previous = usePlayer((state) => state.previous);
  const seek = usePlayer((state) => state.seek);
  const setVolume = usePlayer((state) => state.setVolume);
  const toggleMuted = usePlayer((state) => state.toggleMuted);
  const toggleShuffle = usePlayer((state) => state.toggleShuffle);
  const cycleRepeat = usePlayer((state) => state.cycleRepeat);

  const RepeatIcon = REPEAT_ICON[repeat];
  const shownDuration = duration || current?.duration || 0;

  return (
    <footer className="player-bar">
      <div className="pb-now">
        {current ? (
          <>
            <CoverArt cover={current.cover} className="pb-cover" alt="" />
            <div className="pb-meta">
              <div className="pb-title" title={current.title}>
                {current.title}
              </div>
              <div className="pb-artist" title={`${current.artist} · ${current.album}`}>
                {current.artist}
              </div>
            </div>
          </>
        ) : (
          <div className="pb-meta" style={{ color: 'var(--text-3)', fontSize: 12.5 }}>
            尚未播放
          </div>
        )}
      </div>

      <div className="pb-center">
        <div className="pb-transport">
          <button
            type="button"
            className={`icon-button${shuffle ? ' is-on' : ''}`}
            onClick={toggleShuffle}
            aria-pressed={shuffle}
            aria-label="随机播放"
            title="随机播放"
            disabled={!hasQueue}
          >
            <Shuffle size={16} weight="regular" />
          </button>

          <button
            type="button"
            className="icon-button"
            onClick={previous}
            aria-label="上一首"
            title="上一首"
            disabled={!hasQueue}
          >
            <SkipBack size={18} weight="fill" />
          </button>

          <button
            type="button"
            className="play-button"
            onClick={toggle}
            aria-label={isPlaying ? '暂停' : '播放'}
            title={isPlaying ? '暂停' : '播放'}
            disabled={!hasQueue}
          >
            {isPlaying ? (
              <Pause size={19} weight="fill" />
            ) : (
              <Play size={19} weight="fill" style={{ marginLeft: 2 }} />
            )}
          </button>

          <button
            type="button"
            className="icon-button"
            onClick={next}
            aria-label="下一首"
            title="下一首"
            disabled={!hasQueue}
          >
            <SkipForward size={18} weight="fill" />
          </button>

          <button
            type="button"
            className={`icon-button${repeat !== 'off' ? ' is-on' : ''}`}
            onClick={cycleRepeat}
            aria-pressed={repeat !== 'off'}
            aria-label={REPEAT_TITLE[repeat]}
            title={REPEAT_TITLE[repeat]}
            disabled={!hasQueue}
          >
            <RepeatIcon size={16} weight="regular" />
          </button>
        </div>

        <div className="pb-progress">
          <span className="pb-time">{formatTime(currentTime)}</span>
          <Slider
            value={Math.min(currentTime, shownDuration || currentTime)}
            max={shownDuration || 1}
            onChange={(value) => seek(value)}
            ariaLabel="播放进度"
          />
          <span className="pb-time">{formatTime(shownDuration)}</span>
        </div>
      </div>

      <div className="pb-right">
        <div className="pb-volume">
          <button
            type="button"
            className="icon-button"
            onClick={toggleMuted}
            aria-label={muted ? '取消静音' : '静音'}
            title={muted ? '取消静音' : '静音'}
          >
            {muted || volume === 0 ? (
              <SpeakerX size={17} weight="regular" />
            ) : (
              <SpeakerHigh size={17} weight="regular" />
            )}
          </button>
          <Slider
            value={muted ? 0 : volume}
            max={1}
            step={0.01}
            onChange={(value) => setVolume(value)}
            ariaLabel="音量"
          />
        </div>
      </div>
    </footer>
  );
}
