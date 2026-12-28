// HexaRPG modules. The framework (accounts, rooms, hex battle map, dice, atlas) knows nothing about a game system or a
// setting: those come as modules, each one a folder `modules/<folder>/module.json`.
//
//   rules    a rule system (D&D 5e, later Shadowrun, Trench Crusade, ...): scale, initiative, conditions, the engine that runs it
//   world    a setting (Azeroth, ...): its atlas, maps and zones
//   lexicon  a book of entries (bestiary, items, classes, races, spells) tagged with a source code
//   preset   a ready table setup: one rule system + a world + the lexicons offered (this is what a room picks)
//
// Everything here is plain data and pure functions, so the server loads the folders and the client gets the same
// manifests from /api/modules.

import { SystemError, validateSystem, type SystemDef } from './system';

export type ModuleKind = 'rules' | 'world' | 'lexicon' | 'preset';

/** The kinds of entries a lexicon can hold. */
export type LexiconKind = 'races' | 'classes' | 'monsters' | 'items' | 'spells' | 'backgrounds' | 'feats' | 'languages';
export const LEXICON_KINDS: LexiconKind[] = ['races', 'classes', 'monsters', 'items', 'spells', 'backgrounds', 'feats', 'languages'];

export interface ConditionDef {
  id: string;
  name: string;
  short: string; // 1-2 letter badge on the token
  /** The picture of the badge on the token. */
  icon: string;
  /** What it does, in a few sentences (the rules search shows it). */
  text?: string;
}

/** A rule of the system worth looking up at the table that is not an entry of a book (cover, exhaustion ...). */
export interface GlossaryEntry {
  name: string;
  /** Another name it is looked for by (the English one). */
  alias?: string;
  text: string;
}

interface Base {
  /** Unique within its kind: lowercase letters, digits and dashes. */
  id: string;
  name: string;
  description: string;
  version?: string;
  /**
   * The profiles of the server this module belongs to (HEXA_PROFILE: "full" for a development / full install, "framework" for the bare
   * framework image). Absent = every profile. A module of another profile is not loaded at all.
   */
  profiles?: string[];
}

export interface RulesModule extends Base {
  kind: 'rules';
  /** Which rules code runs this system ('5e' is the built-in one). Several modules may share an engine (D&D 5e and its variants). */
  engine: string;
  hexFeet: number; // how many feet (or metres, steps...) one hex is
  initiativeDie: number;
  conditions: ConditionDef[];
  glossary?: GlossaryEntry[];
  /** The kinds of spell effect the system's engine understands (the keys of a spell's `effects` block are engine ids; the editor offers the system's form when this is not empty). */
  spellEffects?: string[];
  /** The whole system as data, for the "generic" engine: sheet, tracks, actions (see system.ts). */
  system?: SystemDef;
}

export interface LexiconModule extends Base {
  kind: 'lexicon';
  /** The source code the entries carry (the `source` field of every entry: "WoW", "XPHB"). */
  source: string;
  /** Which entry kinds the book offers. */
  provides: LexiconKind[];
  /** The rule systems it is written for (empty = any). */
  rules?: string[];
  /** How the book is filled: an importer tool of the server with its arguments, or `via`: another lexicon's importer brings this one's entries too. */
  import?: { tool?: string; args?: string[]; via?: string };
}

export interface WorldModule extends Base {
  kind: 'world';
  /** The rule systems the setting can be played with (empty = any). */
  rules?: string[];
  /**
   * Ids this world is known by on other servers: a world pack made from another server's world (azeroth) lists that id, so an adventure
   * file made there finds its world here.
   */
  aliases?: string[];
  /**
   * The books this world is made of (several, merged: the later one wins a name both have): the tables and characters of the world get exactly
   * their races, classes, monsters, items and spells, instead of what their preset offers. An editor can change the list (world editor). A book
   * that is not installed is skipped. Absent = the preset's books and the installed packs.
   */
  lexicons?: LexiconRef[];
}

