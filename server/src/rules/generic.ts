// The generic engine: runs a rule system described as data (`system` in the manifest of its rules module, see shared/src/system.ts).
// A token's numbers come from its sheet (ext.sheet), the main track is its hit points, the other tracks are in ext.tracks.
import {
  GENERIC_ENGINE,
  cleanSheet,
  damageDice,
  diceText,
  distance,
  evalFormula,
  getRuleset,
  heldItem,
  mainTrack,
  readDice,
  resolveAction,
  sanitizeBasicCharacter,
  sheetNumbers,
  tokenTracks,
  trackMax,
  type DiceSpec,
  type SystemDef,
  type SystemItem,
  type SystemTokenExt,
  type Token,
} from '@rpg/shared';
import { fxStrike } from '../fx';
import { UserError, addLog, clampInt, feetPerHex, findToken, publicName, type Actor, type Room } from '../room-core';
import { NO_RULES, registerEngine, type RulesEngine } from './engine';

/** Dice come from the roller's 3D dice; tests (and nothing else) swap the random source of the server's own. */
let rng: () => number = Math.random;
export const setGenericRng = (f: () => number): void => void (rng = f);

const defOf = (rulesetId: string): SystemDef => {
  const def = getRuleset(rulesetId).system;
  if (!def) throw new UserError('Ehhez a szabályrendszerhez nincs leírás.');
  return def;
};
const extOf = (t: Token): SystemTokenExt => (t.ext ?? {}) as SystemTokenExt;

/** The numbers of a token with an item in hand (by default the one it holds). */
function numbersOf(def: SystemDef, t: Token, item?: SystemItem): Record<string, number> {
  const ext = extOf(t);
  const sheet = cleanSheet(def, ext.sheet);
  return sheetNumbers(def, sheet, item ?? heldItem(def, sheet, ext.held));
}

/** The dice the roller threw, when they fit (right count, within the sides); otherwise the server rolls. */
function dice(spec: DiceSpec, thrown: unknown): { rolls: number[]; total: number } {
  const fits = Array.isArray(thrown) && thrown.length === spec.count && thrown.every((x) => Number.isInteger(x) && x >= 1 && x <= spec.sides);
  const rolls = fits ? (thrown as number[]) : Array.from({ length: spec.count }, () => 1 + Math.floor(rng() * spec.sides));
  return { rolls, total: rolls.reduce((a, b) => a + b, 0) + spec.plus };
}

/** Set a track; `say` tells the table what comes of it (death). */
function setTrack(def: SystemDef, t: Token, id: string, value: number, say: (text: string) => void): void {
  const state = tokenTracks(def, t).find((s) => s.track.id === id);
  if (!state) throw new UserError('Nincs ilyen sáv.');
  const v = Math.min(state.max, Math.max(0, Math.round(value)));
  if (state.track.main) t.hp = v;
  else t.ext = { ...t.ext, tracks: { ...extOf(t).tracks, [id]: v } };
  if (!state.track.deadly) return;
  if (v === 0 && !t.dead) {
    t.dead = true;
    say(`💀 ${publicName(t)} meghalt.`);
  } else if (v > 0 && t.dead) delete t.dead;
}

/** Lose `amount` of a track; what does not fit goes on to its overflow. Returns what was lost of which track. */
function lose(def: SystemDef, t: Token, id: string, amount: number, spill: boolean, lost: Record<string, number>, say: (text: string) => void): void {
  const state = tokenTracks(def, t).find((s) => s.track.id === id)!;
  const taken = Math.min(state.value, amount);
  if (taken > 0) {
    lost[id] = (lost[id] ?? 0) + taken;
    setTrack(def, t, id, state.value - taken, say);
    if (state.track.main && t.hp === 0 && !t.dead) say(`😵 ${publicName(t)} összeesik (${state.track.short} 0).`);
  }
  if (spill && state.track.overflow && amount > taken) lose(def, t, state.track.overflow, amount - taken, true, lost, say);
}

interface ActPayload {
  action?: string;
  attackerId?: string;
  targetId?: string;
  itemId?: string;
  /** What the situation adds to the roll. */
  mod?: number;
  dice?: { roll?: number[]; damage?: number[] };
}

