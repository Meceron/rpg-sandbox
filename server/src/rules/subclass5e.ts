// What the rarer subclass features do when they are used: the buttons of the Features panel (subclassFeature, from doFeature), and the
// abilities aimed on the map that are neither a save nor damage (heroSpecial, from doCast).
import {
  areaBounds,
  sightBlocked,
  CAPSTONE,
  distance,
  hexLine,
  inBounds,
  martialDie,
  parseDice,
  rageDamage,
  rollDamage,
  spellReachFeet,
  terrainAt,
  groundCost,
  type Ability,
  type DamagePart,
  type DamageRoll,
  type FeatureRule,
  type HeroAbility,
  type Hex,
  type Token,
  FLESH,
  SKILLS,
  WILD,
} from '@rpg/shared';
import { fxMove } from '../fx';
import { addLog, feetPerHex, publicName, UserError, type Actor, type Room } from '../room-core';
import { menacedByAngel } from './capstone5e';
import { callCompanion, companionOf } from './companion5e';
import { afterHurt, canReact, incapacitatedEndsConcentration, breakConcentration, damageTaken, evades, hurt, partsOf, saveEdge } from './damage5e';
import { ask, saveThen } from './decisions5e';
import { addHold, attackRng, releaseHolds } from './dnd5e';
import { addCondition, conditionName } from './dying5e';
import { healToken } from './rest5e';
import { heroOf, spendUses, usesLeft, type Hero } from './features5e';
import { describeParts } from './spells5e';
import { freeSpell, isAway, surge, tamedSurge } from './surge5e';
import { blessDie, dropRiders, immuneTo, repel, saveBonusOf, saveD20 } from './zones5e';

/** The turn going on ("round:token"), '' out of combat. */
export const turnOf = (room: Room): string => (room.battle.combat.active ? `${room.battle.combat.round}:${room.battle.combat.turnTokenId}` : '');

export interface FeatureUse {
  room: Room;
  t: Token;
  hero: Hero;
  rule: FeatureRule;
  p: Record<string, unknown>;
  strict: boolean;
  /** Pay for it: the turn's economy and so many uses (called once it is certain to happen). */
  settle: (uses: number) => void;
  /** The creature picked. */
  target: () => Token;
}

export const roll = (n: number, sides: number): number[] => Array.from({ length: n }, () => 1 + Math.floor(attackRng() * sides));
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
/** Temporary hit points do not add up: the bigger stays. */
export function giveTemp(t: Token, n: number): void {
  if (n > (t.tempHp ?? 0)) t.tempHp = n;
}