/** A lexicon a preset offers; `only` limits it to some entry kinds (the WoW book builds on the 2024 PHB's gear and spells, not its races). */
export interface LexiconRef {
  id: string;
  only?: LexiconKind[];
}

export interface PresetModule extends Base {
  kind: 'preset';
  rules: string;
  world: string | null;
  lexicons: LexiconRef[];
  /**
   * Only the installed lexicon packs whose id starts with this are offered besides the named lexicons (a preset of one edition of the rules:
   * "dnd5e-2014-"). Absent: every installed pack written for the preset's rule system, except the ones another preset claims with its prefix
   * (so the general "D&D 5e" does not mix the 2014 and the 2024 books: a rulebook has its own spells, items, races and classes).
   */
  packPrefix?: string;
  /**
   * The packs the prefix names stay offered to the other presets too (not claimed): a preset that is a second door to packs an older table
   * already plays with (the WoW rules zip: the tables made under the general "D&D 5e" keep their races, classes and monsters).
   */
  sharePacks?: boolean;
}

export type Module = RulesModule | LexiconModule | WorldModule | PresetModule;

export class ModuleError extends Error {}

/** The engine that runs a system described as data (the `system` block of its manifest). */
export const GENERIC_ENGINE = 'generic';

const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

/** A list of lexicon references ("id" or { id, only }), as a preset or a world names its books. */
export function lexiconRefs(raw: unknown): LexiconRef[] {
  const refs = Array.isArray(raw) ? raw : [];
  return refs.slice(0, 40).map((x, i) => {
    const o = typeof x === 'string' ? { id: x } : ((x ?? {}) as Record<string, unknown>);
    const lid = text(o.id, 41, `lexicons[${i}].id`);
    if (!ID.test(lid)) throw new ModuleError(`lexicons[${i}]: rossz azonosító`);
    const only = Array.isArray(o.only) ? (o.only.filter((k): k is LexiconKind => LEXICON_KINDS.includes(k as LexiconKind)) as LexiconKind[]) : undefined;
    return only?.length ? { id: lid, only } : { id: lid };
  });
}
const text = (v: unknown, max: number, what: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new ModuleError(`${what}: kötelező szöveg`);
  return v.trim().slice(0, max);
};
const optText = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const ids = (v: unknown, what: string): string[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !ID.test(x))) throw new ModuleError(`${what}: azonosítók listája kell`);
  return [...new Set(v as string[])];
};
const posNum = (v: unknown, what: string, fallback: number, max = 1000): number => {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 1 || v > max) throw new ModuleError(`${what}: 1 és ${max} közötti szám kell`);
  return v;
};