function act(room: Room, actor: Actor, payload: unknown): void {
  const p = (payload ?? {}) as ActPayload;
  const def = defOf(room.rulesetId);
  const action = def.actions.find((a) => a.id === p.action);
  if (!action) throw new UserError('Nincs ilyen akció.');
  const att = findToken(room, p.attackerId);
  const dm = actor.role === 'dm';
  if (!dm && att.ownerId !== actor.playerId) throw new UserError('Ez nem a te karaktered.');
  const tgt = findToken(room, p.targetId);
  if (!dm && tgt.hidden) throw new UserError('Nincs ilyen token.');
  if (att.id === tgt.id) throw new UserError('Magadat nem támadhatod.');
  if (att.dead || att.hp <= 0) throw new UserError(`${att.name} most nem tud cselekedni.`);
  if (tgt.dead) throw new UserError(`${tgt.name} már halott.`);
  const combat = room.battle.combat;
  const ownTurn = combat.active && combat.turnTokenId === att.id;
  if (combat.active && !ownTurn && !dm) throw new UserError('Most nem te jössz.');

  let item: SystemItem | undefined;
  if (action.list) {
    const items = cleanSheet(def, extOf(att).sheet).items[action.list] ?? [];
    item = p.itemId ? items.find((i) => i.id === p.itemId) : (items.find((i) => i.id === extOf(att).held) ?? items[0]);
    if (!item) throw new UserError('Nincs mivel támadni: vegyél fel egy fegyvert a lapra.');
  }
  const mod = clampInt(p.mod, -200, 200, 0);
  const mine = { ...numbersOf(def, att, item), mod };
  const feet = distance(att, tgt) * feetPerHex(room);
  const range = evalFormula(action.range, mine);
  if (feet > range) throw new UserError(`${tgt.name} túl messze van (${feet} láb, legfeljebb ${range}).`);
  const used = extOf(att).used ?? {};
  if (ownTurn) {
    const limit = Math.max(1, Math.floor(evalFormula(action.perTurn, mine)));
    if ((used[action.id] ?? 0) >= limit) throw new UserError(`${att.name} ebben a körben már nem tehet többet: ${action.name}.`);
    att.ext = { ...att.ext, used: { ...used, [action.id]: (used[action.id] ?? 0) + 1 } };
  }
  // the weapon it fights with is the one it defends with, until it takes another
  if (item) att.ext = { ...att.ext, held: item.id };

  const theirs = numbersOf(def, tgt);
  const spec = readDice(action.dice)!;
  const roll = dice(spec, p.dice?.roll);
  let damageText = '';
  let damage: number | undefined;
  const harmDice = damageDice(action, item);
  if (harmDice) {
    const d = dice(harmDice, p.dice?.damage);
    damage = d.total;
    damageText = `${diceText(harmDice)} [${d.rolls.join(', ')}]`;
  }
  const { bonus, total, outcome, losses: amounts } = resolveAction(action, mine, theirs, { roll: roll.total, damage, mod });
  const hit = !!outcome?.hit;

  const A = publicName(att);
  const T = publicName(tgt);
  const secret = att.hidden || tgt.hidden;
  const line = `${action.label} ${bonus} + ${action.dice} [${roll.rolls.join(', ')}] = ${total}`;
  const result = outcome?.name ?? 'nincs hatása';
  const after: string[] = []; // the log tells the blow before what comes of it (falling, dying)
  const lost: Record<string, number> = {};
  for (const e of amounts) lose(def, tgt, e.track, e.amount, e.spill, lost, (s) => after.push(s));
  const losses = def.tracks.filter((t) => lost[t.id]).map((t) => `−${lost[t.id]} ${t.short}`);
  const harm = hit ? ` – ${damageText ? `sebzés ${damageText}, ` : ''}${losses.join(', ') || 'a páncél felfogja'}` : '';
  addLog(room, `⚔ ${A} → ${T}: ${action.name}${item ? ` (${item.name})` : ''}, ${line} – ${result}${harm}`, secret);
  for (const s of after) addLog(room, s, tgt.hidden);
  fxStrike(att, tgt, distance(att, tgt) <= 1 ? 'melee' : 'arrow', hit ? 'hit' : 'miss');
  room.rollSeq += 1;
  room.rolls.push({
    id: room.rollSeq,
    t: Date.now(),
    playerId: dm ? null : actor.playerId,
    who: dm ? 'DM' : (room.players[actor.playerId ?? '']?.name ?? 'Játékos'),
    purpose: `${action.name}: ${att.name} → ${tgt.name}`,
    text: `${total}: ${result}${losses.length ? `, ${losses.join(', ')}` : ''}`,
    total,
    secret,
  });
  if (room.rolls.length > 30) room.rolls.splice(0, room.rolls.length - 30);
}