/** Use a feature of subclassRules.ts; false: it is not one of them. */
export function subclassFeature(u: FeatureUse): boolean {
  const { room, t, hero, rule, settle, strict } = u;
  const b = room.battle;
  const name = publicName(t);
  const level = hero.ctx.level;
  const feet = (o: Token) => distance(t, o) * feetPerHex(room);
  if (rule.aimed) throw new UserError('Ezt a pályán kell megcélozni: a Varázslatok panelen használd.');
  switch (rule.key) {
    case 'inspiring-smite': {
      if (t.smitedOn !== turnOf(room)) throw new UserError('Az Inspiring Smite közvetlenül egy Isteni sújtás után jár.');
      const near = b.tokens.filter((o) => !o.dead && o.kind === t.kind && feet(o) <= 30 && !(strict && o.hidden));
      settle(1);
      const dice = roll(2, 8);
      const total = sum(dice) + level;
      // an even share, the first ones get what is left over
      const each = Math.floor(total / near.length);
      near.forEach((o, i) => giveTemp(o, each + (i < total % near.length ? 1 : 0)));
      addLog(
        room,
        `✨ ${name}: Inspiring Smite – 2d8 [${dice.join(', ')}] +${level} = ${total} ideiglenes HP elosztva: ${near.map(publicName).join(', ')}.`,
        t.hidden,
      );
      return true;
    }
    case 'wilds-eagle':
      if (!t.raging) throw new UserError('Az Eagle bónusz cselekvése dühöngés közben jár.');
      settle(0);
      eagle(room, t);
      return true;
    case 'corona-of-light':
    case 'corona-of-light-2014':
      settle(rule.uses ? 1 : 0);
      state(t, 'Corona of Light', 10, 'fényárban áll: 60 lábon belüli ellenségei hátránnyal mentenek a tűz- és sugárzó varázslatok ellen');
      addLog(room, `☀️ ${name}: Corona of Light, 1 percig (10 kör).`, t.hidden);
      return true;
    case 'destructive-wrath':
      // armed (or put away): the use goes when the damage is rolled
      if (t.destructive) delete t.destructive;
      else t.destructive = true;
      addLog(room, `⚡ ${name} ${t.destructive ? 'élesíti' : 'leveszi'} a Destructive Wrath-ot.`, t.hidden);
      return true;
    case 'wholeness-of-body':
    case 'wholeness-of-body-2014': {
      if (t.hp >= t.maxHp) throw new UserError('Az életerőd már tele van.');
      settle(1);
      const dice = rule.key === 'wholeness-of-body' ? roll(1, martialDie(level, true)) : [];
      const healed = healToken(room, t, dice.length ? Math.max(1, dice[0] + hero.d.mods.wis) : 3 * level);
      addLog(room, `💚 ${name}: Wholeness of Body${dice.length ? ` – 1d${martialDie(level, true)} [${dice[0]}]` : ''} → +${healed} HP`, t.hidden);
      return true;
    }
    case 'quivering-palm':
    case 'quivering-palm-2014': {
      const o = b.tokens.find((x) => x.id === t.quiver);
      if (!o || o.dead) throw new UserError('Nincs elindított rezgés: előbb egy pusztakezes találattal indítsd el (a Támadás panelen).');
      settle(0);
      delete t.quiver;
      addLog(room, `🖐 ${name} kioldja a rezgést (Quivering Palm): ${publicName(o)}`, t.hidden || o.hidden);
      const dc = 8 + hero.d.proficiency + hero.d.mods.wis;
      if (rule.key === 'quivering-palm')
        burst(room, t, o, { name: 'Quivering Palm', ability: 'con', dc, parts: [{ dice: '10d12', flat: 0, type: 'force' }], half: true });
      else
        burst(room, t, o, {
          name: 'Quivering Palm',
          ability: 'con',
          dc,
          parts: [],
          failed: () => {
            const all = o.hp + (o.tempHp ?? 0) + (o.ward?.hp ?? 0);
            afterHurt(room, o, hurt(o, all), all, false, t);
            return '0 HP';
          },
          passed: () => deal(room, t, o, 'Quivering Palm', [{ dice: '10d10', flat: 0, type: 'necrotic' }]),
        });
      return true;
    }
    case 'shadow-cloak':
      if ((usesLeft(t, rule, hero.ctx) ?? 0) < 3) throw new UserError('Ehhez 3 fókuszpont kell.');
      settle(3);
      state(t, 'Cloak of Shadows', 10, 'árnyékba burkolózik: láthatatlan, az Ütéssorozata ingyen van');
      addCondition(room, t, 'invisible');
      (t.conditionTurns ??= {}).invisible = 10;
      addLog(room, `🌫 ${name}: Cloak of Shadows, 1 percig láthatatlan (10 kör).`, t.hidden);
      return true;
    case 'shadow-cloak-2014':
      settle(0);
      veil(room, t, 'Cloak of Shadows');
      return true;
    case 'elemental-attunement':
      if (inState(t, rule.names[0])) throw new UserError('Az Elemental Attunement már tart.');
      settle(1);
      state(t, 'Elemental Attunement', 100, 'pusztakézzel 10 lábbal messzebb ér, a találata elmozdíthat');
      addLog(room, `🌊 ${name}: Elemental Attunement (10 perc).`, t.hidden);
      return true;
    case 'psi-guarded-mind': {
      const bad = ['charmed', 'frightened'].filter((c) => t.conditions.includes(c));
      if (!bad.length) throw new UserError('Nem vagy sem Elbájolt, sem Megrémült.');
      settle(1);
      releaseHolds(room, t, (h) => h.conditions.some((c) => bad.includes(c)), ': Guarded Mind');
      t.conditions = t.conditions.filter((c) => !bad.includes(c));
      for (const c of bad) delete t.conditionTurns?.[c];
      addLog(room, `🔮 ${name}: Guarded Mind (pszi-kocka) – megszabadul a bűvölettől és a félelemtől.`, t.hidden);
      return true;
    }
    case 'bulwark-of-force': {
      if (!canPay(t, hero, rule.key, 1)) throw new UserError('Elfogytak a pszi-kockáid.');
      const n = Math.max(1, hero.d.mods.int);
      const who = b.tokens
        .filter((o) => !o.dead && o.kind === t.kind && feet(o) <= 30 && !(strict && o.hidden))
        .sort((a, c) => feet(a) - feet(c))
        .slice(0, n);
      settle(0);
      payOnce(t, hero, rule.key, 1);
      for (const o of who) {
        dropRiders(o, (r) => r.spell === 'Bulwark of Force');
        (o.riders ??= []).push({ spell: 'Bulwark of Force', by: t.id, dice: '', type: '', acBonus: 2, rounds: 10 });
      }
      addLog(room, `🛡 ${name}: Bulwark of Force – félfedezék (+2 AC) 1 percig: ${who.map(publicName).join(', ')}.`, t.hidden);
      return true;
    }
    case 'psychic-veil':
      if (!canPay(t, hero, rule.key, 1)) throw new UserError('Elfogytak a pszi-kockáid.');
      settle(0);
      payOnce(t, hero, rule.key, 1);
      veil(room, t, 'Psychic Veil');
      return true;
    case 'tides-of-chaos':
      settle(1);
      t.tides = true;
      addLog(room, `🎲 ${name}: Tides of Chaos – előny a következő d20-dobására.`, t.hidden);
      return true;
    case 'bastion-of-law': {
      const o = u.target();
      const n = Math.min(5, Math.max(1, Math.round(Number(u.p.mode)) || 1));
      if (feet(o) > 30) throw new UserError('A célpont túl messze van (30 láb).');
      if ((usesLeft(t, rule, hero.ctx) ?? 0) < n) throw new UserError('Nincs ennyi varázslópontod.');
      settle(n);
      for (const x of b.tokens) if (x.bastion?.by === t.id) delete x.bastion;
      o.bastion = { dice: n, by: t.id };
      addLog(room, `⚖ ${name}: Bastion of Law – ${publicName(o)} ${n}d8 védelmet kap.`, t.hidden || o.hidden);
      return true;
    }
    case 'trance-of-order':
      if (!canPay(t, hero, rule.key, 5, 'sorcery')) throw new UserError('Ehhez 5 varázslópont kell.');
      settle(0);
      payOnce(t, hero, rule.key, 5, 'sorcery');
      state(t, 'Trance of Order', 10, 'ellene nincs előny, a 10 alatti d20-dobása 10');
      addLog(room, `⚖ ${name}: Trance of Order, 1 percig (10 kör).`, t.hidden);
      return true;
    case 'clairvoyant-combatant': {
      const o = u.target();
      if (o.id === t.id) throw new UserError('Egy másik lényt válassz.');
      if (feet(o) > 30) throw new UserError('A célpont túl messze van (30 láb).');
      settle(1);
      delete t.bond;
      burst(room, t, o, {
        name: 'Clairvoyant Combatant',
        ability: 'wis',
        dc: hero.d.spellSaveDc ?? 8 + hero.d.proficiency + hero.d.mods.cha,
        parts: [],
        failed: () => {
          t.bond = o.id;
          return `hátránnyal támadja ${name}-t, ő pedig előnnyel támadja`;
        },
      });
      return true;
    }
    case 'portent': {
      const o = u.target();
      const n = Number(u.p.mode);
      const at = (t.portent ?? []).indexOf(n);
      if (at < 0) throw new UserError('Nincs ilyen Portent-kockád (a hosszú pihenő ad újakat).');
      if (t.portentOn && t.portentOn === turnOf(room)) throw new UserError('Portent körönként egyszer használható.');
      settle(0);
      t.portent = t.portent!.filter((_, i) => i !== at);
      if (turnOf(room)) t.portentOn = turnOf(room);
      o.foretold = n;
      addLog(room, `🔮 ${name}: Portent – ${publicName(o)} következő támadó- vagy mentődobása ${n} lesz.`, t.hidden || o.hidden);
      return true;
    }
    case 'vitality-of-the-tree': {
      if (!t.raging) throw new UserError('A Life-Giving Force dühöngés közben jár.');
      if (b.combat.active && b.combat.turnTokenId !== t.id) throw new UserError('Nem a te köröd.');
      if (t.lifeOn && t.lifeOn === turnOf(room)) throw new UserError('A Life-Giving Force körönként egyszer jár.');
      const o = u.target();
      if (o.id === t.id) throw new UserError('Egy másik lényt válassz.');
      if (feet(o) > 10) throw new UserError('A célpont túl messze van (10 láb).');
      settle(0);
      if (turnOf(room)) t.lifeOn = turnOf(room);
      const dice = roll(rageDamage(level), 6);
      if (sum(dice) > (o.tempHp ?? 0)) {
        o.tempHp = sum(dice);
        o.treeGift = { by: t.id, hp: sum(dice) };
      }
      addLog(room, `🌳 ${name}: Life-Giving Force – ${publicName(o)} ${dice.length}d6 [${dice.join(', ')}] ideiglenes HP-t kap.`, t.hidden || o.hidden);
      return true;
    }
    case 'primal-companion':
      callCompanion(room, t, hero, String(u.p.mode ?? ''));
      return true;
    case 'companion-command': {
      const beast = companionOf(room, t);
      if (!beast) throw new UserError('Nincs melletted a bestiád (harcon kívül idézheted meg).');
      if (!b.combat.active || b.combat.turnTokenId !== t.id) throw new UserError('Parancsot harcban, a saját körödben adhatsz.');
      const how = String(u.p.mode ?? '');
      if (!['dash', 'disengage', 'dodge'].includes(how)) throw new UserError('Válassz parancsot: rohan, kitér vagy védekezik.');
      const cmd = t.command?.turn === turnOf(room) ? t.command : undefined;
      if (cmd?.order) delete cmd.order;
      else {
        if (t.bonusUsed) throw new UserError('A bónusz cselekvésedet már elhasználtad.');
        t.bonusUsed = true;
      }
      if (how === 'dash') beast.dashes = (beast.dashes ?? 0) + 1;
      else if (how === 'disengage') beast.disengaged = true;
      else beast.dodging = true;
      const did = { dash: 'rohan (Dash)', disengage: 'kitér (Disengage)', dodge: 'védekezik (Dodge)' }[how];
      addLog(room, `🐾 ${name} parancsára ${publicName(beast)} ${did}.`, t.hidden);
      return true;
    }
    case 'tamed-surge':
      tamedSurge(room, t, String(u.p.mode ?? ''), () => settle(1));
      return true;
    case 'knowledge-of-the-ages': {
      const skill = SKILLS.find((s) => s.id === u.p.mode);
      if (!skill) throw new UserError('Válassz egy jártasságot.');
      settle(1);
      state(t, 'Knowledge of the Ages', 100, `jártas: ${skill.name}`);
      t.riders!.at(-1)!.skill = skill.id;
      addLog(room, `📚 ${name}: Knowledge of the Ages – 10 percig jártas: ${skill.name}.`, t.hidden);
      return true;
    }
    case 'read-thoughts': {
      const o = u.target();
      if (o.id === t.id) throw new UserError('Egy másik lényt válassz.');
      if (feet(o) > 60) throw new UserError('A célpont túl messze van (60 láb).');
      const safe = `rt:${t.id}`;
      if (o.auraSafe?.includes(safe)) throw new UserError(`${o.name} ellenállt: a következő hosszú pihenőig nem próbálhatod újra.`);
      settle(1);
      for (const x of b.tokens) dropRiders(x, (r) => r.spell === 'Read Thoughts' && r.by === t.id);
      burst(room, t, o, {
        name: 'Read Thoughts',
        ability: 'wis',
        dc: hero.d.spellSaveDc ?? 8 + hero.d.proficiency + hero.d.mods.wis,
        parts: [],
        failed: () => {
          const note = `${name} olvassa a gondolatait (60 lábon belül)`;
          (o.riders ??= []).push({ spell: 'Read Thoughts', by: t.id, dice: '', type: '', note, rounds: 10 });
          return `${note}, 1 percig`;
        },
        passed: () => {
          o.auraSafe = [...(o.auraSafe ?? []), safe];
        },
      });
      return true;
    }
    case 'thoughts-suggestion': {
      const open = (o: Token) => !o.dead && !!o.riders?.some((r) => r.spell === 'Read Thoughts' && r.by === t.id);
      const o = b.tokens.find(open);
      if (!o) throw new UserError('Most senkinek nem olvasod a gondolatait (előbb Read Thoughts).');
      settle(0);
      dropRiders(o, (r) => r.spell === 'Read Thoughts' && r.by === t.id);
      addLog(room, `🧠 ${name} parancsot ad ${publicName(o)} elméjének.`, t.hidden || o.hidden);
      if (!freeSpell(room, t, 'Suggestion', 2, { targetIds: [o.id] }, { sureFail: true, concentration: true }))
        addLog(room, '   ↳ Suggestion: nincs a katalógusban, a DM vezeti (a célpont nem ment ellene).', t.hidden);
      return true;
    }
    case 'visions-of-the-past':
      settle(1);
      addLog(room, `📚 ${name}: Visions of the Past – meditálni kezd, a látomásokat a DM meséli el.`, t.hidden);
      return true;
    case 'telepathic-speech': {
      const o = u.target();
      if (o.id === t.id) throw new UserError('Egy másik lényt válassz.');
      if (feet(o) > 30) throw new UserError('A célpont túl messze van (30 láb).');
      settle(0);
      state(t, 'Telepathic Speech', 10 * level, `gondolatban beszél vele: ${publicName(o)}`);
      addLog(room, `🧠 ${name}: Telepathic Speech – ${level} percig gondolatban beszélhet vele: ${publicName(o)}.`, t.hidden || o.hidden);
      return true;
    }
    case 'revelation-in-flesh': {
      const set = String(u.p.mode ?? '')
        .split('+')
        .filter((k) => FLESH[k]);
      if (!set.length || new Set(set).size !== set.length) throw new UserError('Válaszd ki, miben változik a tested.');
      if ((usesLeft(t, rule, hero.ctx) ?? 0) < set.length) throw new UserError(`Ehhez ${set.length} varázslópont kell.`);
      settle(set.length);
      state(t, 'Revelation in Flesh', 100, set.map((k) => FLESH[k]).join('; '));
      addLog(room, `🐙 ${name}: Revelation in Flesh (10 perc) – ${set.map((k) => FLESH[k]).join('; ')}.`, t.hidden);
      return true;
    }
    case 'trickery-cloak':
      settle(1);
      veil(room, t, 'Cloak of Shadows', 2);
      return true;
    default:
      return false;
  }
}