/** Check a parsed module.json and return it cleaned (unknown fields dropped). Throws a ModuleError with the reason. */
export function validateModule(raw: unknown): Module {
  if (!raw || typeof raw !== 'object') throw new ModuleError('A manifest nem objektum.');
  const r = raw as Record<string, unknown>;
  const kind = r.kind;
  if (kind !== 'rules' && kind !== 'world' && kind !== 'lexicon' && kind !== 'preset')
    throw new ModuleError('A "kind" rules, world, lexicon vagy preset lehet.');
  const id = text(r.id, 41, 'id');
  if (!ID.test(id)) throw new ModuleError(`Az azonosító (${id}) csak kisbetű, szám és kötőjel lehet.`);
  const base = {
    id,
    name: text(r.name, 80, 'name'),
    description: optText(r.description, 600),
    ...(typeof r.version === 'string' ? { version: r.version.slice(0, 20) } : {}),
    ...(ids(r.profiles, 'profiles').length ? { profiles: ids(r.profiles, 'profiles') } : {}),
  };

  switch (kind) {
    case 'rules': {
      const conds = Array.isArray(r.conditions) ? r.conditions : [];
      const conditions: ConditionDef[] = conds.map((c, i) => {
        const o = (c ?? {}) as Record<string, unknown>;
        return {
          id: text(o.id, 40, `conditions[${i}].id`),
          name: text(o.name, 60, `conditions[${i}].name`),
          short: text(o.short, 4, `conditions[${i}].short`),
          icon: text(o.icon, 8, `conditions[${i}].icon`),
          ...(optText(o.text, 1000) ? { text: optText(o.text, 1000) } : {}),
        };
      });
      const glossary = (Array.isArray(r.glossary) ? r.glossary : []).slice(0, 100).map((g, i): GlossaryEntry => {
        const o = (g ?? {}) as Record<string, unknown>;
        const alias = optText(o.alias, 60);
        return { name: text(o.name, 60, `glossary[${i}].name`), ...(alias ? { alias } : {}), text: text(o.text, 1000, `glossary[${i}].text`) };
      });
      const engine = text(r.engine, 40, 'engine');
      let system: SystemDef | undefined;
      if (engine === GENERIC_ENGINE) {
        try {
          system = validateSystem(r.system);
        } catch (e) {
          if (e instanceof SystemError) throw new ModuleError(e.message);
          throw e;
        }
      }
      return {
        ...base,
        kind,
        ...(system ? { system } : {}),
        ...(glossary.length ? { glossary } : {}),
        engine,
        hexFeet: posNum(r.hexFeet, 'hexFeet', 5, 100),
        initiativeDie: posNum(r.initiativeDie, 'initiativeDie', 20, 100),
        conditions,
        ...(Array.isArray(r.spellEffects)
          ? {
              spellEffects: r.spellEffects
                .filter((x): x is string => typeof x === 'string')
                .map((x) => x.slice(0, 30))
                .slice(0, 30),
            }
          : {}),
      };
    }
    case 'lexicon': {
      const provides = Array.isArray(r.provides) ? (r.provides.filter((k): k is LexiconKind => LEXICON_KINDS.includes(k as LexiconKind)) as LexiconKind[]) : [];
      const imp = (r.import ?? null) as Record<string, unknown> | null;
      let importSpec: LexiconModule['import'];
      if (imp && typeof imp === 'object') {
        const args = Array.isArray(imp.args)
          ? imp.args
              .filter((a): a is string => typeof a === 'string')
              .map((a) => a.slice(0, 120))
              .slice(0, 20)
          : [];
        if (typeof imp.via === 'string' && ID.test(imp.via)) importSpec = { via: imp.via };
        else if (typeof imp.tool === 'string' && ID.test(imp.tool)) importSpec = { tool: imp.tool, ...(args.length ? { args } : {}) };
        else throw new ModuleError('import: "tool" vagy "via" kell');
      }
      return {
        ...base,
        kind,
        source: text(r.source, 20, 'source'),
        provides: [...new Set(provides)],
        rules: ids(r.rules, 'rules'),
        ...(importSpec ? { import: importSpec } : {}),
      };
    }
    case 'world': {
      const books = lexiconRefs(r.lexicons);
      return {
        ...base,
        kind,
        rules: ids(r.rules, 'rules'),
        ...(ids(r.aliases, 'aliases').length ? { aliases: ids(r.aliases, 'aliases') } : {}),
        ...(books.length ? { lexicons: books } : {}),
      };
    }
    case 'preset': {
      const rules = text(r.rules, 41, 'rules');
      if (!ID.test(rules)) throw new ModuleError('A preset "rules" mezője azonosító kell.');
      const world = r.world === null || r.world === undefined ? null : text(r.world, 41, 'world');
      const lexicons = lexiconRefs(r.lexicons);
      const prefix = typeof r.packPrefix === 'string' ? r.packPrefix.trim() : '';
      if (prefix && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(prefix))
        throw new ModuleError('A preset "packPrefix" mezője azonosító-elő kell legyen (kisbetű, szám, kötőjel).');
      return {
        ...base,
        kind,
        rules,
        world,
        lexicons,
        ...(prefix ? { packPrefix: prefix } : {}),
        ...(prefix && r.sharePacks === true ? { sharePacks: true } : {}),
      };
    }
  }
}

// ---------- the registry ----------