/** The DM writes the sheet of a creature that has no character (an enemy): its main track is filled up to the new maximum. */
function setSheet(room: Room, actor: Actor, payload: unknown): void {
  if (actor.role !== 'dm') throw new UserError('Ezt csak a DM állíthatja.');
  const p = (payload ?? {}) as { id?: string; sheet?: unknown };
  const def = defOf(room.rulesetId);
  const t = findToken(room, p.id);
  if (t.characterId) throw new UserError('Ennek a tokennek karakterlapja van: azt szerkeszd.');
  const whole = t.hp >= t.maxHp;
  const sheet = cleanSheet(def, p.sheet);
  t.ext = { ...t.ext, sheet };
  const n = numbersOf(def, t);
  t.maxHp = Math.max(1, trackMax(mainTrack(def), n));
  t.hp = whole ? t.maxHp : Math.min(t.hp, t.maxHp);
  t.speed = clampInt(evalFormula(def.speed, n), 0, 300, 30);
}

/**
 * The description of the system was edited while creatures stood on the table: the enemies whose hit points and speed were still the ones
 * their sheet gave under the old rules (`before`) get the new ones; what the DM typed by hand stays.
 */
export function systemEdited(room: Room, before: SystemDef): void {
  const def = defOf(room.rulesetId);
  const counted = (d: SystemDef, t: Token) => {
    const n = numbersOf(d, t);
    return { maxHp: Math.max(1, trackMax(mainTrack(d), n)), speed: clampInt(evalFormula(d.speed, n), 0, 300, 30) };
  };
  for (const t of room.battle.tokens) {
    if (t.characterId || !extOf(t).sheet) continue;
    const old = counted(before, t);
    const now = counted(def, t);
    if (t.maxHp === old.maxHp) {
      const whole = t.hp >= t.maxHp;
      t.maxHp = now.maxHp;
      t.hp = whole ? t.maxHp : Math.min(t.hp, t.maxHp);
    }
    if (t.speed === old.speed) t.speed = now.speed;
  }
}

const engine: RulesEngine = {
  ...NO_RULES,
  id: GENERIC_ENGINE,
  actions: {
    act,
    setSheet,
    /** The DM sets a track by hand (healing, mana spent ...). */
    setTrack(room, actor, payload) {
      if (actor.role !== 'dm') throw new UserError('Ezt csak a DM állíthatja.');
      const p = (payload ?? {}) as { id?: string; track?: string; value?: unknown };
      const t = findToken(room, p.id);
      const def = defOf(room.rulesetId);
      const value = clampInt(p.value, 0, 9999, -1);
      if (value < 0) throw new UserError('Szám kell.');
      setTrack(def, t, String(p.track), value, (s) => addLog(room, s, t.hidden));
    },
  },
  moveBlock: (_room, t) => (t.dead ? `${t.name} halott.` : t.hp <= 0 ? `${t.name} eszméletlen.` : null),
  moveBudget: (room, t) => (room.battle.combat.active ? Math.floor(t.speed / feetPerHex(room)) - t.movementUsed : Infinity),
  combatStarted(room) {
    for (const t of room.battle.tokens) if (extOf(t).used) t.ext = { ...t.ext, used: {} };
  },
  turnStarted(_room, t) {
    if (extOf(t).used) t.ext = { ...t.ext, used: {} };
  },
  rollInitiative(room, t) {
    const def = defOf(room.rulesetId);
    const d = dice(readDice(def.initiative.dice)!, null);
    const bonus = evalFormula(def.initiative.bonus, numbersOf(def, t));
    return { value: Math.round(d.total + bonus), text: `${def.initiative.dice} [${d.rolls.join(', ')}] + ${bonus}` };
  },
  sanitizeCharacter(input, base) {
    const c = sanitizeBasicCharacter(input, base);
    return { ...c, ext: { ...cleanSheet(defOf(base.rulesetId), (input as { ext?: unknown } | null)?.ext) } };
  },
  characterStats(c) {
    const def = defOf(c.rulesetId);
    const n = sheetNumbers(def, cleanSheet(def, c.ext));
    return { maxHp: Math.max(1, trackMax(mainTrack(def), n)), ac: 0, speed: clampInt(evalFormula(def.speed, n), 0, 300, 30), initBonus: 0 };
  },
  tokenExt: (c) => ({ sheet: cleanSheet(defOf(c.rulesetId), c.ext) }),
};

registerEngine(engine);