/** The Wild Heart's Eagle: Disengage and Dash at once. */
export function eagle(room: Room, t: Token): void {
  t.disengaged = true;
  t.dashes = (t.dashes ?? 0) + 1;
  addLog(room, `🦅 ${publicName(t)}: Eagle – kitér (Disengage) és rohan (Dash).`, t.hidden);
}

/** A state of the hero that lasts so many of its turns, shown on the token like a spell's effect. */
export function state(t: Token, name: string, rounds: number, note: string): void {
  dropRiders(t, (r) => r.spell === name && r.by === t.id);
  (t.riders ??= []).push({ spell: name, by: t.id, dice: '', type: '', note, rounds });
}
export const inState = (t: Token, name: string): boolean => !!t.riders?.some((r) => r.spell === name && r.by === t.id);

/** Invisible until it attacks or casts (or for so many of its turns). */
export function veil(room: Room, t: Token, name: string, turns?: number): void {
  addCondition(room, t, 'invisible');
  if (turns) (t.conditionTurns ??= {}).invisible = turns;
  t.veil = name;
  addLog(room, `🌫 ${publicName(t)} láthatatlan lesz (${name}).`, t.hidden);
}
export function unveil(room: Room, t: Token): void {
  if (!t.veil) return;
  const name = t.veil;
  delete t.veil;
  if (!t.conditions.includes('invisible')) return;
  t.conditions = t.conditions.filter((c) => c !== 'invisible');
  if (t.conditionTurns) {
    delete t.conditionTurns.invisible;
    if (!Object.keys(t.conditionTurns).length) delete t.conditionTurns;
  }
  addLog(room, `🌫 ${publicName(t)} láthatóvá válik (${name}).`, t.hidden);
}

