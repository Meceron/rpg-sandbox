import { catalogImageUrl } from '@rpg/shared';
import { useImageKey } from './imageKey';

/** The picture of an item or monster (uploaded by a world editor); nothing when it has none. */
export function CatalogImage({ file, size = 28, className = '' }: { file?: string; size?: number; className?: string }) {
  const key = useImageKey();
  if (!file) return null;
  return (
    <img className={`cat-img ${className}`} style={{ width: size, height: size }} src={catalogImageUrl(file, key)} alt="" loading="lazy" draggable={false} />
  );
}
