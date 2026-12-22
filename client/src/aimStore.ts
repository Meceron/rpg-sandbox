// The area template being aimed: the spell panel sets it, the map draws it and takes the click.
import { useSyncExternalStore } from 'react';
import type { Hex, SpellArea } from '@rpg/shared';

export interface AimState {
  casterId: string;
  area: SpellArea;
  /** The spell's range in feet for a point-origin area (null = unlimited / unknown). */
  rangeFt: number | null;
  /** The chosen cell (the point, or the direction); null = still hovering. */
  locked: Hex | null;
}

let state: AimState | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const getAim = (): AimState | null => state;

export function setAim(next: AimState | null): void {
  state = next;
  emit();
}

/** Lock (or, with null, release) the chosen cell of the current template. */
export function lockAim(at: Hex | null): void {
  if (state) setAim({ ...state, locked: at });
}

export function useAim(): AimState | null {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    () => state,
    () => state,
  );
}