/** Destructive Wrath: the lightning and thunder dice of this damage at their highest (the use is spent now). */
export function destructive<T extends { damage: DamageRoll[]; total: number }>(room: Room, by: Token, rolled: T): T {
  if (!by.destructive || !rolled.damage.some((d) => d.part.dice && /^(?:lightning|thunder)$/i.test(d.part.type))) return rolled;
  const hero = heroOf(room, by);
  const rule = hero?.rules.find((r) => r.key === 'destructive-wrath');
  delete by.destructive;
  if (!hero || !rule || (usesLeft(by, rule, hero.ctx) ?? 0) <= 0) return rolled;
  spendUses(by, rule, 1);
  const damage = rolled.damage.map((d) => {
    const sides = /^(?:lightning|thunder)$/i.test(d.part.type) ? (parseDice(d.part.dice)?.sides ?? 0) : 0;
    if (!sides) return d;
    const values = d.values.map(() => sides);
    const extra = d.extra.map(() => sides);
    return { ...d, values, extra, total: Math.max(0, sum(values) + sum(extra) + d.part.flat) };
  });
  addLog(room, `   ⚡ Destructive Wrath: ${publicName(by)} villám- és mennydörgés-kockái a legnagyobbat érik.`, by.hidden);
  return { ...rolled, damage, total: rolled.total + sum(damage.map((d, i) => d.total - rolled.damage[i].total)) };
}

/** Thunderbolt Strike: lightning damage pushes a Large or smaller creature 10 feet away. */
export function thunderbolt(room: Room, by: Token, t: Token, types: string[], dealt: number): void {
  if (dealt <= 0 || t.id === by.id || t.dead || !types.some((x) => /^lightning$/i.test(x))) return;
  if (heroOf(room, by)?.rules.some((r) => r.key === 'thunderbolt-strike')) repel(room, by, t, { pushFt: 10, pushMaxSize: 'L' }, 'Thunderbolt Strike');
}

