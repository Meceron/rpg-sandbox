// The Wild Magic Surge: the roll on the table, and what its rows do. The rows with nothing to count (a modron, blue skin, a feather beard)
// are told in the log; a table of somebody's own is only read out.
import {
  distance,
  parseDice,
  surgeRowAt,
  surgeTableOf,
  TAMED_ROWS,
  WILD,
  type DamageRoll,
  type SpellDef,
  type SurgeRow,
  type Token,
  type TokenRider,
} from '@rpg/shared';
import { addLog, catalogOf, feetPerHex, publicName, UserError, type Room } from '../room-core';
import { ask } from './decisions5e';
import { attackRng } from './dnd5e';
import { addCondition } from './dying5e';
import { heroOf, type Hero } from './features5e';
import { healToken } from './rest5e';
import { doCast, type OwnCast } from './spells5e';
import { deal, inState, roll, state, turnOf, veil } from './subclass5e';
import { dropRiders, immuneTo } from './zones5e';

const MINUTE = 10;
/** "Until the end of your next turn", counted at the ends of the creature's turns: this one counts too when it is on now. */
const nextTurnEnd = (room: Room, t: Token): number => (room.battle.combat.active && room.battle.combat.turnTokenId === t.id ? 2 : 1);

/** The row of a table of somebody's own in the feature's text ("01–50: ..."), for a d100. */
function ownRow(text: string, n: number): string {
  for (const m of text.matchAll(/(\d{2,3})(?:\s*[–-]\s*(\d{2,3}))?:\s*([\s\S]*?)(?=\s*[\n/|]\s*\d{2,3}(?:\s*[–-]\s*\d{2,3})?:|$)/g)) {
    const from = Number(m[1]) || 100;
    if (n >= from && n <= (m[2] === undefined ? from : Number(m[2]) || 100)) return m[3].trim();
  }
  return '';
}
const surgeText = (hero: Hero): string => hero.d.features.find((f) => f.name.trim().toLowerCase() === 'wild magic surge')?.text ?? '';

/** A surge: the d100 (two with Controlled Chaos, the player picks one) and what the row brings. */
export function surge(room: Room, t: Token, hero: Hero, why: string): void {
  const text = surgeText(hero);
  const table = surgeTableOf(text);
  const rolls = roll(hero.rules.some((r) => r.key === 'controlled-chaos') ? 2 : 1, 100);
  addLog(room, `🌈 ${publicName(t)}: Wild Magic Surge! (${why}) d100 [${rolls.join(', ')}]${rolls.length > 1 ? ' – az egyiket választja' : ''}`, t.hidden);
  if (!table) {
    for (const n of new Set(rolls)) addLog(room, `   ↳ ${n}: ${ownRow(text, n) || 'a táblázat sorát a DM olvassa fel'}`, t.hidden);
    return;
  }
  const rows = rolls.map((n) => surgeRowAt(table, n)!);
  if (rows.length < 2 || rows[0] === rows[1]) return happen(room, t, rows[0]);
  ask(room, t, 'chaos', `Controlled Chaos: első: ${rolls[0]} (${rows[0].text}); második: ${rolls[1]} (${rows[1].text})`, (first) =>
    happen(room, t, rows[first ? 0 : 1]),
  );
}
function happen(room: Room, t: Token, row: SurgeRow): void {
  addLog(room, `   🌈 ${row.text}.`, t.hidden);
  applySurge(room, t, row.key);
}
/** Tamed Surge: a row of the player's choice, right after a spell cast with a slot. */
export function tamedSurge(room: Room, t: Token, key: string, settle: () => void): void {
  if (t.tameOn !== (turnOf(room) || 'free')) throw new UserError('A Tamed Surge közvetlenül egy varázshellyel mondott varázslat után jár.');
  const row = TAMED_ROWS.find((r) => r.key === key);
  if (!row) throw new UserError('Válassz egy sort a táblázatból.');
  settle();
  delete t.tameOn;
  addLog(room, `🌈 ${publicName(t)}: Tamed Surge.`, t.hidden);
  happen(room, t, row);
}

const SPELL_ROWS: Record<string, [name: string, slot: number]> = {
  fireball: ['Fireball', 3],
  'magic-missile': ['Magic Missile', 5],
  confusion: ['Confusion', 4],
  grease: ['Grease', 1],
  levitate: ['Levitate', 2],
  'fog-cloud': ['Fog Cloud', 1],
  'mirror-image': ['Mirror Image', 2],
  fly: ['Fly', 3],
  polymorph: ['Polymorph', 4],
  'see-invisibility': ['See Invisibility', 2],
};
const RANDOM_SPELLS = ['confusion', 'fireball', 'fog-cloud', 'fly', 'grease', 'levitate', 'magic-missile', 'mirror-image', 'polymorph', 'see-invisibility'];

