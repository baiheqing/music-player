import { MusicNotes } from '@phosphor-icons/react';
import { coverUrl } from '@/lib/bridge';

interface CoverArtProps {
  cover: string | null;
  className?: string;
  alt?: string;
}

/** Cover image with a quiet fallback tile when a track has no embedded art. */
export function CoverArt({ cover, className = '', alt = '' }: CoverArtProps) {
  const url = coverUrl(cover);
  if (!url) {
    return (
      <div className={`${className} is-missing`} aria-hidden="true">
        <MusicNotes size={16} weight="regular" />
      </div>
    );
  }
  return <img className={className} src={url} alt={alt} loading="lazy" draggable={false} />;
}