/** One creature saves against a feature: damage (half on a success, when so), then what a failure brings. */
export function burst(
  room: Room,
  by: Token,
  o: Token,
  e: {
    name: string;
    ability: Ability;
    dc: number;
    parts: DamagePart[];
    half?: boolean;
    conditions?: string[];
    failed?: () => string;
    passed?: () => void;
    magic?: boolean;
  },
): void {
  const secret = by.hidden || o.hidden;
  const rolled = e.parts.length ? destructive(room, by, rollDamage(e.parts, undefined, attackRng)) : { damage: [], total: 0 };
  const blessed = blessDie(o);
  const { d20, note } = saveD20(o, e.ability, false, saveEdge(room, o, e.ability, { magic: e.magic ?? true, conditions: e.conditions ?? [] }));
  saveThen(room, o, e.ability, e.dc, d20 + saveBonusOf(room, o, e.ability) + blessed.add, (total) => {
    const ok = total >= e.dc;
    const evade = !!e.half && e.parts.length > 0 && evades(room, o, e.ability, true);
    const taken =
      !e.parts.length || (ok && (!e.half || evade))
        ? { total: 0, note: '' }
        : damageTaken(room, o, partsOf(rolled.damage), rolled.total, { magical: true, half: ok || evade });
    const h = hurt(o, taken.total);
    const more = ok ? '' : (e.failed?.() ?? '');
    addLog(
      room,
      `   ↳ ${e.name}: ${publicName(o)} ${e.ability.toUpperCase()}-mentője ${d20}${note} → ${total}${blessed.note} (DC ${e.dc}) – ${ok ? 'sikeres' : 'sikertelen'}${taken.total ? `, ${taken.total} sebzés (${describeParts(rolled.damage)}${taken.note})` : ''}${more ? `; ${more}` : ''}.`,
      secret,
    );
    if (ok) e.passed?.();
    if (taken.total <= 0) return;
    addLog(room, `   ↳ ${publicName(o)}: ${h.before} → ${o.hp}/${o.maxHp} HP`, true);
    afterHurt(room, o, h, taken.total, false, by);
    thunderbolt(room, by, o, partTypes(e.parts), taken.total);
  });
}
const partTypes = (parts: DamagePart[]): string[] => parts.map((p) => p.type);

/** Damage with no roll to hit and no save (Psionic Strike). */
export function deal(room: Room, by: Token, o: Token, name: string, parts: DamagePart[]): void {
  const rolled = rollDamage(parts, undefined, attackRng);
  const taken = damageTaken(room, o, partsOf(rolled.damage), rolled.total, { magical: true });
  const h = hurt(o, taken.total);
  addLog(room, `   ↳ ${name}: ${publicName(o)} +${taken.total} sebzés (${describeParts(rolled.damage)}${taken.note}).`, by.hidden || o.hidden);
  addLog(room, `   ↳ ${publicName(o)}: ${h.before} → ${o.hp}/${o.maxHp} HP`, true);
  if (taken.total > 0) afterHurt(room, o, h, taken.total, false, by);
}

/** A condition held for some turns, with the save again at the end of each of the creature's turns. */
export function heldFor(room: Room, by: Token, o: Token, name: string, c: string, rounds: number, save: { ability: Ability; dc: number }): string {
  if (immuneTo(room, o, c)) return 'immunis rá';
  addCondition(room, o, c);
  (o.conditionTurns ??= {})[c] = rounds;
  addHold(o, { by: by.id, spell: name, conditions: [c], save });
  incapacitatedEndsConcentration(room, o);
  return `${conditionName(room, c)} (${rounds} kör)`;
}

/** Pull a creature straight toward another, as far as the feet let, up to the cell next to it. */
export function drag(room: Room, by: Token, t: Token, ft: number, label: string): void {
  const steps = Math.floor(ft / feetPerHex(room));
  const way = hexLine(t, by).slice(1, -1);
  let n = 0;
  while (n < steps && n < way.length && standable(room, t, way[n])) n++;
  if (!n) return addLog(room, `   ↳ ${label}: ${publicName(t)} nem mozdul.`, by.hidden || t.hidden);
  jump(room, t, way[n - 1]);
  addLog(room, `   ↳ ${label}: ${publicName(t)} ${n * feetPerHex(room)} lábbal közelebb kerül.`, by.hidden || t.hidden);
}
/** A cell the token could stand on: on the map, not a wall, a closed door or blocking furniture, nobody there. */
export function standable(room: Room, t: Token, at: Hex): boolean {
  const b = room.battle;
  const terrain = terrainAt(b.terrain, at.q, at.r);
  return (
    inBounds(b.cols, b.rows, at.q, at.r) &&
    groundCost(b)(at.q, at.r) !== null &&
    terrain !== 'door' &&
    !b.tokens.some((o) => o.id !== t.id && !o.dead && o.q === at.q && o.r === at.r)
  );
}

// ---------- the psionic powers that are free once, then cost dice (until a long rest) ----------
// (the Trance of Order costs sorcery points the same way)
export const poolRule = (hero: Hero, pool: string) => hero.rules.find((r) => r.pool === pool && r.uses);
/** Whether it can be used now: not used yet, or enough Psionic Energy Dice left. */
export function canPay(t: Token, hero: Hero, key: string, dice: number, poolKey = 'psi'): boolean {
  const pool = poolRule(hero, poolKey);
  return !t.featureUsed?.[key] || (!!pool && (usesLeft(t, pool, hero.ctx) ?? 0) >= dice);
}
export function payOnce(t: Token, hero: Hero, key: string, dice: number, poolKey = 'psi'): void {
  if (!t.featureUsed?.[key]) t.featureUsed = { ...t.featureUsed, [key]: 1 };
  else spendUses(t, poolRule(hero, poolKey)!, dice);
}

/** Why a creature saves against this spell with disadvantage ('' when it does not). `ambush`: the caster was unseen (Magical Ambush). */
export function spellSaveDis(room: Room, caster: Token, o: Token, types: string[], isSpell: boolean, ambush: boolean): string {
  // Eldritch Strike: the next save against a spell of the knight that hit it
  if (isSpell && o.riders?.some((r) => r.spell === 'Eldritch Strike' && r.by === caster.id)) {
    dropRiders(o, (r) => r.spell === 'Eldritch Strike' && r.by === caster.id);
    return 'Eldritch Strike';
  }
  if (isSpell && ambush && o.id !== caster.id) return 'Magical Ambush';
  // Elder Champion: the enemies near the paladin (2014: 10 feet, 2024: its aura), against its spells and its Channel Divinity
  if (inState(caster, CAPSTONE.champion) && o.kind !== caster.kind) {
    const old = heroOf(room, caster)?.rules.some((r) => r.key === 'elder-champion-2014');
    if (distance(caster, o) * feetPerHex(room) <= (old ? 10 : 30)) return CAPSTONE.champion;
  }
  // Corona of Light: the enemies within 60 feet of the light, against any spell that deals fire or radiant damage
  if (types.some((x) => /^(?:fire|radiant)$/i.test(x))) {
    const light = room.battle.tokens.find((c) => inState(c, 'Corona of Light') && c.kind !== o.kind && distance(c, o) * feetPerHex(room) <= 60);
    if (light) return 'Corona of Light';
  }
  return '';
}

