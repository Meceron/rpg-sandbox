// The 5e rolls of the dice tray: what a throw may be for, with what the hero's sheet adds to it.
import { useEffect, useState } from 'react';
import { ABILITIES, ABILITY_NAMES, SKILLS, deriveStats, magicTotals, withRiders, type AttackOption, type Character, type RoomView } from '@rpg/shared';
import type { Session } from '../../api';
import { useCatalog } from '../../Spells';
import type { DiceCheck } from '..';

/** The weapon attacks of the hero's token, as the server works them out (fighting styles, magic weapons ...); none without a token. */
function useHeroAttacks(view: RoomView, session: Session, hero: Character | null): AttackOption[] {
  const token = hero ? view.battle.tokens.find((t) => t.characterId === hero.id) : undefined;
  // asked for again only when the sheet or the token's weapon effects change, not on every state of the room
  const key = token ? `${token.id}|${token.riders?.find((r) => r.weaponDie)?.weaponDie ?? ''}|${JSON.stringify(hero)}` : '';
  const [got, setGot] = useState<{ key: string; list: AttackOption[] }>({ key: '', list: [] });
  useEffect(() => {
    if (!token) return;
    let live = true;
    fetch(`/api/rooms/${encodeURIComponent(session.code)}/tokens/${encodeURIComponent(token.id)}/attacks`, {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: AttackOption[]) => live && setGot({ key, list }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key, session.code, session.token]); // eslint-disable-line react-hooks/exhaustive-deps
  return got.key === key ? got.list : [];
}

export function useDiceChecks(view: RoomView, session: Session, hero: Character | null): DiceCheck[] {
  const catalog = useCatalog(view.rulesetId, view.worldId);
  const attacks = useHeroAttacks(view, session, hero);
  const riders = hero ? view.battle.tokens.find((t) => t.characterId === hero.id)?.riders : undefined;
  const d = hero && catalog ? deriveStats(hero, catalog) : undefined;
  const itemChecks = hero ? magicTotals(hero.equipment).checks : 0; // skills and saves already hold theirs
  // armor the hero is not trained with: Strength and Dexterity rolls (and the weapon attacks) go with disadvantage
  const armorDis = (ability: string) => (d?.untrainedArmor && (ability === 'str' || ability === 'dex') ? ' (hátrány: páncél)' : '');
  // Supreme Sneak (2014 Thief): Stealth with advantage when the turn's move is at most half the speed
  const sneakNote = d?.features.some((f) => /^supreme sneak$/i.test(f.name.trim()) && /half your speed/i.test(f.text ?? ''))
    ? ' (előny: Supreme Sneak, ha legfeljebb fél sebességgel mozogtál)'
    : '';
  return [
    { label: 'Kezdeményezés', mod: d?.initiative },
    ...attacks.flatMap((a) => {
      // with the buffs on the hits (Magic Weapon's +1 and +1 on its weapon); a buff's own dice are rolled on their own
      const w = withRiders(a, riders);
      const flat = w.damage.slice(a.damage.length).reduce((n, p) => n + (p.dice ? 0 : p.flat), a.damage[0]?.flat ?? 0);
      return [
        { label: `Támadás: ${a.name}${armorDis('str')}`, mod: w.bonus },
        { label: `Sebzés: ${a.name}`, mod: flat },
      ];
    }),
    ...(d?.spellAttack === undefined ? [] : [{ label: 'Varázstámadás', mod: d.spellAttack }]),
    ...SKILLS.map((s) => ({
      label: `${s.name}${armorDis(s.ability)}${s.id === 'stealth' ? sneakNote : ''}`,
      mod: d?.skills.find((x) => x.id === s.id)?.total,
    })),
    ...ABILITIES.map((a) => ({ label: `${ABILITY_NAMES[a]} mentődobás${armorDis(a)}`, mod: d?.saves[a].total })),
    ...ABILITIES.map((a) => ({ label: `${ABILITY_NAMES[a]} próba${armorDis(a)}`, mod: d && d.mods[a] + itemChecks })),
  ];
}
