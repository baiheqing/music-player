import {
  ClockCounterClockwise,
  FolderPlus,
  Moon,
  MusicNotes,
  Sun,
  VinylRecord,
} from '@phosphor-icons/react';
import { useLibrary } from '@/stores/library';
import { useUi } from '@/stores/ui';
import type { ViewId } from '@shared/types';

const NAV_ITEMS: Array<{ id: ViewId; label: string; icon: typeof MusicNotes }> = [
  { id: 'songs', label: '曲库', icon: MusicNotes },
  { id: 'albums', label: '专辑', icon: VinylRecord },
  { id: 'recent', label: '最近播放', icon: ClockCounterClockwise },
];

function basename(root: string): string {
  const parts = root.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? root;
}

export function Sidebar() {
  const view = useUi((state) => state.view);
  const setView = useUi((state) => state.setView);
  const theme = useUi((state) => state.theme);
  const setTheme = useUi((state) => state.setTheme);
  const trackCount = useLibrary((state) => state.tracks.length);
  const roots = useLibrary((state) => state.roots);
  const chooseAndAddFolders = useLibrary((state) => state.chooseAndAddFolders);
  const removeRoot = useLibrary((state) => state.removeRoot);

  const counts: Record<ViewId, number | null> = {
    songs: trackCount,
    albums: null,
    recent: null,
  };

  return (
    <nav className="sidebar" aria-label="导航">
      <div className="nav">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={`nav-item${view === id ? ' is-active' : ''}`}
            onClick={() => setView(id)}
            aria-current={view === id ? 'page' : undefined}
          >
            <Icon size={17} weight={view === id ? 'fill' : 'regular'} />
            {label}
            {counts[id] != null && <span className="nav-count">{counts[id]}</span>}
          </button>
        ))}
      </div>

      <div className="sidebar-footer">
        {roots.length > 0 && (
          <div className="library-roots">
            {roots.map((root) => (
              <button
                key={root}
                type="button"
                className="library-root"
                title={`${root}\n点击移除该目录`}
                onClick={() => void removeRoot(root)}
              >
                <FolderPlus size={13} weight="regular" style={{ flex: 'none' }} />
                <span>{basename(root)}</span>
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          className="button button-primary"
          onClick={() => void chooseAndAddFolders()}
        >
          <FolderPlus size={16} weight="regular" />
          添加音乐文件夹
        </button>

        <button
          type="button"
          className="icon-button"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
          title={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
        >
          {theme === 'dark' ? <Sun size={17} weight="regular" /> : <Moon size={17} weight="regular" />}
        </button>
      </div>
    </nav>
  );
}
