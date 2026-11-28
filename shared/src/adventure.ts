// Adventure module: backstory, scenes (story, read-aloud text, hints, encounters, loot) + the players' journal.
// The adventure is DM-only; the DM shares pieces of it with the players through journal entries.
import type { EquipmentKind } from './character';

export interface Hint {
  id: string;
  text: string;
  revealed: boolean; // already shared with the players
}

export interface EncounterEntry {
  monsterId: string; // bestiary id
  count: number;
  hidden: boolean;
}

export interface LootItem {
  id: string;
  name: string;
  qty: number;
  kind: EquipmentKind; // item | armor | shield (armor/shield carry AC info for the character sheet)
  ac: number;
  dexCap: number | null;
  itemId?: string; // catalog item the loot was picked from
  note: string;
  awardedTo: string | null; // characterId
}

export interface Scene {
  id: string;
  title: string;
  story: string; // DM notes: what happens here
  readAloud: string; // boxed text the DM can read out / share
  hints: Hint[];
  encounters: EncounterEntry[];
  /** Where on the battle map picture the encounter starts (fractions of its width / height); absent = near the party's side. */
  at?: { x: number; y: number } | null;
  /** The global (atlas) map this scene is played on: a live link, the party travels there from the editor. */
  atlasMapId?: string | null;
  loot: LootItem[];
  done: boolean;
}

export interface Adventure {
  title: string;
  backstory: string;
  scenes: Scene[];
  currentSceneId: string | null;
}

export interface JournalEntry {
  id: string;
  t: number;
  title: string;
  text: string;
}

export const emptyAdventure = (): Adventure => ({ title: '', backstory: '', scenes: [], currentSceneId: null });

export const emptyScene = (id: string): Scene => ({
  id,
  title: 'Új jelenet',
  story: '',
  readAloud: '',
  hints: [],
  encounters: [],
  loot: [],
  done: false,
});

export const ADVENTURE_LIMITS = { scenes: 60, hints: 30, encounters: 20, loot: 40, journal: 200 } as const;

const num = (v: unknown, min: number, max: number, fb: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
};
const text = (v: unknown, max: number, fb = ''): string => (typeof v === 'string' ? v.slice(0, max) : fb);
const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
const uid = (v: unknown, makeId: () => string, used: Set<string>): string => {
  const id = typeof v === 'string' && /^[\w-]{1,24}$/.test(v) && !used.has(v) ? v : makeId();
  used.add(id);
  return id;
};

/** Validates and normalizes a whole adventure received from the DM's editor. */
export function sanitizeAdventure(input: unknown, makeId: () => string): Adventure {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
  const used = new Set<string>();
  const scenes = list(i.scenes, ADVENTURE_LIMITS.scenes).map((s): Scene => {
    return {
      id: uid(s?.id, makeId, used),
      title: text(s?.title, 80, 'Jelenet').trim() || 'Jelenet',
      story: text(s?.story, 8000),
      readAloud: text(s?.readAloud, 4000),
      hints: list(s?.hints, ADVENTURE_LIMITS.hints)
        .filter((h) => typeof h?.text === 'string' && h.text.trim())
        .map((h): Hint => ({ id: uid(h?.id, makeId, used), text: text(h.text, 1000), revealed: !!h.revealed })),
      encounters: list(s?.encounters, ADVENTURE_LIMITS.encounters)
        .filter((e) => typeof e?.monsterId === 'string' && e.monsterId)
        .map((e): EncounterEntry => ({ monsterId: text(e.monsterId, 80), count: num(e.count, 1, 20, 1), hidden: !!e.hidden })),
      loot: list(s?.loot, ADVENTURE_LIMITS.loot)
        .filter((l) => typeof l?.name === 'string' && l.name.trim())
        .map((l): LootItem => {
          const kind: EquipmentKind = l.kind === 'armor' || l.kind === 'shield' ? l.kind : 'item';
          return {
            id: uid(l?.id, makeId, used),
            name: text(l.name, 60).trim(),
            qty: num(l.qty, 1, 9999, 1),
            kind,
            ac: kind === 'item' ? 0 : num(l.ac, 0, 30, kind === 'shield' ? 2 : 11),
            dexCap: kind === 'armor' && l.dexCap !== null && l.dexCap !== undefined && l.dexCap !== '' ? num(l.dexCap, 0, 10, 2) : null,
            ...(typeof l.itemId === 'string' && l.itemId ? { itemId: l.itemId.slice(0, 80) } : {}),
            note: text(l.note, 300),
            awardedTo: typeof l.awardedTo === 'string' && l.awardedTo ? text(l.awardedTo, 24) : null,
          };
        }),
      at:
        s?.at && Number.isFinite(Number(s.at.x)) && Number.isFinite(Number(s.at.y))
          ? { x: Math.min(1, Math.max(0, Number(s.at.x))), y: Math.min(1, Math.max(0, Number(s.at.y))) }
          : null,
      ...(typeof s?.atlasMapId === 'string' && /^[\w-]{1,40}$/.test(s.atlasMapId) ? { atlasMapId: s.atlasMapId } : {}),
      done: !!s?.done,
    };
  });
  return {
    title: text(i.title, 80).trim(),
    backstory: text(i.backstory, 8000),
    scenes,
    currentSceneId: scenes.some((s) => s.id === i.currentSceneId) ? i.currentSceneId : null,
  };
}
