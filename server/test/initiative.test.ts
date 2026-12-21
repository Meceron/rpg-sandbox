// Who gets into the turn order: the heroes, the enemies the party has found, and whoever the DM adds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexKey, initiativeOrder, offsetToAxial, type Token } from '@rpg/shared';
import { addPlayer, createRoom, handleMessage, type Actor, type Room } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };
const at = (col: number, row = 5) => offsetToAxial(col, row);

/** A foggy 30 x 20 map: the hero sees 30 feet (6 hexes) and stands at column 8 of row 5. */
function setup(code: string) {
  const room: Room = createRoom(code, 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', `u-${code}`);
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  handleMessage(room, dm, { type: 'setFog', enabled: true, visionFt: 30 });
  const add = (name: string, kind: 'pc' | 'npc', col: number, row = 5, extra: { hidden?: boolean } = {}) => {
    handleMessage(room, dm, { type: 'addToken', token: { name, kind, hp: 20, maxHp: 20, ac: 10, speed: 30, ...at(col, row), ...extra } });
    const t = room.battle.tokens.find((x) => x.name === name)!;
    if (kind === 'pc') t.ownerId = p.id;
    return t;
  };
  const terrain = (col: number, row: number, what: 'wall' | 'door') => (room.battle.terrain[hexKey(at(col, row).q, at(col, row).r)] = what);
  /** A wall down column 10 with one opening in row 5. */
  const wallWithGap = () => {
    for (let row = 0; row < 20; row++) if (row !== 5) terrain(10, row, 'wall');
  };
  const view = () => buildView(room, player, new Set());
  const seen = (t: Token) => view().battle.tokens.some((x) => x.id === t.id);
  const publicLog = () => view().log.map((l) => l.text);
  const hero = add('Hős', 'pc', 8);
  const startWith = (first: Token) => {
    first.initiative = 30;
    handleMessage(room, dm, { type: 'startCombat' });
  };
  return { room, player, add, terrain, wallWithGap, seen, view, publicLog, hero, startWith };
}

test('the roll for everybody reaches the heroes and only the enemies the party has found', () => {
  const { room, add, seen, publicLog, hero } = setup('INI001');
  const near = add('Közeli', 'npc', 11);
  const far = add('Távoli', 'npc', 25);
  const lurker = add('Lappangó', 'npc', 9, 5, { hidden: true });
  handleMessage(room, dm, { type: 'rollInitiative' });
  assert.notEqual(hero.initiative, null);
  assert.notEqual(near.initiative, null);
  assert.equal(far.initiative, null, 'out of sight');
  assert.equal(lurker.initiative, null, 'hidden');
  assert.ok(seen(near) && !seen(far) && !seen(lurker));
  assert.ok(!publicLog().some((l) => /Távoli|Lappangó/.test(l)));
});

test('with the fog off every enemy that is not hidden is found', () => {
  const { room, add } = setup('INI002');
  const far = add('Távoli', 'npc', 25);
  const lurker = add('Lappangó', 'npc', 9, 5, { hidden: true });
  handleMessage(room, dm, { type: 'setFog', enabled: false });
  handleMessage(room, dm, { type: 'rollInitiative' });
  assert.notEqual(far.initiative, null);
  assert.equal(lurker.initiative, null);
});

test('the DM adds any token by hand; the players learn nothing about the ones they have not seen', () => {
  const { room, add, view, publicLog, hero, startWith } = setup('INI003');
  const far = add('Távoli', 'npc', 25);
  const lurker = add('Lappangó', 'npc', 9, 5, { hidden: true });
  handleMessage(room, dm, { type: 'rollInitiative', ids: [far.id, lurker.id] });
  assert.notEqual(far.initiative, null);
  assert.notEqual(lurker.initiative, null);
  startWith(hero);
  far.initiative = 29; // right after the hero
  handleMessage(room, dm, { type: 'nextTurn' });
  assert.equal(room.battle.combat.turnTokenId, far.id);
  assert.equal(view().battle.combat.turnTokenId, null);
  assert.deepEqual(
    view().battle.tokens.map((t) => t.id),
    [hero.id],
  );
  assert.ok(!publicLog().some((l) => /Távoli|Lappangó/.test(l)));
  assert.ok(publicLog().some((l) => l.includes('Valaki jön')));
});

test('an enemy the party finds in a fight rolls and joins without disturbing the turn, and stays when lost from sight', () => {
  const { room, player, add, publicLog, hero, startWith } = setup('INI004');
  const goblin = add('Goblin', 'npc', 17); // 9 hexes away
  startWith(hero);
  assert.equal(goblin.initiative, null);
  handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(11) });
  assert.notEqual(goblin.initiative, null);
  assert.deepEqual(room.battle.combat, { active: true, round: 1, turnTokenId: hero.id });
  assert.ok(publicLog().some((l) => l.includes('Kezdeményezés – Goblin')));
  const rolled = goblin.initiative;
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(2) });
  assert.equal(goblin.initiative, rolled);
  assert.equal(initiativeOrder(room.battle.tokens).length, 2);
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(11) });
  assert.equal(goblin.initiative, rolled, 'found again: no new roll');
});

test('an enemy seen only on the way of a walk joins too', () => {
  const { room, player, add, wallWithGap, seen, hero, startWith } = setup('INI005');
  wallWithGap();
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(8, 2) });
  const goblin = add('Goblin', 'npc', 12);
  startWith(hero);
  assert.ok(!seen(goblin) && goblin.initiative === null);
  handleMessage(room, player, { type: 'moveToken', id: hero.id, ...at(8, 8) });
  assert.ok(!seen(goblin), 'not in sight at the end of the walk');
  assert.notEqual(goblin.initiative, null);
});

