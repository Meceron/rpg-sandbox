// Filling the lexicons: each lexicon module declares how (an importer tool + arguments, or "via" another lexicon's
// importer), and this file turns the declarations into a plan and shows what each book holds now.
import type { Catalog, LexiconKind, LexiconModule, ModuleRegistry } from '@rpg/shared';
import { LEXICON_KINDS } from '@rpg/shared';

/** The importer tools the server has: the script that fills catalog files. A lexicon names one of them in its manifest. */
export const IMPORT_TOOLS: Record<string, { script: string; description: string }> = {
  '5etools': { script: 'cli.ts', description: '5e.tools adatok (races, classes, monsters, items, spells) a nyilvános GitHub-tükörből' },
  wc5e: { script: 'wc5e-cli.ts', description: 'a Warcraft 5E bestiary (wc5etools, MIT) markdown statblockjai' },
  wikidot: {
    script: 'wikidot-cli.ts',
    description: 'a két D&D 5e wiki (dnd5e.wikidot.com: 2014, dnd2024.wikidot.com: 2024): varázslatok, tárgyak, felszerelés',
  },
};

export interface ImportStep {
  /** The lexicon whose manifest asked for it. */
  lexicon: string;
  tool: string;
  script: string;
  args: string[];
}

/**
 * What to run to fill the given lexicons (all of them when none is named). A lexicon filled "via" another one is
 * covered by that one's step; two lexicons asking for the very same command run it once.
 */
export function planImports(registry: ModuleRegistry, lexiconIds?: string[]): { steps: ImportStep[]; notes: string[] } {
  const wanted = lexiconIds?.length ? lexiconIds : registry.list('lexicon').map((m) => m.id);
  const steps: ImportStep[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string, from?: string): void => {
    const lex = registry.get('lexicon', id);
    if (!lex) return void notes.push(`nincs "${id}" lexikon`);
    const spec = lex.import;
    if (!spec) return void notes.push(`${lex.id}: nincs importere (kézzel vagy a szerkesztővel tölthető)`);
    if (spec.via) {
      if (spec.via === id || from === spec.via) return void notes.push(`${lex.id}: körkörös "via"`);
      return visit(spec.via, id);
    }
    const tool = IMPORT_TOOLS[spec.tool ?? ''];
    if (!tool) return void notes.push(`${lex.id}: ismeretlen import-eszköz "${spec.tool}"`);
    const args = spec.args ?? [];
    const key = `${spec.tool} ${args.join(' ')}`;
    if (seen.has(key)) return;
    seen.add(key);
    steps.push({ lexicon: lex.id, tool: spec.tool!, script: tool.script, args });
  };
  for (const id of wanted) visit(id);
  return { steps, notes };
}

export interface LexiconStatus {
  id: string;
  name: string;
  description: string;
  source: string;
  provides: LexiconKind[];
  rules: string[];
  /** Entries per kind in the loaded catalog with this book's source code. */
  counts: Record<LexiconKind, number>;
  /** Can the server fill it (it has an importer, directly or via another lexicon). */
  importable: boolean;
  /** True when it should have entries (it provides something) and has none yet. */
  empty: boolean;
}

/** Every lexicon with how many entries of each kind the loaded catalog holds for it. */
export function lexiconStatus(registry: ModuleRegistry, catalog: Catalog): LexiconStatus[] {
  return (registry.list('lexicon') as LexiconModule[]).map((lex) => {
    const source = lex.source.toLowerCase();
    const counts = Object.fromEntries(
      LEXICON_KINDS.map((k) => [k, ((catalog[k] ?? []) as { source?: string }[]).filter((e) => String(e.source ?? '').toLowerCase() === source).length]),
    ) as Record<LexiconKind, number>;
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return {
      id: lex.id,
      name: lex.name,
      description: lex.description,
      source: lex.source,
      provides: lex.provides,
      rules: lex.rules ?? [],
      counts,
      importable: !!lex.import && (!!lex.import.via || !!IMPORT_TOOLS[lex.import.tool ?? '']),
      empty: lex.provides.length > 0 && total === 0,
    };
  });
}