/** The compatibility view of a preset: what the battle engine and the catalog filter used to read from a "ruleset". */
export interface Ruleset {
  id: string;
  name: string;
  description: string;
  hexFeet: number;
  initiativeDie: number;
  conditions: ConditionDef[];
  /** Rulebooks whose races, classes and monsters are offered (everything outside them is not). */
  sources: string[];
  /** Set when the world is composed of books of its own: their source codes in order (a later one wins a name both have). */
  bookOrder?: string[];
  /** Rulebooks whose items are offered. */
  itemSources: string[];
  /** Rulebooks whose spells are offered. */
  spellSources: string[];
  /** The module ids behind the preset. */
  rulesModule: string;
  engine: string;
  /** The system as data, when the generic engine runs it. */
  system?: SystemDef;
  world: string | null;
  lexicons: string[];
  /** The world does not play with subclasses. */
  noSubclasses?: boolean;
}

export class ModuleRegistry {
  private byKind: Record<ModuleKind, Map<string, Module>> = { rules: new Map(), world: new Map(), lexicon: new Map(), preset: new Map() };

  /** Installed data packs (as opposed to the modules of the repository): "kind:id". They can be removed again. */
  private packs = new Set<string>();

  /** The books an editor gave a world (world editor): they replace the manifest's own. */
  private worldBooks = new Map<string, LexiconRef[]>();

  /** The worlds where an editor switched the subclasses off. */
  private noSubclasses = new Set<string>();

  setSubclasses(worldId: string, allowed: boolean): void {
    if (allowed) this.noSubclasses.delete(worldId);
    else this.noSubclasses.add(worldId);
  }

  subclassesAllowed(worldId: string): boolean {
    return !this.noSubclasses.has(worldId);
  }

  setWorldBooks(worldId: string, refs: LexiconRef[] | null): void {
    if (refs?.length) this.worldBooks.set(worldId, refs);
    else this.worldBooks.delete(worldId);
  }

  /** The books a world is made of: the editor's list, else the manifest's; empty = the world has none of its own. */
  booksOf(worldId: string): LexiconRef[] {
    return this.worldBooks.get(worldId) ?? (this.get('world', worldId) as WorldModule | undefined)?.lexicons ?? [];
  }

  /** Did an editor give this world its list (and not the manifest)? */
  hasOwnBooks(worldId: string): boolean {
    return this.worldBooks.has(worldId);
  }

  register(m: Module): void {
    this.byKind[m.kind].set(m.id, m);
  }

  /** Register a module that came from an installed data pack. */
  registerPack(m: Module): void {
    this.register(m);
    this.packs.add(`${m.kind}:${m.id}`);
  }

  isPack(kind: ModuleKind, id: string): boolean {
    return this.packs.has(`${kind}:${id}`);
  }

  remove(kind: ModuleKind, id: string): boolean {
    this.packs.delete(`${kind}:${id}`);
    return this.byKind[kind].delete(id);
  }

  clear(): void {
    for (const k of Object.keys(this.byKind) as ModuleKind[]) this.byKind[k].clear();
    this.packs.clear();
    this.worldBooks.clear();
    this.noSubclasses.clear();
  }

  get<K extends ModuleKind>(kind: K, id: string): Extract<Module, { kind: K }> | undefined {
    return this.byKind[kind].get(id) as Extract<Module, { kind: K }> | undefined;
  }

  list(kind?: ModuleKind): Module[] {
    return kind ? [...this.byKind[kind].values()] : (Object.keys(this.byKind) as ModuleKind[]).flatMap((k) => [...this.byKind[k].values()]);
  }

  /** What is wrong with the modules' references (a preset naming a missing rule system, a lexicon for another system...); empty = fine. */
  problems(): string[] {
    const out: string[] = [];
    for (const p of this.list('preset') as PresetModule[]) {
      if (!this.get('rules', p.rules)) out.push(`preset ${p.id}: nincs "${p.rules}" szabályrendszer`);
      if (p.world && !this.get('world', p.world)) out.push(`preset ${p.id}: nincs "${p.world}" világ`);
      for (const { id: l } of p.lexicons) {
        const lex = this.get('lexicon', l);
        if (!lex) out.push(`preset ${p.id}: nincs "${l}" lexikon`);
        else if (lex.rules?.length && !lex.rules.includes(p.rules)) out.push(`preset ${p.id}: a "${l}" lexikon nem a "${p.rules}" szabályrendszerhez készült`);
      }
      const world = p.world ? this.get('world', p.world) : undefined;
      if (world?.rules?.length && !world.rules.includes(p.rules))
        out.push(`preset ${p.id}: a "${world.id}" világ nem játszható a "${p.rules}" szabályrendszerrel`);
    }
    return out;
  }

