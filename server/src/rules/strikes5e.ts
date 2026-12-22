// What a subclass adds to an attack by the attacker's choice: the bonus-action attacks (War Priest, the 2014 War Magic ...) and what a hit
// brings (a die of Combat Inspiration ...). The client lists what is open now (bonusAttacksOf, hitOptionsOf); the attack checks it again.
import { companionKind, distance, psiDie, pushableSize, type AttackChoice, type AttackOption, type DamagePart, type Token } from '@rpg/shared';
import { addLog, feetPerHex, publicName, UserError, type Room } from '../room-core';
import { isCompanion } from './companion5e';
import { canReact, offerOpportunity } from './damage5e';
import { applyMastery, monsterOf } from './dnd5e';
import { addCondition } from './dying5e';
import { heroOf, spendUses, usesLeft, type Hero } from './features5e';
import { burst, canPay, deal, drag, heldFor, inState, payOnce, turnOf } from './subclass5e';
import { dropRiders, immuneTo, repel, sizeOf } from './zones5e';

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
  /** Only with this attack. */
  attackId?: string;
  /** Its damage dice instead of the weapon's. */
  dice?: string;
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
  {
    key: 'war-magic',
    name: 'War Magic',
    has: (h) => !!ruleOf(h, 'war-magic-2014'),
    why: (room, t, h) => {
      const cast = castNow(room, t);
      if (ruleOf(h, 'improved-war-magic-2014')) return cast ? '' : 'Előbb varázsolj az akcióddal.';
      return cast && cast.level === 0 ? '' : 'Előbb varázsolj egy trükköt (cantrip) az akcióddal.';
    },
  },
  {
    key: 'psychic-blade',
    name: 'Második pszichikus penge',
    attackId: 'psyblade',
    dice: '1d4',
    has: (h) => !!ruleOf(h, 'psychic-blades'),
    why: (room, t) => (t.bladeOn === turnOf(room) ? '' : 'Előbb támadj az akcióddal egy pszichikus pengével.'),
  },
];

export function bonusAttacksOf(room: Room, t: Token, hero: Hero): AttackChoice[] {
  if (!room.battle.combat.active || room.battle.combat.turnTokenId !== t.id || t.bonusUsed) return [];
  return BONUS_ATTACKS.filter((x) => x.has(hero) && !x.why(room, t, hero)).map(({ key, name, dice }) => ({ key, name, ...(dice ? { dice } : {}) }));
}

