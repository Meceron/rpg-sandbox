// The books of a world, as an editor put them together in the world editor (📚 Szabályok): which lexicons the setting is made of, in order
// (a later book wins a name two of them have). Kept in the database (meta), applied to the module registry, so every table and character
// of that world reads the same list. A world with no list of its own plays as before (the preset's books and the installed packs).
import { modules, lexiconRefs, type LexiconModule, type LexiconRef, type WorldModule } from '@rpg/shared';
import { openDb } from './db';

const KEY = 'world_books';
const OFF_KEY = 'world_no_subclasses';

function readOff(dataDir: string): string[] {
  const row = openDb(dataDir).prepare('SELECT value FROM meta WHERE key = ?').get(OFF_KEY) as { value: string } | undefined;
  try {
    const raw: unknown = JSON.parse(row?.value ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Switch the subclasses of a world off or on again. */
export function saveWorldSubclasses(dataDir: string, worldId: string, allowed: boolean): void {
  if (!modules.get('world', worldId)) throw new WorldBooksError('Nincs ilyen világ.');
  const off = readOff(dataDir).filter((id) => id !== worldId);
  if (!allowed) off.push(worldId);
  openDb(dataDir)
    .prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(OFF_KEY, JSON.stringify(off));
  modules.setSubclasses(worldId, allowed);
}

function read(dataDir: string): Record<string, LexiconRef[]> {
  const row = openDb(dataDir).prepare('SELECT value FROM meta WHERE key = ?').get(KEY) as { value: string } | undefined;
  if (!row) return {};
  try {
    const raw = JSON.parse(row.value) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(raw).map(([id, refs]) => [id, lexiconRefs(refs)]));
  } catch (e) {
    console.warn('[világ-könyvek] a mentett lista nem olvasható:', (e as Error).message);
    return {};
  }
}

/** Put the saved lists into the registry (at start, after the modules and the packs are loaded). */
export function loadWorldBooks(dataDir: string): void {
  for (const [worldId, refs] of Object.entries(read(dataDir))) modules.setWorldBooks(worldId, refs);
  for (const worldId of readOff(dataDir)) modules.setSubclasses(worldId, false);
}

export class WorldBooksError extends Error {}

/** Give a world its books (an empty list: back to how it played before). Returns the list as it is now. */
export function saveWorldBooks(dataDir: string, worldId: string, input: unknown): LexiconRef[] {
  const world = modules.get('world', worldId) as WorldModule | undefined;
  if (!world) throw new WorldBooksError('Nincs ilyen világ.');
  let refs: LexiconRef[];
  try {
    refs = lexiconRefs(input);
  } catch (e) {
    throw new WorldBooksError((e as Error).message);
  }
  const seen = new Set<string>();
  for (const ref of refs) {
    const lex = modules.get('lexicon', ref.id) as LexiconModule | undefined;
    if (!lex) throw new WorldBooksError(`Nincs ilyen szabálykönyv (lexikon): ${ref.id}`);
    if (seen.has(ref.id)) throw new WorldBooksError(`Kétszer szerepel: ${lex.name}`);
    seen.add(ref.id);
    if (world.rules?.length && lex.rules?.length && !lex.rules.some((r) => world.rules!.includes(r)))
      throw new WorldBooksError(`A(z) „${lex.name}” más szabályrendszerhez készült, mint ez a világ.`);
  }
  const all = read(dataDir);
  if (refs.length) all[worldId] = refs;
  else delete all[worldId];
  openDb(dataDir).prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(all));
  modules.setWorldBooks(worldId, refs.length ? refs : null);
  return modules.booksOf(worldId);
}
