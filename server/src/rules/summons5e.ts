import {
  type Token,
  hexKey,
  distance,
  inBounds,
  groundCost,
  sightBlocked,
  heroFeats,
  pactFamiliarForms,
  pactFixesFamiliar,
  type MonsterDef,
  type SpellDef,
  type SummonInfo,
  summonChoices,
  spiritVariants,
  scaleSpirit,
  isSpirit,
  summonMaxCount,
} from '@rpg/shared';
import { randomBytes } from 'crypto';
import { type Room, addLog, publicName, getCharacterBook, catalogOf, clampInt, UserError, cleanStr } from '../room-core';

// ---------- summons: Mage Hand, Find Steed, Summon Beast, Spiritual Weapon ... ----------
/** Take a caster's summons off the map (the ones `which` picks). */

export function dismissSummons(room: Room, casterId: string, which: (s: NonNullable<Token['summon']>) => boolean): void {
  const b = room.battle;
  const gone = b.tokens.filter((t) => t.summon?.by === casterId && which(t.summon));
  if (!gone.length) return;
  b.tokens = b.tokens.filter((t) => !gone.includes(t));
  for (const t of gone) addLog(room, `✨ ${publicName(t)} eltűnt.`, t.hidden);
}
/** The free cell nearest to a token (walls, blocking furniture and other tokens excluded), within 6 cells. */
function freeNear(room: Room, at: { q: number; r: number }): { q: number; r: number } | null {
  const b = room.battle;
  const ground = groundCost(b);
  const taken = new Set(b.tokens.map((t) => hexKey(t.q, t.r)));
  for (let d = 1; d <= 6; d++)
    for (let q = at.q - d; q <= at.q + d; q++)
      for (let r = at.r - d; r <= at.r + d; r++) {
        if (distance(at, { q, r }) !== d || !inBounds(b.cols, b.rows, q, r) || taken.has(hexKey(q, r))) continue;
        if (ground(q, r) === null || sightBlocked(b.walls, at, { q, r })) continue;
        return { q, r };
      }
  return null;
}
/**
 * The familiar forms a hero's pact adds to Find Familiar (Pact of the Chain's special forms, the Legion's Fel Imp). `only`: the pact's form is
 * the only one (the Legion), unless the hero picked Find Familiar some other way too (Magic Initiate): then the normal forms stay beside it.
 */

export function familiarFormsOf(room: Room, caster: Token): { forms: string[]; only: boolean } {
  const c = caster.characterId ? getCharacterBook().get(caster.characterId) : undefined;
  if (!c) return { forms: [], only: false };
  const cat = catalogOf(c.rulesetId, c.worldId);
  const feats = heroFeats(c, cat);
  const forms = pactFamiliarForms(feats);
  if (!forms.length || !pactFixesFamiliar(feats)) return { forms, only: false };
  const familiar = cat.spells.filter((s) => /^find familiar\b/i.test(s.name));
  const picked = Object.values(c.spellPicks ?? {}).flat();
  return { forms, only: !familiar.some((s) => picked.includes(s.id)) };
}
/** Put one summoned creature on the free cell nearest to its caster; null when there is none. Without a stat block: a plain placeholder. */
export function placeSummon(
  room: Room,
  caster: Token,
  m: MonsterDef | undefined,
  name: string,
  summon: NonNullable<Token['summon']>,
  hp = m?.hp ?? 1,
): Token | null {
  const spot = freeNear(room, caster);
  if (!spot) return null;
  const t: Token = {
    id: randomBytes(4).toString('hex'),
    name: cleanStr(`${name} (${caster.name})`, 40, name),
    kind: caster.kind,
    ownerId: caster.ownerId,
    characterId: null,
    monsterId: m?.id ?? null,
    summon,
    q: spot.q,
    r: spot.r,
    color: caster.color,
    hp,
    maxHp: hp,
    ac: m ? m.ac : 10,
    speed: m ? m.speed : 30,
    initBonus: m ? m.initBonus : 0,
    initiative: null,
    conditions: [],
    hidden: caster.hidden,
    movementUsed: 0,
  };
  room.battle.tokens.push(t);
  return t;
}
/** A summoning spell was cast: its token (a pack spell: its tokens) appears next to the caster (a new cast of the same spell replaces the old ones). */

export function summon(
  room: Room,
  caster: Token,
  spell: SpellDef,
  info: SummonInfo,
  summonId: string | undefined,
  count: number | undefined,
  summonVariant: string | undefined,
  slot: number,
  attackBonus: number,
): void {
  dismissSummons(room, caster.id, (s) => s.spell === spell.name);
  // a stat block from the bestiary when the caster picked one the spell allows (the spell's own choices only); otherwise the plain placeholder
  const monsters = catalogOf(room.rulesetId, room.worldId).monsters;
  const familiar = familiarFormsOf(room, caster);
  const picked = summonId ? summonChoices(spell, monsters, familiar.forms, familiar.only).find((x) => x.id === summonId) : undefined;
  // a Summon spirit grows with the slot and the caster's spell attack bonus
  const variant = picked && summonVariant && spiritVariants(picked).includes(summonVariant) ? summonVariant : undefined;
  const m = picked ? (scaleSpirit(picked, slot, attackBonus, variant) ?? picked) : undefined;
  const scaled = !!picked && isSpirit(picked);
  if (summonId && !m) addLog(room, `✨ ${spell.name}: ez a szörny nem idézhető vele, helyőrző token jelent meg.`, caster.hidden);
  const n = picked ? clampInt(count, 1, summonMaxCount(spell, picked), 1) : 1;
  if (room.battle.tokens.length + n > 200) throw new UserError('Túl sok token.');
  const hp = m ? m.hp : info.creature ? 10 : 1;
  const name = m ? m.name : info.name;
  let placed = 0;
  for (let i = 1; i <= n; i++) {
    const made = placeSummon(
      room,
      caster,
      m,
      `${name}${n > 1 ? ` ${i}` : ''}`,
      {
        by: caster.id,
        spell: spell.name,
        ...(spell.concentration ? { concentration: true } : {}),
        ...(scaled ? { level: slot, attackBonus, ...(variant ? { variant } : {}) } : {}),
      },
      hp,
    );
    if (!made) break;
    placed += 1;
  }
  if (!placed) {
    addLog(room, `✨ ${spell.name}: nincs szabad hely ${publicName(caster)} mellett, a DM teheti le.`, caster.hidden);
    return;
  }
  addLog(
    room,
    m
      ? `✨ ${publicName(caster)} megidézte: ${placed > 1 ? `${placed}× ` : ''}${m.name} (${m.hp} HP, VÉ ${m.ac}${placed > 1 ? ' egyenként' : ''}). A gazdája a saját körében mozgatja és támad vele.${placed < n ? ` Csak ${placed} fért el mellette.` : ''}`
      : `✨ ${publicName(caster)} megidézte: ${info.name}. (Helyőrző token: az értékeit a DM állítja be; a gazdája a saját körében mozgatja.)`,
    caster.hidden,
  );
}