  /** The worlds that can be played with a rule system (a world with no `rules` list plays with any). */
  worldsFor(rulesModuleId: string): WorldModule[] {
    return (this.list('world') as WorldModule[]).filter((w) => !w.rules?.length || w.rules.includes(rulesModuleId));
  }

  /**
   * A preset as the thin "ruleset" the engine reads; null when the preset (or its rule system) does not exist. A world (`worldId`, else the
   * preset's own) that has books of its own is made of exactly those, merged in their order; otherwise the preset's books and the packs.
   */
  ruleset(presetId: string, worldId?: string | null): Ruleset | null {
    const p = this.get('preset', presetId);
    const rules = p ? this.get('rules', p.rules) : undefined;
    if (!p || !rules) return null;
    // the lexicons the preset names, then the installed lexicon packs written for its rule system (a pack needs no preset of its own)
    const claimed = (this.list('preset') as PresetModule[]).filter((o) => o.id !== p.id && o.packPrefix && !o.sharePacks).map((o) => o.packPrefix!);
    const worldKey = worldId || p.world;
    const composed = worldKey && this.get('world', worldKey) ? this.booksOf(worldKey) : [];
    const refs: LexiconRef[] = composed.length
      ? composed
      : [
          ...p.lexicons,
          ...(this.list('lexicon') as LexiconModule[])
            .filter(
              (l) =>
                this.isPack('lexicon', l.id) &&
                (!l.rules?.length || l.rules.includes(p.rules)) &&
                (p.packPrefix ? l.id.startsWith(p.packPrefix) : !claimed.some((c) => l.id.startsWith(c))) &&
                !p.lexicons.some((r) => r.id === l.id),
            )
            .map((l) => ({ id: l.id })),
        ];
    const books = (kinds: LexiconKind[]) => {
      const out: string[] = [];
      for (const ref of refs) {
        const lex = this.get('lexicon', ref.id);
        const offered = lex ? lex.provides.filter((k) => !ref.only || ref.only.includes(k)) : [];
        if (lex && kinds.some((k) => offered.includes(k)) && !out.includes(lex.source)) out.push(lex.source);
      }
      return out;
    };
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      hexFeet: rules.hexFeet,
      initiativeDie: rules.initiativeDie,
      conditions: rules.conditions,
      sources: books(['races', 'classes', 'monsters', 'backgrounds', 'feats', 'languages']),
      itemSources: books(['items']),
      spellSources: books(['spells']),
      rulesModule: rules.id,
      engine: rules.engine,
      ...(rules.system ? { system: rules.system } : {}),
      world: p.world,
      lexicons: refs.map((l) => l.id),
      ...(worldKey && this.noSubclasses.has(worldKey) ? { noSubclasses: true } : {}),
      // a composed world merges its books by name: the later book of the list wins
      ...(composed.length ? { bookOrder: refs.map((l) => this.get('lexicon', l.id)?.source).filter((x): x is string => !!x) } : {}),
    };
  }
}

/** The modules of this process: the server fills it from the folders, the client from /api/modules. */
export const modules = new ModuleRegistry();

/** A manifest as the server lists it for the client: `pack` marks the ones of installed packs (their books belong to the presets by themselves). */
export type ListedModule = Module & { pack?: true };

/** Put already validated manifests into the process-wide registry (replacing what was there). */
export function registerModules(list: ListedModule[]): void {
  modules.clear();
  for (const { pack, ...m } of list)
    if (pack) modules.registerPack(m as Module);
    else modules.register(m as Module);
}
