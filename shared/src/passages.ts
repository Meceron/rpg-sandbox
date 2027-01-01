// Passages between the scenes of an adventure: a cave entrance, a city gate. One passage has two ends, each a cell on the map of a
// scene, and leads both ways. It belongs to the adventure, not to the maps, so a map that is drawn again or changed keeps its passages.

export type PassageKind = 'cave' | 'gate' | 'door' | 'stairs' | 'road' | 'portal';
export const PASSAGE_KINDS: Record<PassageKind, { name: string; icon: string }> = {
  cave: { name: 'Barlangbejárat', icon: '⛰️' },
  gate: { name: 'Városkapu', icon: '🏰' },
  door: { name: 'Ajtó', icon: '🚪' },
  stairs: { name: 'Lejárat', icon: '🪜' },
  road: { name: 'Út', icon: '🧭' },
  portal: { name: 'Portál', icon: '🌀' },
};
export const PASSAGE_LIMITS = { passages: 120, name: 40 } as const;

export interface PassageEnd {
  sceneId: string;
  q: number;
  r: number;
}

export interface Passage {
  id: string;
  kind: PassageKind;
  /** What the players read at it, on both sides. */
  name: string;
  /** Only the DM sees it; it shows itself when the party goes through. */
  secret?: boolean;
  ends: [PassageEnd, PassageEnd];
}

/** An end of a passage on the map of the table. */
export interface PassageView {
  id: string;
  q: number;
  r: number;
  kind: PassageKind;
  name: string;
  /** DM only: hidden from the players, and the title of the scene at the other end. */
  secret?: boolean;
  to?: string;
}

function cleanEnd(input: unknown): PassageEnd | null {
  const e = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const ok = (n: unknown): n is number => Number.isInteger(n) && Math.abs(n as number) <= 1000;
  if (typeof e.sceneId !== 'string' || !/^[\w-]{1,24}$/.test(e.sceneId) || !ok(e.q) || !ok(e.r)) return null;
  return { sceneId: e.sceneId, q: e.q, r: e.r };
}

/** A passage from outside cleaned up; null when it does not join two different scenes. */
export function sanitizePassage(input: unknown, makeId: () => string): Passage | null {
  const p = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const [a, b] = (Array.isArray(p.ends) ? p.ends : []).map(cleanEnd);
  if (!a || !b || a.sceneId === b.sceneId) return null;
  const kind = typeof p.kind === 'string' && Object.hasOwn(PASSAGE_KINDS, p.kind) ? (p.kind as PassageKind) : 'door';
  return {
    id: typeof p.id === 'string' && /^[\w-]{1,24}$/.test(p.id) ? p.id : makeId(),
    kind,
    name: (typeof p.name === 'string' ? p.name.trim().slice(0, PASSAGE_LIMITS.name) : '') || PASSAGE_KINDS[kind].name,
    ...(p.secret === true ? { secret: true } : {}),
    ends: [a, b],
  };
}

/** The passages of an adventure cleaned: both ends in one of its scenes, every id once. */
export function cleanPassages(input: unknown, sceneIds: Set<string>, makeId: () => string): Passage[] {
  const used = new Set<string>();
  return (Array.isArray(input) ? input.slice(0, PASSAGE_LIMITS.passages) : []).flatMap((x) => {
    const p = sanitizePassage(x, makeId);
    if (!p || !p.ends.every((e) => sceneIds.has(e.sceneId))) return [];
    if (used.has(p.id)) p.id = makeId();
    used.add(p.id);
    return [p];
  });
}
