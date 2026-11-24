import { WarningCircle, X, VinylRecord } from '@phosphor-icons/react';
import { FORMAT_LABEL } from '@shared/constants';
import { useLibrary } from '@/stores/library';

export function EmptyLibrary() {
  const chooseAndAddFolders = useLibrary((state) => state.chooseAndAddFolders);
  const loading = useLibrary((state) => state.loading);

  return (
    <div className="state">
      <div className="state-icon" aria-hidden="true">
        <VinylRecord size={30} weight="regular" />
      </div>
      <h2>曲库还是空的</h2>
      <p>选择一个存放音乐的文件夹，Resonance 会读取其中的音频标签与封面，建立本地索引。</p>
      <div className="state-actions">
        <button
          type="button"
          className="button button-primary"
          onClick={() => void chooseAndAddFolders()}
          disabled={loading}
        >
          选择文件夹
        </button>
      </div>
      <div className="state-hint">{FORMAT_LABEL}</div>
    </div>
  );
}

export function NoResults({ query }: { query: string }) {
  return (
    <div className="state">
      <div className="state-icon" aria-hidden="true">
        <VinylRecord size={30} weight="regular" />
      </div>
      <h2>没有找到匹配的内容</h2>
      <p>换个关键词试试，当前搜索: {query}</p>
    </div>
  );
}

export function LibrarySkeleton() {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: 10 }, (_, index) => (
        <div className="skeleton-row" key={index}>
          <div className="bone" style={{ width: 36, height: 36, borderRadius: 8 }} />
          <div className="bone" style={{ width: `${38 - (index % 4) * 6}%`, height: 12 }} />
          <div className="bone" style={{ width: 120, height: 12 }} />
          <div className="bone" style={{ width: 44, height: 12, marginLeft: 'auto' }} />
        </div>
      ))}
    </div>
  );
}

export function ScanBanner() {
  const scanning = useLibrary((state) => state.scanning);
  if (!scanning) return null;

  const percent = scanning.total > 0 ? Math.round((scanning.processed / scanning.total) * 100) : 0;
  const phaseLabel =
    scanning.phase === 'walking'
      ? '正在读取文件夹'
      : scanning.phase === 'parsing'
        ? '正在解析音频标签'
        : '正在保存索引';

  return (
    <div className="scan-banner" role="status">
      <span style={{ flex: 'none' }}>{phaseLabel}</span>
      <span className="meter">
        <i style={{ width: `${percent}%` }} />
      </span>
      {scanning.total > 0 && (
        <span style={{ flex: 'none', fontVariantNumeric: 'tabular-nums' }}>
          {scanning.processed} / {scanning.total}
        </span>
      )}
      {scanning.currentFile && <span className="scan-file">{scanning.currentFile}</span>}
    </div>
  );
}

export function ResultToast() {
  const lastResult = useLibrary((state) => state.lastResult);
  const dismissResult = useLibrary((state) => state.dismissResult);
  if (!lastResult) return null;

  const { added, updated, removed, skipped, durationMs } = lastResult;
  const summary = `新增 ${added} 首，更新 ${updated} 首，移除 ${removed} 首，沿用缓存 ${skipped} 首，用时 ${(durationMs / 1000).toFixed(1)} 秒`;

  return (
    <div className="result-toast" role="status">
      <span>{summary}</span>
      <button
        type="button"
        className="icon-button"
        onClick={dismissResult}
        aria-label="关闭提示"
        title="关闭"
      >
        <X size={14} weight="regular" />
      </button>
    </div>
  );
}

export function ErrorToast() {
  const error = useLibrary((state) => state.error);
  const dismissError = useLibrary((state) => state.dismissError);
  if (!error) return null;

  return (
    <div className="result-toast" role="alert">
      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <WarningCircle size={15} weight="fill" style={{ color: 'var(--danger)', flex: 'none' }} />
        {error}
      </span>
      <button type="button" className="icon-button" onClick={dismissError} aria-label="关闭错误提示">
        <X size={14} weight="regular" />
      </button>
    </div>
  );
}
