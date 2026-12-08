// Subclasses (archetype, domain, path...): when one is due, and the class as it is with the chosen one.
import type { ClassDef } from './character';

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
    ...(sub.spellPrep ? { spellPrep: sub.spellPrep } : {}),
  };
}