test('opening a door, revealing a hidden token and spawning in sight bring enemies into the fight', () => {
  const { room, add, wallWithGap, terrain, hero, startWith } = setup('INI006');
  wallWithGap();
  terrain(10, 5, 'door');
  const behind = add('Ajtó mögötti', 'npc', 12);
  const lurker = add('Lappangó', 'npc', 8, 7, { hidden: true });
  startWith(hero);
  handleMessage(room, dm, { type: 'toggleDoor', ...at(10) });
  assert.notEqual(behind.initiative, null);
  assert.equal(lurker.initiative, null);
  handleMessage(room, dm, { type: 'updateToken', id: lurker.id, patch: { hidden: false } });
  assert.notEqual(lurker.initiative, null);
  assert.notEqual(add('Erősítés', 'npc', 6).initiative, null);
  assert.equal(add('Messzi erősítés', 'npc', 25).initiative, null);
  assert.equal(room.battle.combat.turnTokenId, hero.id);
});

test('an enemy the DM took out of the order stays out; a dead one does not join', () => {
  const { room, add, hero, startWith } = setup('INI007');
  const shopkeeper = add('Boltos', 'npc', 10);
  const corpse = add('Hulla', 'npc', 25);
  corpse.dead = true;
  startWith(hero);
  assert.notEqual(shopkeeper.initiative, null);
  handleMessage(room, dm, { type: 'updateToken', id: shopkeeper.id, patch: { initiative: null } });
  handleMessage(room, dm, { type: 'moveToken', id: hero.id, ...at(9) });
  assert.equal(shopkeeper.initiative, null);
  handleMessage(room, dm, { type: 'setFog', enabled: false });
  assert.equal(corpse.initiative, null);
});

test('starting the combat rolls for the found enemies left without initiative, not for the others and not for the heroes', () => {
  const { room, add, hero } = setup('INI008');
  const second = add('Társ', 'pc', 7);
  const near = add('Közeli', 'npc', 11);
  const far = add('Távoli', 'npc', 25);
  assert.throws(() => handleMessage(room, dm, { type: 'startCombat' }), /kezdeményezést/);
  hero.initiative = 12;
  handleMessage(room, dm, { type: 'startCombat' });
  assert.notEqual(near.initiative, null);
  assert.equal(far.initiative, null);
  assert.equal(second.initiative, null);
});

test('a player rolls once: the value stays until the combat ends, and only the DM changes it', () => {
  const { room, player, hero } = setup('INI010');
  const roll = () => handleMessage(room, player, { type: 'rollInitiative' });
  const set = (actor: Actor, initiative: number | null) => handleMessage(room, actor, { type: 'updateToken', id: hero.id, patch: { initiative } });

  set(player, 25);
  assert.equal(hero.initiative, null, 'a player cannot type a value');
  roll();
  const rolled = hero.initiative;
  assert.notEqual(rolled, null);
  assert.throws(roll, /csak a DM/);
  set(player, 25);
  set(player, null);
  assert.equal(hero.initiative, rolled);

  set(dm, 25);
  assert.equal(hero.initiative, 25);
  assert.throws(roll, /csak a DM/);
  handleMessage(room, dm, { type: 'startCombat' });
  assert.throws(roll, /csak a DM/);

  handleMessage(room, dm, { type: 'endCombat' });
  roll();
  assert.notEqual(hero.initiative, null);
});

test('the DM roll reaches the heroes too; a later roll of the player changes only the one still missing', () => {
  const { room, player, add, hero } = setup('INI011');
  handleMessage(room, dm, { type: 'rollInitiative' });
  const rolled = hero.initiative;
  assert.notEqual(rolled, null);
  assert.throws(() => handleMessage(room, player, { type: 'rollInitiative' }), /csak a DM/);
  const second = add('Társ', 'pc', 7);
  const imp = add('Imp', 'pc', 6);
  imp.summon = { by: hero.id, spell: 'Summon' };
  handleMessage(room, player, { type: 'rollInitiative' });
  assert.notEqual(second.initiative, null);
  assert.equal(imp.initiative, null, 'a summoned creature acts in the turn of its summoner');
  assert.equal(hero.initiative, rolled);
});

test('a summoned enemy acts in the turn of a summoner that is in the order, otherwise it joins on its own', () => {
  const { room, add, hero, startWith } = setup('INI009');
  const master = add('Mester', 'npc', 10);
  const imp = add('Imp', 'npc', 25);
  const stray = add('Kóbor', 'npc', 26);
  const absent = add('Távoli gazda', 'npc', 27);
  const unseen = add('Rejtőző gazda', 'npc', 28, 5, { hidden: true });
  const orphan = add('Árva', 'npc', 29);
  imp.summon = { by: master.id, spell: 'Summon' };
  stray.summon = { by: absent.id, spell: 'Summon' };
  orphan.summon = { by: unseen.id, spell: 'Summon' };
  startWith(hero);
  assert.notEqual(master.initiative, null);
  handleMessage(room, dm, { type: 'setFog', enabled: false });
  assert.notEqual(absent.initiative, null);
  assert.equal(imp.initiative, null);
  assert.equal(stray.initiative, null, 'its summoner was found at the same time and takes the turn');
  assert.notEqual(orphan.initiative, null);
});
