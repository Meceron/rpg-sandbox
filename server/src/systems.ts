// The rule systems made in the world editor (Szabályrendszer): descriptions for the generic engine, kept in the database (meta), one row for
// each. A system is two modules in the registry: the rules module itself, and a preset of the same id, so that an adventure can choose it.
import {
  GENERIC_ENGINE,
  ModuleError,
  isRuleSystem,
  modules,
  readDice,
  starterSystem,
  validateModule,
  type Module,
  type PresetModule,
  type RuleSystem,
  type SavedSystem,
  type WorldModule,
} from '@rpg/shared';
import { openDb } from './db';

export class SystemStoreError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

type Row = Omit<SavedSystem, 'uses'>;
const KEY = 'rule_system:';
export const MAX_SYSTEMS = 50;
/** The empty world its preset names: the systems have no world of their own. */
const WORLD = 'sandbox';

const slug = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 30)
    .replace(/^-|-$/g, '');

/** A description cleaned: always the generic engine, always the id it is kept under. */
function clean(id: string, input: unknown): RuleSystem {
  if (!input || typeof input !== 'object') throw new SystemStoreError('Hiányzik a rendszer leírása.');
  const raw = input as Partial<RuleSystem>;
  try {
    const m = validateModule({ ...raw, kind: 'rules', id, engine: GENERIC_ENGINE, profiles: undefined, spellEffects: undefined });
    if (!isRuleSystem(m)) throw new SystemStoreError('Hiányzik a rendszer leírása.');
    // the framework's own die (a creature without an engine's answer) is the one of the system
    return { ...m, initiativeDie: readDice(m.system.initiative.dice)!.sides };
  } catch (e) {
    if (e instanceof ModuleError) throw new SystemStoreError(e.message);
    throw e;
  }
}

const presetOf = (m: RuleSystem): PresetModule => ({
  kind: 'preset',
  id: m.id,
  name: m.name,
  description: m.description,
  rules: m.id,
  world: modules.get('world', WORLD) ? WORLD : null,
  lexicons: [],
});

export class RuleSystems {
  private rows = new Map<string, Row>();

  constructor(
    private dataDir: string,
    private uses: (id: string) => Pick<SavedSystem['uses'], 'adventures' | 'characters'> = () => ({ adventures: 0, characters: 0 }),
  ) {}

  private register(m: RuleSystem): void {
    modules.register(m);
    modules.register(presetOf(m));
  }

  /** Put the saved systems into the registry (at start, after the modules of the repository, before the worlds that name them). */
  load(): string[] {
    const saved = openDb(this.dataDir).prepare('SELECT key, value FROM meta WHERE substr(key, 1, ?) = ? ORDER BY key').all(KEY.length, KEY) as {
      key: string;
      value: string;
    }[];
    for (const { key, value } of saved) {
      const id = key.slice(KEY.length);
      try {
        if (modules.get('rules', id) || modules.get('preset', id)) throw new SystemStoreError('a repó már tartalmaz ilyen azonosítójú modult');
        const raw = JSON.parse(value) as Row;
        const row: Row = { module: clean(id, raw.module), rev: Number(raw.rev) || 1, updatedAt: Number(raw.updatedAt) || 0, ...(raw.by ? { by: raw.by } : {}) };
        this.rows.set(id, row);
        this.register(row.module);
      } catch (e) {
        console.warn(`[szabályrendszer] kihagyva: ${id}: ${(e as Error).message}`); // the row stays: nothing of the editors' work is thrown away
      }
    }
    return [...this.rows.keys()];
  }

  /** The two modules of a system made here (what the open pages need of it); empty for the ones of the repository. */
  modulesOf(id: string): Module[] {
    const row = this.rows.get(id);
    return row ? [row.module, presetOf(row.module)] : [];
  }

  private view(row: Row): SavedSystem {
    const { id } = row.module;
    const worlds = (modules.list('world') as WorldModule[]).filter((w) => w.rules?.includes(id)).map((w) => w.name);
    return { ...row, uses: { ...this.uses(id), worlds } };
  }