/** An ability aimed at a cell of the map: a teleport, the illusion of Invoke Duplicity. */
export function heroSpecial(room: Room, actor: Actor, t: Token, hero: Hero, own: HeroAbility, rule: FeatureRule | undefined, msg: { aim?: Hex }): void {
  const b = room.battle;
  const strict = actor.role !== 'dm';
  const inCombat = b.combat.active;
  const ownTurn = b.combat.turnTokenId === t.id;
  const bonus = own.castingTime === 'bonus';
  if (inCombat && !own.noCost && (strict || ownTurn)) {
    if (!ownTurn) throw new UserError('Nem a te köröd.');
    if (bonus ? t.bonusUsed : t.actionUsed)
      throw new UserError(bonus ? 'A bónusz cselekvésedet már elhasználtad.' : 'Az akciódat már elhasználtad ebben a körben.');
  }
  if (!msg.aim || !Number.isFinite(msg.aim.q) || !Number.isFinite(msg.aim.r)) throw new UserError('Jelöld ki a helyet a térképen.');
  const at = { q: Math.round(msg.aim.q), r: Math.round(msg.aim.r) };
  const ft = feetPerHex(room);
  const far = distance(t, at) * ft;
  const range = spellReachFeet(own.range) ?? 0;
  if (far > range) throw new UserError(`Túl messze van (${far} láb, legfeljebb ${range}).`);
  const bounds = areaBounds(b.terrain, b.cols, b.rows, b.walls);
  if (b.tokens.some((o) => o.id !== t.id && !o.dead && o.q === at.q && o.r === at.r)) throw new UserError('Ott már áll valaki.');
  if (!standable(room, t, at)) throw new UserError('Oda nem lehet: fal, ajtó, vagy a pályán kívül van.');
  if (
    strict &&
    (sightBlocked(b.walls, t, at) ||
      hexLine(t, at)
        .slice(1, -1)
        .some((h) => bounds.opaque?.(h.q, h.r)))
  )
    throw new UserError('Oda nem látsz.');
  if (own.special === 'duplicate' && t.duplicate && distance(t.duplicate, at) * ft > 30) throw new UserError('Az illúzió egyszerre 30 lábat mozog.');
  if (own.orPoints && !canPay(t, hero, own.feature, own.orPoints, 'sorcery')) throw new UserError(`${own.name}: ehhez már ${own.orPoints} varázslópont kell.`);
  // from here on nothing fails
  if (own.orPoints) payOnce(t, hero, own.feature, own.orPoints, 'sorcery');
  if (inCombat && !own.noCost) {
    if (bonus) t.bonusUsed = true;
    else {
      t.actionUsed = true;
      delete t.attacksLeft;
    }
  }
  if (rule?.uses && own.uses) spendUses(t, rule, own.uses);
  if (own.special === 'duplicate') return placeDuplicate(room, t, hero, own, at);
  teleport(room, t, own, at, far);
}

function teleport(room: Room, t: Token, own: HeroAbility, at: Hex, far: number): void {
  const from = { q: t.q, r: t.r };
  let to: Hex | undefined = at;
  let note = '';
  if (own.perPoint) {
    // the die says how far: no farther than that along the way to the chosen cell
    const [die] = roll(1, own.perPoint.sides);
    const most = die * own.perPoint.ft;
    note = ` – 1d${own.perPoint.sides} [${die}]: ${most} láb`;
    if (far > most)
      to = hexLine(t, at)
        .slice(1)
        .filter((h) => distance(t, h) * feetPerHex(room) <= most && standable(room, t, h))
        .pop();
  }
  if (to) jump(room, t, to);
  addLog(room, `✨ ${publicName(t)} ${to ? 'teleportál' : 'helyben marad'} (${own.name}${note}).`, t.hidden);
  if (own.edge) t.edge = { turn: turnOf(room), name: own.edge === 'melee' ? 'Shadow Step' : own.name, ...(own.edge === 'melee' ? { melee: true } : {}) };
  if (own.strike) t.flurry = (t.flurry ?? 0) + 1;
  delete t.charge;
  delete t.bewitch;
  if (own.spends) dropRiders(t, (r) => r.spell === own.spends && r.by === t.id);
  if (own.feature === 'travel-along-the-tree') delete t.travel;
  if (own.far) t.travelFar = true;
  if (own.step) feyStep(room, t, own.step, own.saveDc, from);
  if (own.implode) implode(room, t, own.saveDc, from);
}
/** Warping Implosion: everybody within 30 feet of the space left is crushed, and pulled as close to it as there is room. */
function implode(room: Room, t: Token, dc: number, from: Hex): void {
  const ft = feetPerHex(room);
  const near = room.battle.tokens
    .filter((o) => o.id !== t.id && !o.dead && !isAway(o) && distance(o, from) * ft <= 30)
    .sort((x, y) => distance(x, from) - distance(y, from));
  for (const o of near)
    burst(room, t, o, {
      name: 'Warping Implosion',
      ability: 'str',
      dc,
      parts: [{ dice: '3d10', flat: 0, type: 'force' }],
      half: true,
      failed: () => {
        let to: Hex | undefined;
        for (const h of hexLine(o, from).slice(1)) {
          if (!standable(room, o, h)) break;
          to = h;
        }
        if (!to) return '';
        jump(room, o, to);
        return 'odarántja';
      },
    });
}

