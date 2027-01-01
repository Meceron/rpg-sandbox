import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getRuleset, modules, offsetToAxial, tokenTracks, type SystemTokenExt, type Token } from '@rpg/shared';
import { AtlasStore } from '../src/atlas';
import { closeDb } from '../src/db';
import '../src/modules';
import { addPlayer, createRoom, engineFor, getCharacterBook, handleMessage, setAtlas, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';
import { setGenericRng } from '../src/rules/generic';
import { Workshops } from '../src/workshop';

const dm: Actor = { role: 'dm', playerId: null };
const def = () => getRuleset('magus').system!;
const left = (t: Token) => Object.fromEntries(tokenTracks(def(), t).map((s) => [s.track.id, s.value]));
let n = 0;

/** Two heroes with sheets (TÉ 30 and VÉ 90 with the sword in hand, 20 Fp, 7 Ép) next to each other. */
function table() {
  n += 1;
  const room: Room = createRoom(`MAG${100 + n}`, 'Teszt', 'magus', 'u-dm');
  const hero = (name: string, col: number, values: Record<string, unknown> = {}) => {
    const p = addPlayer(room, name, `u-${name}`);
    const id = `c-${name}-${n}`;
    getCharacterBook().put(engineFor(room).sanitizeCharacter({ name, ext: { values } }, { id, ownerId: p.id, rulesetId: 'magus' }));
    room.attached[p.id] = [id];
    room.battle.tokens = room.battle.tokens.filter((t) => t.ownerId !== p.id);
    handleMessage(room, dm, { type: 'spawnCharacter', id });
    const t = room.battle.tokens.find((x) => x.characterId === id)!;
    Object.assign(t, offsetToAxial(col, 3));
    return { t, player: { role: 'player', playerId: p.id } as Actor, id };
  };
  return { room, a: hero('Ravel', 2), b: hero('Tharr', 3, { sfe: 2 }) };
}
const hit = (room: Room, who: Actor, from: Token, to: Token, roll: number, damage: number, more = {}) =>
  handleMessage(room, who, {
    type: 'rule',
    action: 'act',
    payload: { action: 'tamadas', attackerId: from.id, targetId: to.id, dice: { roll: [roll], damage: [damage] }, ...more },
  });
const log = (room: Room) => room.log.map((l) => l.text).join('\n');

test('the shipped module: a rules module that is only data, on the generic engine', () => {
  assert.equal(getRuleset('magus').engine, 'generic');
  assert.deepEqual(modules.problems(), []);
  const { a } = table();
  assert.deepEqual(left(a.t), { fp: 20, ep: 7, mana: 0, pszi: 0 });
  assert.equal(a.t.maxHp, 20);
});

test('TÉ + d100 against VÉ: at most the VÉ is a miss, over it Fp is lost, armor takes its part', () => {
  const { room, a, b } = table();
  hit(room, a.player, a.t, b.t, 60, 9); // 30 + 60 = 90 = VÉ
  assert.deepEqual(left(b.t), { fp: 20, ep: 7, mana: 0, pszi: 0 });
  assert.match(log(room), /TÉ 30 \+ 1d100 \[60\] = 90 – hárítva/);
  hit(room, a.player, a.t, b.t, 61, 9); // 1 over: 9 - SFÉ 2
  assert.equal(left(b.t).fp, 13);
  assert.equal(left(b.t).ep, 7);
  assert.match(log(room), /91 – találat – sebzés 1d10 \[9\], −7 Fp/);
  hit(room, a.player, a.t, b.t, 61, 1);
  assert.match(log(room), /a páncél felfogja/);
});

test('túlütés: 50 over the VÉ wounds the Ép, and twice as much Fp', () => {
  const { room, a, b } = table();
  hit(room, a.player, a.t, b.t, 99, 5, { mod: 10 }); // 30 + 10 + 99 = 139: 49 over
  assert.deepEqual([left(b.t).fp, left(b.t).ep], [17, 7]);
  hit(room, a.player, a.t, b.t, 100, 5, { mod: 10 }); // 50 over: 3 Ép, 6 Fp
  assert.deepEqual([left(b.t).fp, left(b.t).ep], [11, 4]);
  assert.match(log(room), /túlütés – sebzés 1d10 \[5\], −6 Fp, −3 Ép/);
});

test('no Fp left: unconscious, the rest goes to the Ép; no Ép left: dead', () => {
  const { room, a, b } = table();
  b.t.hp = 3;
  hit(room, a.player, a.t, b.t, 80, 7); // 5: 3 Fp and 2 Ép
  assert.deepEqual([left(b.t).fp, left(b.t).ep], [0, 5]);
  assert.match(log(room), /Tharr összeesik/);
  assert.throws(() => hit(room, b.player, b.t, a.t, 80, 5), /nem tud cselekedni/);
  assert.match(engineFor(room).moveBlock(room, b.t)!, /eszméletlen/);
  hit(room, a.player, a.t, b.t, 80, 10);
  assert.equal(b.t.dead, true);
  const texts = room.log.map((l) => l.text);
  assert.ok(texts.findIndex((x) => /meghalt/.test(x)) > texts.map((x) => x.startsWith('⚔')).lastIndexOf(true), 'the blow is told first');
  assert.throws(() => hit(room, a.player, a.t, b.t, 80, 5), /már halott/);
  handleMessage(room, dm, { type: 'rule', action: 'setTrack', payload: { id: b.t.id, track: 'ep', value: 2 } });
  assert.ok(!b.t.dead, 'the DM may bring them back');
});

test('who may strike: own hero, own turn, in reach, as many times as the weapon can', () => {
  const { room, a, b } = table();
  assert.throws(() => hit(room, b.player, a.t, b.t, 80, 5), /Ez nem a te karaktered/);
  assert.throws(() => hit(room, a.player, a.t, b.t, 80, 5, { itemId: 'nincs' }), /Nincs mivel/);
  const spot = { q: b.t.q, r: b.t.r };
  Object.assign(b.t, offsetToAxial(6, 3));
  assert.throws(() => hit(room, a.player, a.t, b.t, 80, 5), /túl messze/);
  Object.assign(b.t, spot);
  a.t.initiative = 30;
  b.t.initiative = 5;
  handleMessage(room, dm, { type: 'startCombat' });
  assert.equal(room.battle.combat.turnTokenId, a.t.id);
  assert.throws(() => hit(room, b.player, b.t, a.t, 80, 5), /Most nem te jössz/);
  hit(room, a.player, a.t, b.t, 10, 5);
  assert.throws(() => hit(room, a.player, a.t, b.t, 10, 5), /ebben a körben már nem/);
  handleMessage(room, dm, { type: 'nextTurn' });
  hit(room, b.player, b.t, a.t, 10, 5);
  handleMessage(room, dm, { type: 'nextTurn' });
  hit(room, a.player, a.t, b.t, 10, 5);
});

test('dice that do not fit are thrown by the server; the initiative is KÉ + d10', () => {
  const { room, a, b } = table();
  setGenericRng(() => 0.7);
  try {
    hit(room, a.player, a.t, b.t, 101, 5); // d100 = 71 -> hit, the damage thrown fits
    assert.equal(left(b.t).fp, 17);
    handleMessage(room, a.player, { type: 'rollInitiative', ids: [a.t.id] });
    assert.equal(a.t.initiative, 8 + 15);
  } finally {
    setGenericRng(Math.random);
  }
});

test('a changed sheet reaches the token and keeps its wounds', () => {
  const { room, a, b } = table();
  hit(room, a.player, a.t, b.t, 100, 7, { mod: 20 }); // 5 Ép, 10 Fp
  const c = getCharacterBook().get(b.id)!;
  const ext = c.ext as unknown as NonNullable<SystemTokenExt['sheet']>;
  handleMessage(room, b.player, { type: 'saveCharacter', character: { ...c, ext: { ...ext, values: { ...ext.values, egeszseg: 14, ugyesseg: 12 } } } });
  assert.deepEqual([left(b.t).fp, left(b.t).ep], [10, 2]);
  assert.equal(tokenTracks(def(), b.t).find((s) => s.track.id === 'ep')!.max, 11);
});

test('an enemy: the DM writes its numbers, the players do not get them', () => {
  const { room, a } = table();
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Ork', kind: 'npc', hp: 10, maxHp: 10, ...offsetToAxial(2, 4) } });
  const orc = room.battle.tokens.find((t) => t.name === 'Ork')!;
  const sheet = { values: { fp_alap: 30, sfe: 4 } };
  assert.throws(() => handleMessage(room, a.player, { type: 'rule', action: 'setSheet', payload: { id: orc.id, sheet } }), /csak a DM/);
  assert.throws(() => handleMessage(room, a.player, { type: 'rule', action: 'setTrack', payload: { id: orc.id, track: 'ep', value: 0 } }), /csak a DM/);
  handleMessage(room, dm, { type: 'rule', action: 'setSheet', payload: { id: orc.id, sheet } });
  assert.deepEqual([orc.hp, orc.maxHp], [30, 30]);
  const seen = (who: Actor) => buildView(room, who, new Set()).battle.tokens.find((t) => t.id === orc.id)!;
  assert.ok((seen(dm).ext as SystemTokenExt).sheet);
  assert.equal((seen(a.player).ext as SystemTokenExt).sheet, undefined);
  assert.equal(seen(a.player).hp, undefined);
  orc.hidden = true;
  assert.throws(() => hit(room, a.player, a.t, orc, 80, 5), /Nincs ilyen token/);
});

test('the world editor: an enemy prepared on an atlas map keeps its sheet, a trial fight does not wear it, and the party meets it so', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'rpg-magus-'));
  try {
    const atlas = new AtlasStore(dir);
    setAtlas(() => atlas.maps);
    // the empty world fits every system: the one its adventures are played with is on the table
    const shops = new Workshops(
      () => atlas,
      () => true,
      undefined,
      () => ['magus'],
    );
    const map = atlas.create({ name: 'Rom', kind: 'battle' });
    atlas.setImage(map.id, 'aaaaaaaaaaaaaaaa.png');
    const desk = shops.open('sandbox', map.id, 'ed');
    assert.equal(desk.rulesetId, 'magus');
    shops.handle(desk, dm, { type: 'addToken', token: { name: 'Ork', hp: 20, maxHp: 20, ...offsetToAxial(5, 5) } } as never);
    shops.handle(desk, dm, { type: 'addToken', token: { name: 'Goblin', hp: 20, maxHp: 20, ...offsetToAxial(6, 5) } } as never);
    const orc = () => desk.battle.tokens.find((t) => t.name === 'Ork')!;
    const goblin = desk.battle.tokens.find((t) => t.name === 'Goblin')!;
    const weapons = { fegyverek: [{ id: 'b1', name: 'Bárd', ke: 0, te: 5, ve: 5, sebzes: '1d10+2' }] };
    shops.handle(desk, dm, { type: 'rule', action: 'setSheet', payload: { id: orc().id, sheet: { values: { sfe: 3, te: 41 }, items: weapons } } });
    const sheet = (orc().ext as SystemTokenExt).sheet!;
    assert.equal(sheet.values.sfe, 3);
    const saved = () => atlas.get(map.id)!.battle!.tokens!.find((t) => t.name === 'Ork')!;
    assert.deepEqual(saved().sheet, sheet);

    // a trial fight: the wound and the lost Ép are gone after it
    shops.handle(desk, dm, { type: 'rollInitiative', ids: [orc().id, goblin.id] });
    shops.handle(desk, dm, { type: 'startCombat' });
    shops.handle(desk, dm, {
      type: 'rule',
      action: 'act',
      payload: { action: 'tamadas', attackerId: goblin.id, targetId: orc().id, mod: 60, dice: { roll: [100], damage: [9] } },
    });
    assert.ok(left(orc()).ep < 7);
    shops.handle(desk, dm, { type: 'endCombat' });
    assert.deepEqual([left(orc()).fp, left(orc()).ep], [20, 7]);

    // the party arrives
    const { room } = table();
    room.worldId = 'sandbox';
    handleMessage(room, dm, { type: 'travel', mapId: map.id });
    const met = room.battle.tokens.find((t) => t.name === 'Ork')!;
    assert.deepEqual((met.ext as SystemTokenExt).sheet, sheet);
    // a table of another system takes the enemy without it
    const other = createRoom('MAGDND', 'Más', 'dnd5e-wow', 'u-dm');
    other.worldId = 'sandbox';
    handleMessage(other, dm, { type: 'travel', mapId: map.id });
    assert.equal(other.battle.tokens.find((t) => t.name === 'Ork')!.ext, undefined);
  } finally {
    setAtlas(() => []);
    closeDb(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});