/** What a row of the table does (by its key); nothing for the rows that are only told. */
export function applySurge(room: Room, t: Token, key: string): void {
  const b = room.battle;
  const feet = (o: Token) => distance(t, o) * feetPerHex(room);
  const near = (ft: number) => b.tokens.filter((o) => o.id !== t.id && !o.dead && !inState(o, WILD.astral) && feet(o) <= ft).sort((x, y) => feet(x) - feet(y));
  const foes = (ft: number) => near(ft).filter((o) => o.kind !== t.kind && o.hp > 0 && !o.hidden);
  const say = (text: string) => addLog(room, `   ↳ ${text}`, t.hidden);
  const rider = (o: Token, r: Partial<TokenRider> & { spell: string }) => {
    dropRiders(o, (x) => x.spell === r.spell && x.by === t.id);
    (o.riders ??= []).push({ by: t.id, dice: '', type: '', rounds: MINUTE, ...r });
  };
  if (SPELL_ROWS[key]) return surgeSpell(room, t, key, near(60));
  switch (key) {
    case 'every-turn':
      if (inState(t, WILD.everyTurn)) return say('már tart, nem adódik össze.');
      return state(t, WILD.everyTurn, MINUTE, 'köre elején újra dob a vad mágia táblázatára');
    case 'see-invisible':
      return state(t, WILD.see, MINUTE, 'látja a láthatatlan lényeket');
    case 'regen':
      return state(t, WILD.regen, MINUTE, 'köre elején 5 HP-t kap vissza');
    case 'weak-saves':
      return state(t, WILD.weakSaves, MINUTE, 'a következő, mentőt kérő varázslata ellen hátránnyal mentenek');
    case 'max-damage':
      return state(t, WILD.max, MINUTE, 'a következő sebző varázslatának kockái a legnagyobbat érik');
    case 'swift':
      return state(t, WILD.swift, MINUTE, 'az 1 akciós varázslatai bónusz cselekvésként is mennek');
    case 'teleport':
      state(t, WILD.teleport, 1, 'legfeljebb 60 lábra teleportálhat');
      return say('a Varázslatok panelen, a 🎯 gombbal jelölheted ki a helyet (a köröd végéig).');
    case 'blink-step':
      return state(t, WILD.step, MINUTE, 'bónusz cselekvés: 20 láb teleport');
    case 'astral':
      return state(t, WILD.astral, nextTurnEnd(room, t), 'nincs itt: nem érhető el, és ő sem ér el senkit');
    case 'heal':
      return void heal(room, t);
    case 'potted-plant':
      rider(t, { spell: WILD.plant, note: 'Cselekvésképtelen, minden sebzésre sérülékeny', rounds: undefined, untilTurnStart: true });
      return addCondition(room, t, 'incapacitated');
    case 'shielded':
      return rider(t, { spell: WILD.shielded, acBonus: 2, note: 'nem fog rajta a Magic Missile' });
    case 'slot-back':
      return slotBack(room, t);
    case 'points-back':
      if (t.featureUsed) delete t.featureUsed.sorcery;
      return;
    case 'lightning':
      for (const o of foes(30).slice(0, 3)) deal(room, t, o, 'Vad mágia', [{ dice: '4d10', flat: 0, type: 'lightning' }]);
      return;
    case 'drain':
    case 'drain-all': {
      const who = key === 'drain' ? foes(30).slice(0, 3) : near(30).filter((o) => o.hp > 0);
      const before = who.map((o) => o.hp + (o.tempHp ?? 0));
      for (const o of who) deal(room, t, o, 'Vad mágia', [{ dice: '1d10', flat: 0, type: 'necrotic' }]);
      const taken = who.reduce((n, o, i) => n + Math.max(0, before[i] - o.hp - (o.tempHp ?? 0)), 0);
      if (taken) say(`${publicName(t)} +${healToken(room, t, taken)} HP`);
      return;
    }
    case 'frightened': {
      const o = near(Infinity)[0];
      if (!o || immuneTo(room, t, 'frightened')) return say('nem rémül meg.');
      addCondition(room, t, 'frightened');
      (t.conditionTurns ??= {}).frightened = nextTurnEnd(room, t);
      return say(`${publicName(t)} megrémül ${publicName(o)} elől.`);
    }
    case 'invisible':
      return veil(room, t, WILD.other, MINUTE);
    case 'invisible-all':
    case 'invisible-each':
      for (const o of [
        t,
        ...(key === 'invisible-each'
          ? near(30)
          : near(30)
              .filter((x) => x.kind === t.kind)
              .slice(0, 3)),
      ])
        veil(room, o, WILD.other, MINUTE);
      return;
    case 'resist-all':
      return state(t, WILD.resist, MINUTE, 'minden sebzésnek ellenáll');
    case 'pierced':
      for (const o of [t, ...near(30)]) rider(o, { spell: WILD.pierced, note: 'sérülékeny a szúró sebzésre' });
      return;
    case 'poison': {
      const all = near(60);
      const o = all[Math.floor(attackRng() * all.length)];
      if (!o) return say('nincs a közelben senki.');
      if (immuneTo(room, o, 'poisoned')) return say(`${publicName(o)}: immunis a méregre.`);
      const [hours] = roll(1, 4);
      addCondition(room, o, 'poisoned');
      (o.conditionTurns ??= {}).poisoned = hours * 600;
      return say(`${publicName(o)} ${hours} órára Mérgezett.`);
    }
    case 'glow':
      return state(t, WILD.glow, MINUTE, 'ragyog: aki 5 lábon belül fejezi be a körét, megvakul a következő köre végéig');
    case 'extra-action':
      delete t.actionUsed;
      delete t.attacksLeft;
      delete t.warMagicUsed;
      return;
    case 'mute':
    case 'third-eye':
    case 'reincarnate':
    case 'grow':
    case 'shouting':
    case 'flammable':
      return state(t, WILD.other, MINUTE, 'a naplóban álló hatás tart (a DM vezeti)');
    case 'odd':
      return say(`d8 [${roll(1, 8)[0]}] – a DM írja le.`);
    case 'friend':
      return say(`d4 [${roll(1, 4)[0]}] – a DM teszi le a lényt.`);
    case 'spell': {
      const [n] = roll(1, 10);
      say(`d10 [${n}]: ${SPELL_ROWS[RANDOM_SPELLS[n - 1]][0]}`);
      return applySurge(room, t, RANDOM_SPELLS[n - 1]);
    }
    case 'boon': {
      const [n] = roll(1, 6);
      say(`d6 [${n}]`);
      const mates = near(300).filter((o) => o.kind === t.kind);
      if (n === 1) heal(room, t);
      else if (n === 2) {
        const o = [...mates].sort((x, y) => x.hp - x.maxHp - (y.hp - y.maxHp))[0];
        if (o) heal(room, o);
        else say('nincs társ a közelben.');
      } else if (n === 3) slotBack(room, t);
      else if (n === 4) {
        const o = mates.find((x) => x.slotsUsed?.some((u) => u > 0));
        if (o) slotBack(room, o);
        else say('egyik társadnak sincs elhasznált varázshelye.');
      } else if (n === 5) applySurge(room, t, 'points-back');
      return;
    }
  }
}
function heal(room: Room, t: Token): void {
  const dice = roll(2, 10);
  addLog(room, `   💚 ${publicName(t)}: 2d10 [${dice.join(', ')}] → +${healToken(room, t, dice[0] + dice[1])} HP`, t.hidden);
}
function slotBack(room: Room, t: Token): void {
  const at = (t.slotsUsed ?? []).findIndex((n) => n > 0);
  if (at < 0) return addLog(room, `   ↳ ${publicName(t)}: nincs elhasznált varázshelye.`, t.hidden);
  t.slotsUsed![at] -= 1;
  addLog(room, `   ↳ ${publicName(t)}: visszajön egy ${at + 1}. szintű varázshelye.`, t.hidden);
}
/** A spell of the table: cast at once, for nothing, with no concentration. */
function surgeSpell(room: Room, t: Token, key: string, near: Token[]): void {
  const [name, slot] = SPELL_ROWS[key];
  const missing = (why: string) => addLog(room, `   ↳ ${name}: ${why}, a DM vezeti.`, t.hidden);
  const foe = room.battle.tokens
    .filter((o) => o.kind !== t.kind && !o.dead && o.hp > 0 && !o.hidden)
    .sort((x, y) => distance(t, x) - distance(t, y))
    .at(0);
  const target =
    key === 'magic-missile'
      ? foe
      : key === 'fly'
        ? (near[Math.floor(attackRng() * near.length)] ?? t)
        : key === 'levitate' || key === 'polymorph'
          ? t
          : undefined;
  if (key === 'magic-missile' && !foe) return missing('nincs ellenfél');
  const done = freeSpell(room, t, name, slot, { ...(target ? { targetIds: [target.id] } : {}), aim: { q: t.q, r: t.r } }, { sureFail: key === 'levitate' });
  if (!done) missing('nincs a katalógusban');
}
/** A spell cast by a feature: no slot, nothing of the turn, no concentration (unless said); false when the catalog has none by the name. */
export function freeSpell(
  room: Room,
  t: Token,
  name: string,
  slot: number,
  msg: { targetIds?: string[]; aim?: { q: number; r: number } },
  how: OwnCast = {},
): boolean {
  const own = heroOf(room, t)?.d.cls?.source;
  const all = catalogOf(room.rulesetId, room.worldId).spells.filter((s: SpellDef) => s.name.toLowerCase() === name.toLowerCase());
  const spell = all.find((s) => s.source === own) ?? all[0];
  if (!spell) return false;
  try {
    doCast(room, { role: 'dm', playerId: null }, { type: 'cast', casterId: t.id, spellId: spell.id, slot, free: true, ...msg }, how);
    return true;
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    addLog(room, `   ↳ ${name}: ${e.message} A DM vezeti.`, t.hidden);
    return true;
  }
}

