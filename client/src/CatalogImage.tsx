import { catalogImageUrl } from '@rpg/shared';
import { getAuth } from './api';

/** The picture of an item or monster (uploaded by a world editor); nothing when it has none. */
export function CatalogImage({ file, size = 28, className = '' }: { file?: string; size?: number; className?: string }) {
  if (!file) return null;
  return <img className={`cat-img ${className}`} style={{ width: size, height: size }} src={catalogImageUrl(file, getAuth()?.token ?? '')} alt="" loading="lazy" draggable={false} />;
}