/** Check a bonus attack; gives back what to spend once the attack is certain. */
export function bonusAttack(room: Room, t: Token, hero: Hero | null, key: string, opt: AttackOption): { name: string; opt: AttackOption; spend: () => void } {
  const x = BONUS_ATTACKS.find((o) => o.key === key);
  if (!x || !hero || !x.has(hero)) throw new UserError('Nincs ilyen bónusz támadásod.');
  if (opt.source !== 'weapon' && !(x.fists && opt.source === 'unarmed')) throw new UserError(`${x.name}: fegyveres támadás.`);
  if (x.attackId && opt.id !== x.attackId) throw new UserError(`${x.name}: ez csak azzal a fegyverrel jár.`);
  if (room.battle.combat.active) {
    if (room.battle.combat.turnTokenId !== t.id) throw new UserError(`${x.name}: a saját körödben jár.`);
    const why = x.why(room, t, hero);
    if (why) throw new UserError(why);
    if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
  }
  const changed = x.dice ? { ...opt, damage: opt.damage.map((p, i) => (i === 0 ? { ...p, dice: x.dice! } : p)) } : opt;
  return { name: x.name, opt: changed, spend: () => x.spend?.(t, hero) };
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
  /** The hit was a Sneak Attack (set when the damage is made). */
  sneak?: boolean;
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

const say = (room: Room, s: Strike, text: string) => addLog(room, `   ${text}`, s.secret);
const prone = (room: Room, t: Token) => () => {
  if (immuneTo(room, t, 'prone')) return 'nem dönthető földre';
  addCondition(room, t, 'prone');
  return 'a földre kerül';
};
/** Move the target; what the line of its failed save says: it may have had nowhere to go. */
const moved = (s: Strike, move: () => void, word: string): string => {
  const { q, r } = s.tgt;
  move();
  return s.tgt.q === q && s.tgt.r === r ? 'a helyén marad' : word;
};
/** The save DC of the monk's features: 8 + proficiency + Wisdom. */
const focusDc = (hero: Hero) => 8 + hero.d.proficiency + hero.d.mods.wis;

// Open Hand Technique: one of the three with each hit of the Flurry of Blows
const openHand = (key: string, name: string, land: HitOption['land']): HitOption => ({
  key,
  name: `Open Hand: ${name}`,
  group: 'open-hand',
  open: (_room, _t, h) => !!h && !!ruleOf(h, 'open-hand', 'open-hand-2014'),
  fits: (_room, s) => (s.flurry ? '' : 'Az Open Hand Technique az Ütéssorozat (Flurry of Blows) ütéseivel jár.'),
  land,
});
// the elements: a Strength save, then 10 feet toward or away
const element = (key: string, name: string, move: (room: Room, s: Strike) => void): HitOption => ({
  key,
  name: `Elemental Attunement: ${name}`,
  group: 'element',
  open: (_room, t, h) => !!h && inState(t, 'Elemental Attunement'),
  fits: (_room, s) => (s.opt.source === 'unarmed' ? '' : 'Az elemi ütés pusztakezes támadás.'),
  land: (room, s) =>
    burst(room, s.att, s.tgt, {
      name: 'Elemental Strikes',
      ability: 'str',
      dc: focusDc(s.hero!),
      parts: [],
      failed: () => moved(s, () => move(room, s), 'elmozdul'),
    }),
});
// Psionic Strike: once a turn, a die and Intelligence; Telekinetic Thrust with it
const psionic = (key: string, name: string, failed?: (room: Room, s: Strike) => string): HitOption => ({
  key,
  name: `Psionic Strike${name}`,
  group: 'psi',
  open: (_room, t, h) => !!h && !!ruleOf(h, 'psionic-strike') && (!failed || !!ruleOf(h, 'telekinetic-thrust')) && left(t, h, 'psionic-strike') > 0,
  fits: (room, s) =>
    s.opt.source !== 'weapon' || s.ft > 30
      ? 'A Psionic Strike 30 lábon belüli fegyveres találatra jár.'
      : !s.ownTurn || (turnOf(room) && s.att.psiOn === turnOf(room))
        ? 'A Psionic Strike körönként egyszer, a saját körödben jár.'
        : '',
  land: (room, s, dealt) => {
    if (dealt <= 0 || s.tgt.dead) return;
    const hero = s.hero!;
    s.att.psiOn = turnOf(room);
    spendUses(s.att, ruleOf(hero, 'psionic-strike')!, 1);
    const flat = Math.max(0, hero.d.mods.int);
    deal(room, s.att, s.tgt, 'Psionic Strike', [{ dice: `1d${psiDie(hero.ctx.level)}`, flat, type: 'force' }]);
    if (failed && !s.tgt.dead)
      burst(room, s.att, s.tgt, {
        name: 'Telekinetic Thrust',
        ability: 'str',
        dc: 8 + hero.d.proficiency + hero.d.mods.int,
        parts: [],
        failed: () => failed(room, s),
      });
  },
});
/** A weapon the Battering Roots work with: melee, Heavy or Versatile. */
const rooted = (o: AttackOption) => o.source === 'weapon' && o.reach !== null && (!!o.heavy || !!o.versatile);
const roots = (mastery: 'Push' | 'Topple', what: string): HitOption => ({
  key: `roots-${mastery.toLowerCase()}`,
  name: `Battering Roots: ${what}`,
  group: 'roots',
  open: (_room, _t, h) => !!h && !!ruleOf(h, 'battering-roots'),
  fits: (_room, s) =>
    !rooted(s.opt) || !s.melee
      ? 'A Battering Roots Heavy vagy Versatile közelharci fegyverrel jár.'
      : !s.ownTurn
        ? 'A Battering Roots a saját körödben jár.'
        : s.opt.mastery === mastery
          ? `A fegyver már ${mastery} masteryt használ: a másikat választhatod.`
          : '',
  land: (room, s, dealt) =>
    applyMastery(room, s.att, s.tgt, { ...s.opt, mastery }, true, dealt, s.secret, { noPush: false, turnKey: turnOf(room) || null, cleaving: false }),
});
const quiverCost = (h: Hero) => (ruleOf(h, 'quivering-palm') ? 4 : 3);

const HIT_OPTIONS: HitOption[] = [
  openHand('oh-prone', 'földre dönt (Ügyesség-mentő)', (room, s) =>
    burst(room, s.att, s.tgt, {
      name: 'Open Hand Technique',
      ability: 'dex',
      dc: focusDc(s.hero!),
      parts: [],
      conditions: ['prone'],
      failed: prone(room, s.tgt),
    }),
  ),
  openHand('oh-push', '15 lábbal ellök (Erő-mentő)', (room, s) =>
    burst(room, s.att, s.tgt, {
      name: 'Open Hand Technique',
      ability: 'str',
      dc: focusDc(s.hero!),
      parts: [],
      failed: () => moved(s, () => repel(room, s.att, s.tgt, { pushFt: 15 }, 'Open Hand Technique'), 'hátralökve'),
    }),
  ),
  openHand('oh-addle', 'nem reagálhat', (room, s) => {
    // 2024: no opportunity attack until its own next turn; 2014: no reaction at all until the end of the monk's next turn
    const old = !!ruleOf(s.hero!, 'open-hand-2014');
    const T = publicName(s.tgt);
    dropRiders(s.tgt, (r) => !!r.noReact && r.spell === 'Open Hand Technique');
    const base = { spell: 'Open Hand Technique', dice: '', type: '' };
    (s.tgt.riders ??= []).push(
      old
        ? { ...base, by: s.att.id, noReact: 'all', rounds: s.ownTurn ? 2 : 1, note: 'nem reagálhat' }
        : { ...base, by: s.tgt.id, noReact: 'opportunity', untilTurnStart: true, note: 'nem tehet lehetőségi támadást' },
    );
    say(room, s, `✋ Open Hand Technique: ${T} ${old ? 'nem reagálhat a szerzetes következő köre végéig' : 'nem tehet lehetőségi támadást a köre kezdetéig'}.`);
  }),
  element('el-push', '10 lábbal ellök (Erő-mentő)', (room, s) => repel(room, s.att, s.tgt, { pushFt: 10 }, 'Elemental Strikes')),
  element('el-pull', '10 lábbal magához húz (Erő-mentő)', (room, s) => drag(room, s.att, s.tgt, 10, 'Elemental Strikes')),
  {
    key: 'quiver',
    name: 'Quivering Palm: rezgés indítása',
    open: (_room, t, h) => !!h && !!ruleOf(h, 'quivering-palm', 'quivering-palm-2014') && left(t, h, 'flurry-of-blows') >= quiverCost(h),
    fits: (_room, s) => (s.opt.source === 'unarmed' ? '' : 'A Quivering Palm pusztakezes találatra jár.'),
    land: (room, s) => {
      if (s.tgt.dead) return;
      spendUses(s.att, ruleOf(s.hero!, 'flurry-of-blows')!, quiverCost(s.hero!));
      s.att.quiver = s.tgt.id;
      say(room, s, `🖐 Quivering Palm: ${publicName(s.tgt)} testében elindul a rezgés (${quiverCost(s.hero!)} pont); egy akcióval oldható ki.`);
    },
  },
  roots('Push', '10 lábbal ellök'),
  roots('Topple', 'földre dönt (Állóképesség-mentő)'),
  {
    key: 'charge',
    name: 'Roham (20 láb egyenesen): +1d6, és a földre kerül',
    open: (room, t) => isCompanion(t) && companionKind(monsterOf(room, t) ?? { name: '' }) === 'land',
    fits: (room, s) => (s.att.movementUsed * feetPerHex(room) >= 20 ? '' : 'A rohamhoz a bestiának legalább 20 lábat kell egyenesen a célpont felé mennie.'),
    part: (_room, s) => ({ dice: '1d6', flat: 0, type: s.opt.damage[0].type }),
    land: (room, s) => {
      if (s.tgt.dead || s.tgt.hp <= 0) return;
      say(room, s, `🐾 Roham: ${publicName(s.tgt)} ${pushableSize(sizeOf(room, s.tgt), 'L') ? prone(room, s.tgt)() : 'túl nagy, talpon marad'}.`);
    },
  },
  psionic('psi', ' (pszi-kocka + Int erő-sebzés)'),
  psionic('psi-prone', ' és földre dönt (Erő-mentő)', (room, s) => prone(room, s.tgt)()),
  psionic('psi-move', ' és 10 lábbal ellök (Erő-mentő)', (room, s) =>
    moved(s, () => repel(room, s.att, s.tgt, { pushFt: 10 }, 'Telekinetic Thrust'), 'hátralökve'),
  ),
  {
    key: 'rend',
    name: 'Rend Mind: Bölcsesség-mentő vagy Elkábult',
    open: (_room, t, h) => !!h && !!ruleOf(h, 'rend-mind') && canPay(t, h, 'rend-mind', 3),
    fits: (_room, s) => (s.opt.id === 'psyblade' ? '' : 'A Rend Mind a pszichikus penge Settenkedő támadásával jár.'),
    land: (room, s) => {
      if (!s.sneak) return say(room, s, '🔮 Rend Mind: nem volt Settenkedő támadás, nem sült el.');
      if (s.tgt.dead) return;
      const hero = s.hero!;
      payOnce(s.att, hero, 'rend-mind', 3);
      const dc = 8 + hero.d.proficiency + hero.d.mods.dex;
      burst(room, s.att, s.tgt, {
        name: 'Rend Mind',
        ability: 'wis',
        dc,
        parts: [],
        conditions: ['stunned'],
        failed: () => heldFor(room, s.att, s.tgt, 'Rend Mind', 'stunned', 10, { ability: 'wis', dc }),
      });
    },
  },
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
  // the open hand's choices show only while there are strikes of a flurry left
  return HIT_OPTIONS.filter((o) => o.open(room, t, hero) && (o.group !== 'open-hand' || !!t.flurry)).map(({ key, name, group }) => ({
    key,
    name,
    ...(group ? { group } : {}),
  }));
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

// ---------- the hero's own attacks ----------
/** The attack options of a hero as its subclass changes them: Psychic Blades, the longer reach of the elements. */
export function subclassAttacks(room: Room, t: Token, hero: Hero, options: AttackOption[]): AttackOption[] {
  let out = options;
  if (inState(t, 'Elemental Attunement')) out = out.map((o) => (o.source === 'unarmed' && o.reach !== null ? { ...o, reach: o.reach + 10 } : o));
  // Battering Roots: in the hero's own turn (the server's own watch over reach is for the others' turns)
  if (ruleOf(hero, 'battering-roots') && (!room.battle.combat.active || room.battle.combat.turnTokenId === t.id))
    out = out.map((o) => (rooted(o) ? { ...o, reach: o.reach! + 10 } : o));
  if (ruleOf(hero, 'psychic-blades')) {
    const mod = Math.max(hero.d.mods.str, hero.d.mods.dex);
    out = [
      ...out,
      {
        id: 'psyblade',
        name: 'Pszichikus penge',
        bonus: mod + hero.d.proficiency,
        damage: [{ dice: '1d6', flat: mod, type: 'psychic' }],
        reach: 5,
        range: [60, 120],
        source: 'weapon',
        finesse: true,
        magical: true,
        mastery: 'Vex',
        abilityMod: mod,
      },
    ];
  }
  return out;
}

/** What a hit does by itself: Eldritch Strike; the Opportunists next to the target. */
export function hitFollows(room: Room, s: Strike): void {
  const { att, tgt, hero } = s;
  if (tgt.dead) return;
  if (hero && s.opt.source === 'weapon' && ruleOf(hero, 'eldritch-strike')) {
    dropRiders(tgt, (r) => r.spell === 'Eldritch Strike' && r.by === att.id);
    const note = `hátránnyal ment ${publicName(att)} következő varázslata ellen`;
    (tgt.riders ??= []).push({ spell: 'Eldritch Strike', by: att.id, dice: '', type: '', note, rounds: s.ownTurn ? 2 : 1 });
  }
  if (!room.battle.combat.active || att.hidden) return;
  for (const o of room.battle.tokens)
    if (
      o.id !== att.id &&
      o.id !== tgt.id &&
      o.kind !== tgt.kind &&
      canReact(o) &&
      distance(o, tgt) <= 1 &&
      heroOf(room, o)?.rules.some((r) => r.key === 'opportunist')
    )
      offerOpportunity(room, o, tgt, `${publicName(att)} eltalálta ${publicName(tgt)} lényt ${publicName(o)} mellett: Opportunist`, true);
}
