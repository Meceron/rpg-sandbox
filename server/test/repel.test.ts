import { test } from 'node:test';
import assert from 'node:assert/strict';
import { invocationBoost, mergeCatalogs, offsetToAxial, sanitizeCharacter, type FeatDef, type SpellDef } from '@rpg/shared';
import { addPlayer, catalogOf, createRoom, getCatalog, getCharacterBook, handleMessage, setAttackRng, setCatalog, type Actor, type Room } from '../src/rooms';

const BLAST = {
  id: 'eldritch-blast',
  name: 'Eldritch Blast',
  source: 'XPHB',
  level: 0,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '120 láb',
  components: 'V, S',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
  attack: 'ranged',
  damage: [{ dice: '1d10', flat: 0, type: 'force' }],
} as SpellDef;
const REPELLING: FeatDef = {
  id: 'rb',
  name: 'Repelling Blast',
  source: 'builtin',
  category: 'invocation',
  text: 'Prerequisite: Warlock Level 2+. Choose one of your known Warlock cantrips that requires an attack roll. When you hit a Large or smaller creature with the chosen cantrip, you can push the creature up to 10 feet straight away from you.',
};
const dm: Actor = { role: 'dm', playerId: null };

function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { spells: [BLAST], feats: [REPELLING] }));
  setAttackRng(() => 0.5); // a d20 -> 11: hits AC 5
  const room: Room = createRoom('RPL001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', 'u-lyra-rpl');
  const player: Actor = { role: 'player', playerId: p.id };
  room.battle.cols = 30;
  room.battle.rows = 20;
  const sheet = sanitizeCharacter(
    // level 4: one beam of Eldritch Blast, one push a cast (from level 5 every beam that hits pushes)
    { name: 'Lyra', classId: 'wizard', level: 4, abilities: { cha: 16 }, spells: ['eldritch-blast'] },
    catalogOf('dnd5e-wow'),
    { id: 'rpl-hero', ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => 'e',
  );
  sheet.feats = ['rb'];
  sheet.featChoices = { rb: { spell: 'eldritch-blast' } };
  getCharacterBook().put(sheet);
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
  const enemy = (name: string, col: number, row = 5) => {
    handleMessage(room, dm, { type: 'addToken', token: { name, kind: 'npc', hp: 80, maxHp: 80, ac: 5, speed: 30, ...offsetToAxial(col, row) } });
    return room.battle.tokens.find((t) => t.name === name)!;
  };
  const blast = (target: string, extra: object = {}) =>
    handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'eldritch-blast', targetIds: [target], ...extra });
  return { room, me, enemy, blast, sheet, done: () => (setCatalog(prev), setAttackRng(Math.random)) };
}

test('Repelling Blast: the invocation gives the cast a 10 foot push on the cantrip it was chosen for', () => {
  const { sheet, done } = setup();
  try {
    const feats = [REPELLING];
    assert.equal(invocationBoost(sheet, feats, BLAST, 3).pushFt, 10);
    assert.equal(invocationBoost(sheet, feats, BLAST, 3).pushMaxSize, 'L');
    assert.equal(invocationBoost({ ...sheet, featChoices: { rb: { spell: 'other' } } }, feats, BLAST, 3).pushFt, 0, 'chosen for another cantrip');
    assert.equal(invocationBoost(sheet, [], BLAST, 3).pushFt, 0);
  } finally {
    done();
  }
});

test('Repelling Blast in play: a hit pushes 10 feet away; a wall, a creature or noPush holds it', () => {
  const { room, enemy, blast, done } = setup();
  try {
    const open = enemy('Open', 6);
    const fx = blast(open.id);
    assert.ok(
      fx.some((e) => e.fx.type === 'move' && e.fx.id === open.id && e.fx.kind === 'push'),
      'the client is told it was a push',
    );
    assert.deepEqual([open.q, open.r], [offsetToAxial(8, 5).q, offsetToAxial(8, 5).r], 'two cells east');
    assert.ok(room.log.some((l) => /Repelling Blast: Open 10 lábbal hátrébb kerül/.test(l.text)));

    const walled = enemy('Walled', 6, 7);
    const w = offsetToAxial(8, 7);
    handleMessage(room, dm, { type: 'paint', cells: [{ q: w.q, r: w.r, terrain: 'wall' }] });
    handleMessage(room, dm, { type: 'moveToken', id: walled.id, ...offsetToAxial(6, 7) });
    // the caster stands in the row of the wall for this cast
    const me = room.battle.tokens.find((t) => t.kind === 'pc')!;
    handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 7) });
    blast(walled.id);
    assert.deepEqual([walled.q, walled.r], [offsetToAxial(7, 7).q, offsetToAxial(7, 7).r], 'one cell, then the wall');
    assert.ok(room.log.some((l) => /Walled 5 lábbal hátrébb kerül \(falnak ütközik\)/.test(l.text)));
    blast(walled.id);
    assert.deepEqual([walled.q, walled.r], [offsetToAxial(7, 7).q, offsetToAxial(7, 7).r], 'it stays at the wall');
    assert.ok(room.log.some((l) => /Walled nem mozdul \(falnak ütközik\)/.test(l.text)));
    // a forge in the place of the wall stops it the same way
    handleMessage(room, dm, { type: 'paint', cells: [{ q: w.q, r: w.r, terrain: 'floor' }] });
    handleMessage(room, dm, { type: 'saveFurniture', item: { kind: 'forge', q: w.q, r: w.r } });
    blast(walled.id);
    assert.ok(room.log.some((l) => /Walled nem mozdul \(egy tárgynak ütközik\)/.test(l.text)));

    handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 9) });
    const front = enemy('Front', 6, 9);
    const back = enemy('Back', 8, 9);
    blast(front.id);
    assert.deepEqual([front.q, front.r], [offsetToAxial(7, 9).q, offsetToAxial(7, 9).r], 'another creature stops it');
    assert.deepEqual([back.q, back.r], [offsetToAxial(8, 9).q, offsetToAxial(8, 9).r], 'and is not moved');

    handleMessage(room, dm, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 12) });
    const kept = enemy('Kept', 6, 12);
    blast(kept.id, { noPush: true });
    assert.deepEqual([kept.q, kept.r], [offsetToAxial(6, 12).q, offsetToAxial(6, 12).r], 'the player chose not to push');
  } finally {
    done();
  }
});
