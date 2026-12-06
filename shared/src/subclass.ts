// Subclasses (archetype, domain, path...): when one is due, and the class as it is with the chosen one.
import type { ClassDef } from './character';
import type { SpellDef } from './spell';

/** The level the class chooses at: where the first feature of its subclasses comes (null: it has none). */
export function subclassLevel(cls: ClassDef | undefined): number | null {
  const levels = (cls?.subclasses ?? []).flatMap((s) => s.features.map((f) => f.level));
  return levels.length ? Math.min(...levels) : null;
}

export const subclassDue = (cls: ClassDef | undefined, level: number): boolean => {
  const at = subclassLevel(cls);
  return at !== null && level >= at;
};

/** The class with the features of the chosen subclass in it (its "… feature" placeholders make way for them). */
export function withSubclass(cls: ClassDef, subclassId: string | undefined): ClassDef {
  const sub = cls.subclasses?.find((s) => s.id === subclassId);
  if (!sub) return cls;
  const features = [...cls.features.filter((f) => !/ feature$/i.test(f.name.trim())), ...sub.features].sort((a, b) => a.level - b.level);
  return {
    ...cls,
    features,
    ...(sub.spells?.length ? { grantedSpells: sub.spells } : {}),
    ...(sub.caster ? { spellcasting: sub.caster.ability, caster: 'third' as const, spellList: sub.caster.list } : {}),
  };
}

/** The ids of the spells a class (with its subclass in) always has ready at the level; by name, a book's own spell preferred. */
export function grantedSpellIds(cls: ClassDef | undefined, level: number, spells: readonly Pick<SpellDef, 'id' | 'name' | 'source'>[]): string[] {
  const out: string[] = [];
  for (const g of cls?.grantedSpells ?? []) {
    if (g.level > level) continue;
    for (const name of g.names) {
      const found = spells.filter((s) => s.name.toLowerCase() === name);
      const hit = found.find((s) => s.source === cls?.source) ?? found[0];
      if (hit) out.push(hit.id);
    }
  }
  return out;
}
