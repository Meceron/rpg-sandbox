// The adventure's bestiary (DM-only: the server refuses it to players), fetched once per adventure and shared by everything that needs a
// stat block: the bestiary window, the token panel, the 5e monster abilities.
import { useEffect, useState } from 'react';
import type { MonsterDef } from '@rpg/shared';
import { api } from './api';

const loads = new Map<string, Promise<MonsterDef[]>>();

/** The bestiary of an adventure; a failed load is forgotten, so the next call tries again. */
export function loadMonsters(code: string): Promise<MonsterDef[]> {
  if (!loads.has(code))
    loads.set(
      code,
      api.monsters(code).catch((e) => {
        loads.delete(code);
        throw e;
      }),
    );
  return loads.get(code)!;
}

/** The stat block behind a monster token (null while loading, for a player, or for a token with none). */
export function useMonster(code: string, monsterId: string | null | undefined, dm: boolean): MonsterDef | null {
  const [m, setM] = useState<MonsterDef | null>(null);
  useEffect(() => {
    setM(null);
    if (!dm || !monsterId) return;
    let live = true;
    loadMonsters(code)
      .then((list) => live && setM(list.find((x) => x.id === monsterId) ?? null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [code, monsterId, dm]);
  return m;
}