// ---------- what lasts ----------
/** The start of a turn, before the effects that last until it end: the potted plant is a person again. */
export function plantAtTurnStart(room: Room, t: Token): void {
  if (!inState(t, WILD.plant)) return;
  t.conditions = t.conditions.filter((c) => c !== 'incapacitated');
  addLog(room, `🪴 ${publicName(t)} újra önmaga.`, t.hidden);
}
export function surgeAtTurnStart(room: Room, t: Token): void {
  if (t.dead || t.hp <= 0) return;
  if (inState(t, WILD.regen)) addLog(room, `💚 ${publicName(t)}: ${WILD.regen}, +${healToken(room, t, 5)} HP.`, t.hidden);
  if (!inState(t, WILD.everyTurn)) return;
  const hero = heroOf(room, t);
  if (hero) surge(room, t, hero, 'minden körben, 1 percig');
}
/** The end of a turn (after the conditions counted down): next to a shining sorcerer the creature is blinded until the end of its next turn. */
export function glowAtTurnEnd(room: Room, o: Token): void {
  if (o.dead || immuneTo(room, o, 'blinded')) return;
  const by = room.battle.tokens.find((t) => t.id !== o.id && inState(t, WILD.glow) && distance(t, o) <= 1);
  if (!by) return;
  addCondition(room, o, 'blinded');
  (o.conditionTurns ??= {}).blinded = Math.max(1, o.conditionTurns?.blinded ?? 0);
  addLog(room, `☀️ ${publicName(o)} megvakul ${publicName(by)} ragyogásától a következő köre végéig.`, o.hidden || by.hidden);
}
/** On the Astral Plane: nothing here reaches it. */
export const isAway = (t: Token): boolean => inState(t, WILD.astral);

