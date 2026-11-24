import { useEffect, useMemo } from 'react';
import { AlbumGrid } from '@/components/album-grid';
import { PlayerBar } from '@/components/player-bar';
import { Sidebar } from '@/components/sidebar';
import {
  EmptyLibrary,
  ErrorToast,
  LibrarySkeleton,
  NoResults,
  ResultToast,
  ScanBanner,
} from '@/components/states';
import { TrackList } from '@/components/track-list';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { filterTracks, groupAlbums, sortTracks } from '@/lib/grouping';
import { bindEngine, usePlayer } from '@/stores/player';
import { subscribeScanProgress, useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';

const TITLEBAR_COLORS = {
  dark: { color: '#0f1013', symbolColor: '#9ba0a9' },
  light: { color: '#f6f6f7', symbolColor: '#5c6067' },
} as const;

export function App() {
  const view = useUi((state) => state.view);
  const query = useUi((state) => state.query);
  const setQuery = useUi((state) => state.setQuery);
  const theme = useUi((state) => state.theme);

  const tracks = useLibrary((state) => state.tracks);
  const roots = useLibrary((state) => state.roots);
  const initialized = useLibrary((state) => state.initialized);
  const loading = useLibrary((state) => state.loading);
  const initialize = useLibrary((state) => state.initialize);

  const recent = useUi((state) => state.recent);
  const toggle = usePlayer((state) => state.toggle);
  const next = usePlayer((state) => state.next);
  const previous = usePlayer((state) => state.previous);
  const seek = usePlayer((state) => state.seek);

  const sortedTracks = useMemo(() => sortTracks(tracks), [tracks]);
  const filteredTracks = useMemo(() => filterTracks(sortedTracks, query), [sortedTracks, query]);
  const albums = useMemo(() => groupAlbums(filteredTracks), [filteredTracks]);

  const trackIndex = useMemo(() => {
    const map = new Map<string, (typeof tracks)[number]>();
    for (const track of tracks) map.set(track.id, track);
    return map;
  }, [tracks]);

  const recentTracks = useMemo(
    () =>
      recent
        .map((entry) => trackIndex.get(entry.id))
        .filter((track): track is NonNullable<typeof track> => Boolean(track)),
    [recent, trackIndex],
  );

  // Boot: library snapshot, scan progress stream, audio engine.
  useEffect(() => {
    void initialize();
    const unsubscribeProgress = subscribeScanProgress();
    const unbind = bindEngine();
    return () => {
      unsubscribeProgress();
      unbind();
    };
  }, [initialize]);

  // Theme: token swap plus the native Windows title bar overlay.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const colors = TITLEBAR_COLORS[theme];
    void window.resonance?.window.setTitleBar(colors).catch(() => undefined);
  }, [theme]);

  // Transport shortcuts. Skipped while typing in an input.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        toggle();
      } else if (event.ctrlKey && event.key === 'ArrowRight') {
        event.preventDefault();
        next();
      } else if (event.ctrlKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        previous();
      } else if (event.key === 'ArrowRight') {
        seek(usePlayer.getState().currentTime + 5);
      } else if (event.key === 'ArrowLeft') {
        seek(Math.max(0, usePlayer.getState().currentTime - 5));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [next, previous, seek, toggle]);

  const showEmpty = initialized && tracks.length === 0;
  const headings: Record<typeof view, { title: string; subtitle: string }> = {
    songs: {
      title: '曲库',
      subtitle: `${filteredTracks.length} 首 · ${roots.length} 个文件夹`,
    },
    albums: { title: '专辑', subtitle: `${albums.length} 张专辑` },
    recent: { title: '最近播放', subtitle: `${recentTracks.length} 条记录` },
  };

  const showSearch = view !== 'recent';

  return (
    <div className="app">
      <header className="titlebar">
        <span className="titlebar-mark">RESONANCE</span>
      </header>

      <div className="app-body">
        <Sidebar />

        <main className="main">
          <div className="view-header">
            <div className="view-heading">
              <h1>{headings[view].title}</h1>
              <p>{headings[view].subtitle}</p>
            </div>
            {showSearch && tracks.length > 0 && (
              <div className="search">
                <MagnifyingGlass size={15} weight="regular" />
                <input
                  type="search"
                  value={query}
                  placeholder="搜索标题、艺术家或专辑"
                  aria-label="搜索曲库"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            )}
          </div>

          <ErrorToast />
          <ResultToast />
          <ScanBanner />

          <div className="view-body">
            {showEmpty ? (
              <EmptyLibrary />
            ) : loading || (!initialized && tracks.length === 0) ? (
              <LibrarySkeleton />
            ) : view === 'songs' ? (
              filteredTracks.length > 0 ? (
                <TrackList tracks={filteredTracks} />
              ) : query ? (
                <NoResults query={query} />
              ) : null
            ) : view === 'albums' ? (
              albums.length > 0 ? (
                <div className="album-scroll">
                  <AlbumGrid albums={albums} />
                </div>
              ) : query ? (
                <NoResults query={query} />
              ) : null
            ) : recentTracks.length > 0 ? (
              <TrackList tracks={recentTracks} />
            ) : (
              <div className="state">
                <div className="state-icon" aria-hidden="true">
                  <MagnifyingGlass size={28} weight="regular" />
                </div>
                <h2>还没有播放记录</h2>
                <p>在曲库中点选任意一首曲目，这里会记录你最近听过什么。</p>
              </div>
            )}
          </div>
        </main>
      </div>

      <PlayerBar />
    </div>
  );
}
