// The DM's tool for thin walls: which piece a drag on the map puts up, or the eraser. Shared by the panel that offers it and the map that
// uses it, which sit far apart.
import { useSyncExternalStore } from 'react';
import type { ThinKind } from '@rpg/shared';

export type WallTool = ThinKind | 'erase' | null;

let tool: WallTool = null;
const listeners = new Set<() => void>();

export const setWallTool = (t: WallTool): void => {
  tool = t;
  for (const l of listeners) l();
};

export const useWallTool = (): WallTool =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => tool,
  );