  list(): SavedSystem[] {
    return [...this.rows.values()].map((r) => this.view(r)).sort((a, b) => a.module.name.localeCompare(b.module.name, 'hu'));
  }

  private write(row: Row): SavedSystem {
    openDb(this.dataDir)
      .prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(KEY + row.module.id, JSON.stringify(row));
    this.rows.set(row.module.id, row);
    this.register(row.module);
    return this.view(row);
  }

  /** The names stand in one list when an adventure is made: no two may be the same. */
  private checkName(name: unknown, own?: string): string {
    const n = typeof name === 'string' ? name.trim().slice(0, 80) : '';
    if (!n) throw new SystemStoreError('Adj nevet a rendszernek.');
    const same = [...modules.list('rules'), ...modules.list('preset')].find((m) => m.id !== own && m.name.toLowerCase() === n.toLowerCase());
    if (same) throw new SystemStoreError(`Már van ilyen nevű szabályrendszer: ${same.name}`, 409);
    return n;
  }

  /** A new system: a copy of another one described as data, or (without `from`) the small one every new system starts with. */
  create(input: { name?: unknown; description?: unknown; from?: unknown }, by?: string): SavedSystem {
    if (this.rows.size >= MAX_SYSTEMS) throw new SystemStoreError(`Legfeljebb ${MAX_SYSTEMS} saját szabályrendszer lehet.`);
    const name = this.checkName(input.name);
    let base: object = starterSystem();
    if (input.from) {
      const from = modules.get('rules', String(input.from));
      if (!isRuleSystem(from)) throw new SystemStoreError('Ezt a rendszert nem lehet másolni: a szabályai programkódban vannak.');
      base = from;
    }
    const taken = (id: string) =>
      !!modules.get('rules', id) ||
      !!modules.get('preset', id) ||
      !!openDb(this.dataDir)
        .prepare('SELECT 1 FROM meta WHERE key = ?')
        .get(KEY + id);
    const root = slug(name) || 'rendszer';
    let id = root;
    for (let n = 2; taken(id); n++) id = `${root}-${n}`;
    const description = typeof input.description === 'string' ? input.description : '';
    return this.write({ module: clean(id, { ...base, name, description }), rev: 1, updatedAt: Date.now(), ...(by ? { by } : {}) });
  }

  /** Save an edited description. `rev` is the one the editor started from. */
  save(id: string, input: { rev?: unknown; module?: unknown }, by?: string): SavedSystem {
    const row = this.rows.get(id);
    if (!row) throw new SystemStoreError('Nincs ilyen saját szabályrendszer.', 404);
    if (input.rev !== row.rev) throw new SystemStoreError('Ezt a rendszert közben más is elmentette. Töltsd be újra, és abban folytasd.', 409);
    const module = clean(id, input.module);
    module.name = this.checkName(module.name, id);
    return this.write({ module, rev: row.rev + 1, updatedAt: Date.now(), ...(by ? { by } : {}) });
  }

  remove(id: string): void {
    const row = this.rows.get(id);
    if (!row) throw new SystemStoreError('Nincs ilyen saját szabályrendszer.', 404);
    const { adventures, characters, worlds } = this.view(row).uses;
    const where = [
      ...(adventures ? [`${adventures} kaland`] : []),
      ...(characters ? [`${characters} karakter`] : []),
      ...(worlds.length ? [`${worlds.length} világ (${worlds.join(', ')})`] : []),
    ];
    if (where.length) throw new SystemStoreError(`Ezt a rendszert még használják: ${where.join(', ')}. Előbb azokat kell törölni.`, 409);
    openDb(this.dataDir)
      .prepare('DELETE FROM meta WHERE key = ?')
      .run(KEY + id);
    this.rows.delete(id);
    modules.remove('rules', id);
    modules.remove('preset', id);
  }
}