function placeDuplicate(room: Room, t: Token, hero: Hero, own: HeroAbility, at: Hex): void {
  const old = t.duplicate;
  const conc = hero.rules.some((r) => r.key === 'invoke-duplicity-2014');
  if (!old && conc) concentrate(room, t, 'Invoke Duplicity');
  t.duplicate = { ...at, rounds: old?.rounds ?? 10, ...(conc ? { conc: true } : {}) };
  addLog(room, `🎭 ${publicName(t)} ${old ? 'arrébb küldi az illúzióját' : 'megidézi az illúzió-mását (Invoke Duplicity, 1 perc)'}.`, t.hidden);
  if (!own.swap) return;
  const from = { q: t.q, r: t.r };
  jump(room, t, at);
  t.duplicate = { ...t.duplicate, ...from };
  addLog(room, `   ↔ Trickster's Transposition: ${publicName(t)} helyet cserél vele.`, t.hidden);
}
/** The creature is somewhere else at once: no opportunity attack, the cells between are not crossed. */
export function jump(room: Room, t: Token, at: Hex): void {
  fxMove(t, 'push', [{ q: t.q, r: t.r }, at]);
  t.q = at.q;
  t.r = at.r;
}
/** Start concentrating on a feature that needs it (a spell going on ends). */
export function concentrate(room: Room, t: Token, what: string): void {
  if (t.conditions.includes('concentrating')) breakConcentration(room, t, `új koncentráció: ${what}`);
  if (!t.conditions.includes('concentrating')) t.conditions.push('concentrating');
  t.concentration = what;
  addLog(room, `🧠 ${publicName(t)} koncentrál: ${what}.`, t.hidden);
}
/** Whether the illusion of Invoke Duplicity distracts the target: it and its cleric are both next to it. */
export const distracts = (t: Token, tgt: Token): boolean => !!t.duplicate && distance(t.duplicate, tgt) <= 1 && distance(t, tgt) <= 1;
/** A turn of the cleric is over: the illusion's minute runs. */
export function duplicateAtTurnEnd(room: Room, t: Token): void {
  if (!t.duplicate) return;
  t.duplicate = { ...t.duplicate, rounds: t.duplicate.rounds - 1 };
  if (t.duplicate.rounds <= 0) endDuplicate(room, t);
}
export function endDuplicate(room: Room, t: Token): void {
  if (!t.duplicate) return;
  const conc = t.duplicate.conc;
  delete t.duplicate;
  addLog(room, `🎭 ${publicName(t)} illúziója szertefoszlik.`, t.hidden);
  if (conc && t.concentration === 'Invoke Duplicity') breakConcentration(room, t, 'az illúzió véget ért');
}

/** What a Steps of the Fey brings after the teleport. */
function feyStep(room: Room, t: Token, step: NonNullable<HeroAbility['step']>, dc: number, from: Hex): void {
  const nextTo = (at: Hex) => room.battle.tokens.filter((o) => o.id !== t.id && !o.dead && distance(o, at) <= 1);
  if (step === 'refresh') {
    const [n] = roll(1, 10);
    giveTemp(t, n);
    addLog(room, `   🧚 Refreshing Step: ${publicName(t)} 1d10 [${n}] ideiglenes HP-t kap.`, t.hidden);
  } else if (step === 'vanish') veil(room, t, 'Disappearing Step');
  else if (step === 'taunt')
    for (const o of nextTo(from))
      burst(room, t, o, {
        name: 'Taunting Step',
        ability: 'wis',
        dc,
        parts: [],
        failed: () => {
          const note = `hátránnyal támad mindenki mást, mint ${publicName(t)}`;
          (o.riders ??= []).push({ spell: 'Taunting Step', by: t.id, dice: '', type: '', note, untilTurnStart: true });
          return note;
        },
      });
  else {
    // the space left or the one reached: where it hurts more enemies than friends
    const worth = (list: Token[]) => list.reduce((n, o) => n + (o.kind === t.kind ? -1 : 1), 0);
    const [there, here] = [nextTo(from), nextTo(t)];
    for (const o of worth(here) >= worth(there) ? here : there)
      burst(room, t, o, { name: 'Dreadful Step', ability: 'wis', dc, parts: [{ dice: '2d10', flat: 0, type: 'psychic' }] });
  }
}

// ---------- what decides an attack roll (a weapon's and a spell's) ----------
/** The advantage and disadvantage the features of the two give; what is used up by the roll is taken off with `spendEdges`. */
export function featureEdges(att: Token, tgt: Token, mods: { adv: string[]; dis: string[] }): void {
  if (att.tides) mods.adv.push('Tides of Chaos');
  if (att.bond === tgt.id) mods.adv.push('Clairvoyant Combatant');
  if (tgt.bond === att.id) mods.dis.push('Clairvoyant Combatant');
  if (att.wardEdge === tgt.id) mods.adv.push('Entropic Ward');
  if (menacedByAngel(tgt)) mods.adv.push(CAPSTONE.angel);
  if (att.riders?.some((r) => r.spell === 'Taunting Step' && r.by !== tgt.id)) mods.dis.push('Taunting Step');
  if (inState(tgt, 'Trance of Order')) mods.adv.length = 0;
}
export function spendEdges(att: Token, tgt: Token): void {
  delete att.tides;
  if (att.wardEdge === tgt.id) delete att.wardEdge;
}
/** The d20s of a roll: a Portent decides them, the Trance of Order lifts a low one to 10; otherwise the ones given. */
export function fatedD20(t: Token, mode: 'adv' | 'dis' | 'normal', given?: number[]): number[] | undefined {
  const n = mode === 'normal' ? 1 : 2;
  if (t.foretold) {
    const d20 = Array<number>(n).fill(t.foretold);
    delete t.foretold;
    return d20;
  }
  if (!inState(t, 'Trance of Order')) return given;
  const d20 = given?.length === n ? given : roll(n, 20);
  return (mode === 'dis' ? Math.min(...d20) : Math.max(...d20)) < 10 ? d20.map(() => 10) : d20;
}

