// The 5e rolls of the dice tray: what a throw may be for, with what the hero's sheet adds to it.
import { useEffect, useState } from 'react';
import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  checkEdge,
  deriveStats,
  exhaustionD20,
  exhaustionDisadvantage,
  magicTotals,
  withRiders,
  type Ability,
  type AttackOption,
  type Character,
  type Derived,
  type RoomView,
  type Token,
} from '@rpg/shared';
import type { Session } from '../../api';
import { useCatalog } from '../../Spells';
import type { DiceCheck } from '..';

/** The weapon attacks of the hero's token, as the server works them out (fighting styles, magic weapons ...); none without a token. */
function useHeroAttacks(view: RoomView, session: Session, hero: Character | null): AttackOption[] {
  const token = hero ? view.battle.tokens.find((t) => t.characterId === hero.id) : undefined;
  // asked for again only when the sheet or the token's weapon effects change, not on every state of the room
  const key = token ? `${token.id}|${token.riders?.find((r) => r.weaponDie)?.weaponDie ?? ''}|${JSON.stringify(hero)}` : '';
  const [got, setGot] = useState<{ key: string; list: AttackOption[] }>({ key: '', list: [] });
  const tokenId = token?.id;
  useEffect(() => {
    if (!tokenId) return;
    let live = true;
    fetch(`/api/rooms/${encodeURIComponent(session.code)}/tokens/${encodeURIComponent(tokenId)}/attacks`, {
      headers: { Authorization: `Bearer ${session.token}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: AttackOption[]) => live && setGot({ key, list }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key, tokenId, session.code, session.token]);
  return got.key === key ? got.list : [];
}

type Roll = 'check' | 'save' | 'attack';

/**
 * The advantage and disadvantage of a d20 roll by the sheet and the token, the two cancelling out: 2014 exhaustion (checks from level 1,
 * attacks and saves from level 3), armor the hero is not trained with (Strength and Dexterity), the saves the hero's features always give
 * advantage on (2024 Gnomish Cunning, Danger Sense ...).
 */
export function rollEdge(
  d: Derived | undefined,
  token: (Pick<Token, 'exhaustion' | 'conditions'> & Partial<Pick<Token, 'id' | 'riders'>>) | undefined,
  roll: Roll,
  ability: Ability | null,
  skill?: string,
): DiceCheck['edge'] {
  const dis: string[] = [];
  const adv: string[] = [];
  if (exhaustionDisadvantage(token?.exhaustion, roll)) dis.push('kimerültség');
  if (d?.untrainedArmor && (ability === 'str' || ability === 'dex')) dis.push('páncél jártasság nélkül');
  if (roll === 'save' && ability)
    for (const e of d?.defense.saveAdv ?? [])
      if (
        e.abilities?.includes(ability) &&
        !e.conditions &&
        !e.magic &&
        !(e.senses && token?.conditions.some((c) => ['blinded', 'deafened', 'incapacitated'].includes(c)))
      )
        adv.push(e.source);
  // a state of the hero: a Living Legend's Charisma, the Trickster's blessing on Stealth
  const state = roll === 'check' && ability ? checkEdge(token, ability, skill) : '';
  if (state) adv.push(state);
  if (!!dis.length === !!adv.length) return undefined;
  return dis.length ? { mode: 'dis', why: dis.join(', ') } : { mode: 'adv', why: adv.join(', ') };
}

/** The modifier of a skill, with the proficiency a feature lends for a while (Knowledge of the Ages). */
export function skillTotal(d: Pick<Derived, 'skills' | 'proficiency'> | undefined, riders: Token['riders'], id: string): number | undefined {
  const skill = d?.skills.find((s) => s.id === id);
  if (!d || !skill) return undefined;
  return skill.total + (!skill.prof && riders?.some((r) => r.skill === id) ? d.proficiency : 0);
}

const edgeNote = (edge: DiceCheck['edge']) => (edge ? ` (${edge.mode === 'adv' ? 'előny' : 'hátrány'}: ${edge.why})` : '');

export function useDiceChecks(view: RoomView, session: Session, hero: Character | null): DiceCheck[] {
  const catalog = useCatalog(view.rulesetId, view.worldId);
  const attacks = useHeroAttacks(view, session, hero);
  const riders = hero ? view.battle.tokens.find((t) => t.characterId === hero.id)?.riders : undefined;
  const d = hero && catalog ? deriveStats(hero, catalog) : undefined;
  const itemChecks = hero ? magicTotals(hero.equipment).checks : 0; // skills and saves already hold theirs
  const token = hero ? view.battle.tokens.find((t) => t.characterId === hero.id) : undefined;
  // 2024 exhaustion: -2 a level on every d20 test
  const tired = exhaustionD20(token?.exhaustion);
  const plus = (mod: number | undefined) => (mod === undefined ? undefined : mod + tired);
  // a roll of the tray: its label (with the reason of its advantage / disadvantage), its modifier and its edge
  const roll = (label: string, mod: number | undefined, kind: Roll, ability: Ability | null, extra = '', skill?: string) => {
    const edge = rollEdge(d, token, kind, ability, skill);
    return { label: `${label}${edgeNote(edge)}${extra}`, mod: plus(mod), ...(edge ? { edge } : {}) };
  };
  // Supreme Sneak (2014 Thief): Stealth with advantage when the turn's move is at most half the speed
  const sneakNote = d?.features.some((f) => /^supreme sneak$/i.test(f.name.trim()) && /half your speed/i.test(f.text ?? ''))
    ? ' (előny: Supreme Sneak, ha legfeljebb fél sebességgel mozogtál)'
    : '';
  return [
    roll('Kezdeményezés', d?.initiative, 'check', 'dex'),
    ...attacks.flatMap((a) => {
      // with the buffs on the hits (Magic Weapon's +1 and +1 on its weapon); a buff's own dice are rolled on their own
      const w = withRiders(a, riders);
      const flat = w.damage.slice(a.damage.length).reduce((n, p) => n + (p.dice ? 0 : p.flat), a.damage[0]?.flat ?? 0);
      return [roll(`Támadás: ${a.name}`, w.bonus, 'attack', 'str'), { label: `Sebzés: ${a.name}`, mod: flat }];
    }),
    ...(d?.spellAttack === undefined ? [] : [roll('Varázstámadás', d.spellAttack, 'attack', null)]),
    ...SKILLS.map((s) => roll(s.name, skillTotal(d, riders, s.id), 'check', s.ability, s.id === 'stealth' ? sneakNote : '', s.id)),
    ...ABILITIES.map((a) => roll(`${ABILITY_NAMES[a]} mentődobás`, d?.saves[a].total, 'save', a)),
    ...ABILITIES.map((a) => roll(`${ABILITY_NAMES[a]} próba`, d && d.mods[a] + itemChecks, 'check', a)),
  ];
}
