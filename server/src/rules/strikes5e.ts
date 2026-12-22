// What a subclass adds to an attack by the attacker's choice: the bonus-action attacks (War Priest, the 2014 War Magic ...) and what a hit
// brings (a die of Combat Inspiration ...). The client lists what is open now (bonusAttacksOf, hitOptionsOf); the attack checks it again.
import type { AttackChoice, AttackOption, DamagePart, Token } from '@rpg/shared';
import { addLog, UserError, type Room } from '../room-core';
import { heroOf, spendUses, usesLeft, type Hero } from './features5e';
import { turnOf } from './subclass5e';

const ruleOf = (hero: Hero | null, ...keys: string[]) => hero?.rules.find((r) => keys.includes(r.key));
const left = (t: Token, hero: Hero, key: string): number => {
  const rule = ruleOf(hero, key);
  return rule ? (usesLeft(t, rule, hero.ctx) ?? 99) : 0;
};

// ---------- bonus attacks ----------
interface BonusAttack {
  key: string;
  name: string;
  /** The hero has it at all. */
  has: (hero: Hero) => boolean;
  /** Why it cannot be made now ('' when it can). */
  why: (room: Room, t: Token, hero: Hero) => string;
  fists?: boolean;
  spend?: (t: Token, hero: Hero) => void;
}
/** The spell cast with the action of this turn, if any. */
const castNow = (room: Room, t: Token) => (t.castOn && t.castOn.turn === turnOf(room) ? t.castOn : null);

const BONUS_ATTACKS: BonusAttack[] = [
  {
    key: 'war-priest',
    name: 'War Priest',
    fists: true,
    has: (h) => !!ruleOf(h, 'war-priest', 'war-priest-2014'),
    why: (room, t, h) => {
      const rule = ruleOf(h, 'war-priest', 'war-priest-2014')!;
      if ((usesLeft(t, rule, h.ctx) ?? 1) <= 0) return 'Elfogyott a War Priest (pihenőig).';
      return rule.key === 'war-priest-2014' && room.battle.combat.active && t.attackedOn !== turnOf(room) ? 'Előbb támadj az Attack akcióval.' : '';
    },
    spend: (t, h) => spendUses(t, ruleOf(h, 'war-priest', 'war-priest-2014')!, 1),
  },
  {
    key: 'battle-magic',
    name: 'Battle Magic',
    has: (h) => !!ruleOf(h, 'battle-magic'),
    why: (room, t) => (castNow(room, t) ? '' : 'Előbb varázsolj az akcióddal.'),
  },
];

export function bonusAttacksOf(room: Room, t: Token, hero: Hero): AttackChoice[] {
  if (!room.battle.combat.active || room.battle.combat.turnTokenId !== t.id || t.bonusUsed) return [];
  return BONUS_ATTACKS.filter((x) => x.has(hero) && !x.why(room, t, hero)).map(({ key, name }) => ({ key, name }));
}

/** Check a bonus attack; gives back what to spend once the attack is certain. */
export function bonusAttack(room: Room, t: Token, hero: Hero | null, key: string, opt: AttackOption): { name: string; spend: () => void } {
  const x = BONUS_ATTACKS.find((o) => o.key === key);
  if (!x || !hero || !x.has(hero)) throw new UserError('Nincs ilyen bónusz támadásod.');
  if (opt.source !== 'weapon' && !(x.fists && opt.source === 'unarmed')) throw new UserError(`${x.name}: fegyveres támadás.`);
  if (room.battle.combat.active) {
    if (room.battle.combat.turnTokenId !== t.id) throw new UserError(`${x.name}: a saját körödben jár.`);
    const why = x.why(room, t, hero);
    if (why) throw new UserError(why);
    if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
  }
  return { name: x.name, spend: () => x.spend?.(t, hero) };
}

// ---------- what a hit brings ----------
/** The attack a choice goes with. */
export interface Strike {
  att: Token;
  tgt: Token;
  hero: Hero | null;
  opt: AttackOption;
  melee: boolean;
  ft: number;
  ownTurn: boolean;
  /** The strike is one of the Flurry of Blows. */
  flurry: boolean;
  secret: boolean;
}
interface HitOption extends AttackChoice {
  /** It can be picked now, whatever the attack. */
  open: (room: Room, t: Token, hero: Hero | null) => boolean;
  /** Why it does not go with this attack ('' when it does). */
  fits?: (room: Room, s: Strike) => string;
  /** The damage it adds to the roll. */
  part?: (room: Room, s: Strike) => DamagePart;
  /** The attack hit: pay for it and do the rest. */
  land: (room: Room, s: Strike, dealt: number) => void;
}

const HIT_OPTIONS: HitOption[] = [
  {
    key: 'inspire',
    name: 'Combat Inspiration: az inspirációs kocka a sebzésre',
    open: (_room, t) => !!t.inspiration && !!t.inspirationFight,
    part: (_room, s) => ({ dice: `1d${s.att.inspiration}`, flat: 0, type: s.opt.damage[0]?.type ?? '' }),
    land: (room, s) => {
      if (!s.att.inspiration) return;
      addLog(room, `   🎶 Combat Inspiration: +1d${s.att.inspiration} sebzés.`, s.secret);
      delete s.att.inspiration;
    },
  },
];

export const hitOptionsOf = (room: Room, t: Token): AttackChoice[] => {
  const hero = heroOf(room, t);
  return HIT_OPTIONS.filter((o) => o.open(room, t, hero)).map(({ key, name, group }) => ({ key, name, ...(group ? { group } : {}) }));
};

/** The choices that come with this attack, checked. */
export function hitOptions(room: Room, s: Strike, keys: unknown): { part?: DamagePart; land: (dealt: number) => void }[] {
  if (!Array.isArray(keys)) return [];
  const picked = [...new Set(keys.map(String))].map((key) => {
    const o = HIT_OPTIONS.find((x) => x.key === key);
    if (!o || !o.open(room, s.att, s.hero)) throw new UserError('Ez most nem jár a találathoz.');
    const why = o.fits?.(room, s) ?? '';
    if (why) throw new UserError(why);
    return o;
  });
  const groups = picked.flatMap((o) => (o.group ? [o.group] : []));
  if (new Set(groups).size < groups.length) throw new UserError('Egy találathoz csak az egyiket választhatod.');
  return picked.map((o) => ({ ...(o.part ? { part: o.part(room, s) } : {}), land: (dealt: number) => o.land(room, s, dealt) }));
}

export { left as featureLeft };