/** The conditions of a creature as another one meets them: the invisible one is seen by who sees the invisible. */
export function seenConditions(room: Room, viewer: Token, o: Token, attacking = false): string[] {
  if (!o.conditions.includes('invisible')) return o.conditions;
  const ft = distance(viewer, o) * feetPerHex(room);
  // Feral Senses: 2024 sees it within 30 feet; 2014 only attacks it as if it did
  const feral = (key: string) => !!heroOf(room, viewer)?.rules.some((r) => r.key === key);
  if (!seesInvisible(viewer, ft) && !(ft <= 30 && feral('feral-senses')) && !(attacking && feral('feral-senses-2014'))) return o.conditions;
  return o.conditions.filter((c) => c !== 'invisible');
}
const seesInvisible = (t: Token, ft: number): boolean =>
  inState(t, WILD.see) ||
  !!t.riders?.some((r) => r.spell === 'See Invisibility' || (ft <= 60 && r.spell === 'Revelation in Flesh' && r.note?.includes(FLESH.see)));

/** Portent (a Diviner): the d20s of the long rest. */
export function rollPortent(room: Room, t: Token): void {
  const rules = heroOf(room, t)?.rules ?? [];
  delete t.portent;
  if (!rules.some((r) => r.key === 'portent')) return;
  t.portent = roll(rules.some((r) => r.key === 'greater-portent') ? 3 : 2, 20);
  addLog(room, `🔮 ${publicName(t)}: Portent – ${t.portent.join(', ')}.`, t.hidden);
}

// ---------- after a spell cast with a slot ----------
/** Expert Divination, Bewitching Magic, the Wild Magic Surge. */
export function afterSlotSpell(room: Room, t: Token, hero: Hero, spell: { school: string; castingTime: string }, slot: number): void {
  const rule = (key: string) => hero.rules.find((r) => r.key === key);
  if (rule('expert-divination') && spell.school === 'D' && slot >= 2) {
    const used = t.slotsUsed ?? [];
    for (let lv = Math.min(slot - 1, 5); lv >= 1; lv--)
      if ((used[lv - 1] ?? 0) > 0) {
        used[lv - 1] -= 1;
        addLog(room, `   🔮 Expert Divination: visszajön egy ${lv}. szintű varázshely.`, t.hidden);
        break;
      }
  }
  if (rule('bewitching-magic') && /^[EI]$/.test(spell.school) && spell.castingTime === 'action') t.bewitch = true;
  if (rule('tamed-surge')) t.tameOn = turnOf(room) || 'free';
  // the Wild Magic: a d20 once a turn; a used Tides of Chaos comes back with a sure surge
  const wild = rule('wild-magic-surge');
  const tides = t.featureUsed?.['tides-of-chaos'];
  if (tides) {
    delete t.featureUsed!['tides-of-chaos'];
    surge(room, t, hero, 'a Tides of Chaos visszajött');
  } else if (wild && !(t.surgedOn && t.surgedOn === turnOf(room))) {
    if (turnOf(room)) t.surgedOn = turnOf(room);
    const on = /\broll a 20\b/i.test(textOf(hero, 'wild magic surge')) ? 20 : 1;
    const [d20] = roll(1, 20);
    addLog(room, `   🎲 Wild Magic: d20 [${d20}] (${on} kell).`, t.hidden);
    if (d20 === on) surge(room, t, hero, `d20: ${on}`);
  }
}
const textOf = (hero: Hero, name: string): string => hero.d.features.find((f) => f.name.trim().toLowerCase() === name)?.text ?? '';

// ---------- the World Tree ----------
/** The rage starts: Vitality Surge, and the way of the tree is open. */
export function treeRage(room: Room, t: Token, hero: Hero): void {
  if (hero.rules.some((r) => r.key === 'vitality-of-the-tree')) {
    giveTemp(t, hero.ctx.level);
    addLog(room, `   🌳 Vitality Surge: ${publicName(t)} ${hero.ctx.level} ideiglenes HP-t kap.`, t.hidden);
  }
  if (hero.rules.some((r) => r.key === 'travel-along-the-tree')) t.travel = 'free';
}
/** The rage is over: what is left of the Life-Giving Force vanishes. */
export function treeWithers(room: Room, t: Token): void {
  delete t.travel;
  delete t.travelFar;
  delete t.lifeOn;
  for (const o of room.battle.tokens) {
    if (o.treeGift?.by !== t.id) continue;
    // a bigger gift of somebody else took its place meanwhile: that one stays
    if (o.tempHp && o.tempHp <= o.treeGift.hp) delete o.tempHp;
    delete o.treeGift;
  }
}
/** Branches of the Tree: an enemy starts its turn within 30 feet of a raging barbarian. */
export function branchesAtTurnStart(room: Room, o: Token): void {
  if (!room.battle.combat.active || o.dead || o.hp <= 0 || o.hidden) return;
  for (const t of room.battle.tokens) {
    if (!t.raging || t.kind === o.kind || !canReact(t) || distance(t, o) * feetPerHex(room) > 30) continue;
    const hero = heroOf(room, t);
    if (!hero?.rules.some((r) => r.key === 'branches-of-the-tree')) continue;
    ask(room, t, 'branches', `${publicName(o)} köre kezdődik`, (use) => {
      if (!use || !canReact(t) || !t.raging || o.dead) return;
      t.reactionUsed = true;
      burst(room, t, o, {
        name: 'Branches of the Tree',
        ability: 'str',
        dc: 8 + hero.d.proficiency + hero.d.mods.str,
        parts: [],
        failed: () => {
          const spot = distance(t, o) > 1 ? cellNextTo(room, t, o) : undefined;
          if (spot) jump(room, o, spot);
          o.halted = true;
          return `${spot ? `${publicName(t)} mellé kerül, és ` : ''}ebben a körben nem mozoghat`;
        },
      });
    });
  }
}
/** The free cell next to `t` that is the nearest to where `o` stands. */
function cellNextTo(room: Room, t: Token, o: Token): Hex | undefined {
  const around: Hex[] = [];
  for (let q = t.q - 1; q <= t.q + 1; q++) for (let r = t.r - 1; r <= t.r + 1; r++) if (distance(t, { q, r }) === 1) around.push({ q, r });
  return around.filter((h) => standable(room, o, h)).sort((a, b) => distance(o, a) - distance(o, b))[0];
}
