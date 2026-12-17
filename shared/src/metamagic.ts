// The Sorcerer's Metamagic at the table: which options a hero knows (its feats of the "metamagic" category), what one costs in sorcery points
// and which spells it fits. Pure data: the server applies the option in the cast (dnd5e.ts doCast), the Spell panel offers the ones that fit.
import { featKey, type FeatDef } from './background';
import { effects5e, spellReachFeet, spellTargetCount, type SpellDef } from './spell';
import type { DamageRoll } from './attack';

export type MetamagicKey = 'careful' | 'distant' | 'empowered' | 'extended' | 'heightened' | 'quickened' | 'seeking' | 'subtle' | 'transmuted' | 'twinned';

const KEYS: Record<string, MetamagicKey> = {
  carefulspell: 'careful',
  distantspell: 'distant',
  empoweredspell: 'empowered',
  extendedspell: 'extended',
  heightenedspell: 'heightened',
  quickenedspell: 'quickened',
  seekingspell: 'seeking',
  subtlespell: 'subtle',
  transmutedspell: 'transmuted',
  twinnedspell: 'twinned',
};

/** The damage types Transmuted Spell swaps between. */
export const TRANSMUTABLE = ['acid', 'cold', 'fire', 'lightning', 'poison', 'thunder'];

/** A Metamagic option a hero knows. `old`: the 2014 rules (PHB, TCE), whose costs and Twinned Spell differ. */
export interface MetamagicOption {
  key: MetamagicKey;
  name: string;
  old: boolean;
}

/** The hero's Metamagic options, from its feats (each once). */
export function metamagicOf(feats: Pick<FeatDef, 'name' | 'source' | 'category'>[]): MetamagicOption[] {
  const out = new Map<MetamagicKey, MetamagicOption>();
  for (const f of feats) {
    const key = f.category === 'metamagic' ? KEYS[featKey(f.name)] : undefined;
    if (key && !out.has(key)) out.set(key, { key, name: f.name, old: /^(phb|tce)$/i.test(f.source) });
  }
  return [...out.values()];
}

/** What the option costs on this cast, in sorcery points (2014 Twinned Spell: the spell's level, a cantrip 1). */
export function metamagicCost(o: MetamagicOption, spell: Pick<SpellDef, 'level'>, slot: number): number {
  if (o.key === 'twinned' && o.old) return Math.max(1, spell.level === 0 ? 1 : slot);
  if (o.key === 'heightened') return o.old ? 3 : 2;
  if (o.key === 'quickened') return 2;
  if (o.key === 'seeking') return o.old ? 2 : 1;
  return 1;
}

/** Twinned Spell: the spell is aimed at creatures one by one (not an area), and a higher slot (2024) or the spell itself (2014: one creature) lets one more be aimed at. */
function twinnable(o: MetamagicOption, spell: SpellDef): boolean {
  if (spell.area || spellReachFeet(spell.range) === 0) return false;
  if (o.old) return spellTargetCount(spell, spell.level) === 1 || (!!spell.attack && !spell.area);
  const fx = effects5e(spell);
  return fx ? (fx.targets?.perSlot ?? 0) > 0 : /one additional creature for each (?:spell )?slot level above/i.test(spell.higher ?? spell.text ?? '');
}

/** Does the option work on this spell (as far as the engine can tell)? */
export function metamagicFits(o: MetamagicOption, spell: SpellDef): boolean {
  switch (o.key) {
    case 'careful':
    case 'heightened':
      return !!spell.save;
    case 'distant':
      return (spellReachFeet(spell.range) ?? 0) >= 5;
    case 'empowered':
      return !!spell.damage?.length;
    case 'extended':
      return !!spell.concentration || /perc|óra|nap|minute|hour|day/i.test(spell.duration ?? '');
    case 'quickened':
      return spell.castingTime === 'action';
    case 'seeking':
      return !!spell.attack;
    case 'transmuted':
      return !!spell.damage?.some((d) => TRANSMUTABLE.includes(d.type.toLowerCase()));
    case 'twinned':
      return twinnable(o, spell);
    case 'subtle':
      return true;
  }
}

/** One line for the option's tooltip / the log: what the engine does with it. */
export const METAMAGIC_NOTE: Record<MetamagicKey, string> = {
  careful: 'a saját oldaladon álló célpontok (Karizma-módosító, legalább 1) automatikusan sikeres mentőt dobnak (2024: a felezett sebzést sem kapják)',
  distant: 'kétszeres hatótáv (az érintéses: 30 láb)',
  empowered: 'a legkisebb sebzéskockák közül Karizma-módosítónyit (legalább 1) újradobsz',
  extended: 'kétszeres időtartam (a DM tartsa számon)',
  heightened: 'az első célpont hátránnyal dobja a mentőt',
  quickened: 'akció helyett bónusz cselekvés',
  seeking: 'egy célt tévesztett varázslat-támadást újradobsz',
  subtle: 'szó és mozdulat nélkül (nem látszik, hogy varázsolsz)',
  transmuted: 'a sebzés típusa más lesz (acid, cold, fire, lightning, poison, thunder)',
  twinned: 'eggyel több célpont',
};

/**
 * Empowered Spell: the `n` lowest damage dice that rolled under their average are rolled again (the new roll stands). Changes `rolled` in
 * place and returns what changed ("3 → 6, 1 → 4"), '' when nothing did.
 */
export function empowerDamage(rolled: { damage: DamageRoll[]; total: number }, n: number, rng: () => number): string {
  const dice: { d: DamageRoll; i: number; sides: number }[] = [];
  for (const d of rolled.damage) {
    const sides = Number(/d(\d+)/i.exec(d.part.dice)?.[1] ?? 0);
    if (sides) d.values.forEach((v, i) => v < (sides + 1) / 2 && dice.push({ d, i, sides }));
  }
  dice.sort((a, b) => a.d.values[a.i] / a.sides - b.d.values[b.i] / b.sides);
  const changes: string[] = [];
  for (const { d, i, sides } of dice.slice(0, Math.max(1, n))) {
    const old = d.values[i];
    const roll = 1 + Math.floor(rng() * sides);
    d.values[i] = roll;
    d.total += roll - old;
    rolled.total += roll - old;
    changes.push(`${old} → ${roll}`);
  }
  return changes.join(', ');
}
