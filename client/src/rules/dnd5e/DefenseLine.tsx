import { ABILITY_NAMES, getRuleset, type Derived, type SaveEdge } from '@rpg/shared';

/** The damage types in Hungarian, for the sheet. */
const TYPE_NAMES: Record<string, string> = {
  acid: 'sav',
  bludgeoning: 'zúzó',
  cold: 'hideg',
  fire: 'tűz',
  force: 'erő',
  lightning: 'villám',
  necrotic: 'nekrotikus',
  piercing: 'szúró',
  poison: 'méreg',
  psychic: 'pszichikai',
  radiant: 'sugárzó',
  slashing: 'vágó',
  thunder: 'mennydörgés',
};

function edgeText(e: SaveEdge, rulesetId: string): string {
  const conditions = getRuleset(rulesetId).conditions;
  const what = [
    ...(e.abilities ?? []).map((a) => ABILITY_NAMES[a]),
    ...(e.conditions ?? []).map((c) => `${(conditions.find((x) => x.id === c)?.name ?? c).toLowerCase()} ellen`),
    ...(e.magic ? ['varázslat ellen'] : []),
  ];
  return `${what.join(', ')} (${e.source})`;
}

/**
 * What protects the hero by its features and worn items: the resistances, immunities and the saving throws it makes with advantage
 * (the engine applies them by itself). Nothing for a hero without any.
 */
export function DefenseLine({ d, rulesetId }: { d: Derived; rulesetId: string }) {
  const { resist, immune, saveAdv } = d.defense;
  if (!resist.length && !immune.length && !saveAdv.length) return null;
  const names = (types: string[]) => types.map((t) => TYPE_NAMES[t] ?? t).join(', ');
  return (
    <p className="small defense-line" title="A program magától alkalmazza: a sebzésnél és a szerver dobta mentőknél.">
      {resist.length > 0 && (
        <span>
          🛡 Ellenállás: <b>{names(resist)}</b>{' '}
        </span>
      )}
      {immune.length > 0 && (
        <span>
          · Immunis: <b>{names(immune)}</b>{' '}
        </span>
      )}
      {saveAdv.length > 0 && (
        <span>
          · Előny a mentőn: <b>{saveAdv.map((e) => edgeText(e, rulesetId)).join('; ')}</b>
        </span>
      )}
    </p>
  );
}