// ---------- the damage of the sorcerer's spells ----------
/** The dice of a spell at their highest (the surge's), or one highest die rolled again on top (Spell Bombardment, once a turn). */
export function wildDamage<T extends { damage: DamageRoll[]; total: number }>(room: Room, by: Token, hero: Hero | null, max: boolean, rolled: T): T {
  const sides = rolled.damage.map((d) => parseDice(d.part.dice)?.sides ?? 0);
  const again = (damage: DamageRoll[]): T => ({ ...rolled, damage, total: rolled.total + damage.reduce((n, d, i) => n + d.total - rolled.damage[i].total, 0) });
  const total = (d: DamageRoll, values: number[], extra: number[]) => ({
    ...d,
    values,
    extra,
    total: Math.max(0, [...values, ...extra].reduce((a, n) => a + n, 0) + d.part.flat),
  });
  if (max)
    return again(
      rolled.damage.map((d, i) =>
        total(
          d,
          d.values.map(() => sides[i]),
          d.extra.map(() => sides[i]),
        ),
      ),
    );
  if (!hero?.rules.some((r) => r.key === 'spell-bombardment') || (by.bombOn && by.bombOn === turnOf(room))) return rolled;
  const best = rolled.damage
    .map((d, i) => ({ i, s: d.values.concat(d.extra).includes(sides[i]) ? sides[i] : 0 }))
    .reduce((a, x) => (x.s > a.s ? x : a), { i: -1, s: 0 });
  if (best.i < 0) return rolled;
  if (turnOf(room)) by.bombOn = turnOf(room);
  const [more] = roll(1, best.s);
  addLog(room, `   💥 Spell Bombardment: a legnagyobbat dobott d${best.s} újra: +${more} sebzés.`, by.hidden);
  return again(rolled.damage.map((d, i) => (i === best.i ? total(d, d.values, [...d.extra, more]) : d)));
}
