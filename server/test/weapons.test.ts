import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeCatalogs, offsetToAxial, sanitizeCharacter, takeInHand, type ItemDef } from '@rpg/shared';
import { addPlayer, attackOptionsForActor, catalogOf, createRoom, getCatalog, getCharacterBook, handleMessage, setCatalog, type Actor } from '../src/rooms';
import { buildView } from '../src/roomView';

const dm: Actor = { role: 'dm', playerId: null };

const item = (id: string, name: string, damage: string | undefined, properties: string[] = []): ItemDef => ({
  id,
  name,
  source: 'builtin',
  category: damage ? 'weapon' : 'armor',
  kind: damage ? 'item' : 'shield',
  rarity: '',
  ...(damage ? { damage } : { ac: 2 }),
  dexCap: null,
  properties,
  mastery: [],
  text: '',
});
const ITEMS = [
  item('axe-h', 'Battleaxe', '1d8 slashing', ['Versatile (1d10)']),
  item('great-h', 'Greatsword', '2d6 slashing', ['Heavy', 'Two-Handed']),
  item('dirk-h', 'Dagger', '1d4 piercing', ['Finesse', 'Light']),
  item('shield-h', 'Shield', undefined),
];

/** A hero with a battleaxe and a shield in hand, a greatsword and a dagger carried. */
function setup() {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, { items: ITEMS }));
  const room = createRoom('WPN001', 'Teszt', 'dnd5e-wow', 'u-dm');
  const p = addPlayer(room, 'Lyra', 'u-lyra-w');
  const q = addPlayer(room, 'Thrall', 'u-thrall-w');
  const player: Actor = { role: 'player', playerId: p.id };
  const mate: Actor = { role: 'player', playerId: q.id };
  const sheet = sanitizeCharacter(
    {
      name: 'Hős',
      equipment: ITEMS.map((i) => ({
        id: i.id,
        name: i.name,
        qty: 1,
        kind: i.kind,
        ac: i.ac,
        equipped: i.id === 'axe-h' || i.id === 'shield-h',
        itemId: i.id,
      })),
    },
    catalogOf('dnd5e-wow'),
    { id: 'wpn1', ownerId: p.id, rulesetId: 'dnd5e-wow' },
    () => 'x',
  );
  getCharacterBook().put(sheet);
  handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
  handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
  const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
  handleMessage(room, dm, { type: 'addToken', token: { name: 'Bábu', kind: 'npc', hp: 10, maxHp: 10, ac: 10, speed: 30, ...offsetToAxial(12, 8) } });
  me.initiative = 15;
  room.battle.tokens.find((t) => t.name === 'Bábu')!.initiative = 5;
  const names = () =>
    attackOptionsForActor(room, player, me.id)
      .filter((o) => o.source === 'weapon')
      .map((o) => o.name);
  const swap = (actor: Actor, held: string[]) => handleMessage(room, actor, { type: 'rule', action: 'switchWeapons', payload: { id: me.id, held } });
  return { room, player, mate, me, sheet, names, swap, done: () => setCatalog(prev) };
}

test('weapons in hand: offered first; in a fight only they are, and changing them is the action of the turn', () => {
  const { room, player, mate, me, sheet, names, swap, done } = setup();
  try {
    assert.deepEqual(names(), ['Battleaxe', 'Greatsword', 'Dagger'], 'out of a fight everything, the one in hand first');
    handleMessage(room, dm, { type: 'startCombat' });
    assert.deepEqual(names(), ['Battleaxe']);
    const ac = me.ac;
    assert.throws(() => swap(mate, ['great-h']), /nem a te karaktered/);
    assert.throws(() => swap(player, ['great-h', 'shield-h']), /nem fér a kezedbe/);
    assert.throws(() => swap(player, ['shield-h']), /legalább egy fegyvert/);
    assert.throws(() => swap(player, ['axe-h', 'shield-h']), /Pont ez van/);
    swap(player, ['great-h']);
    assert.equal(me.actionUsed, true);
    assert.equal(me.ac, ac - 2, 'the shield is put away');
    assert.deepEqual(names(), ['Greatsword']);
    assert.throws(() => swap(player, ['dirk-h']), /akciód már elhasználtad/);
    // the sheet cannot be used to get round it
    const saved = getCharacterBook().get(sheet.id)!;
    handleMessage(room, player, { type: 'saveCharacter', character: { ...saved, equipment: takeInHand(saved.equipment, 'dirk-h', true, ITEMS) } });
    assert.deepEqual(names(), ['Greatsword']);
    // what somebody carries is not sent to the others
    const theirs = buildView(room, mate, new Set()).battle.tokens.find((t) => t.id === me.id)!;
    assert.equal(theirs.handItems, undefined);
    assert.equal(buildView(room, player, new Set()).battle.tokens.find((t) => t.id === me.id)!.handItems?.length, 4);
  } finally {
    done();
  }
});

test('weapons in hand: a sheet with none marked keeps all of them in a fight', () => {
  const { room, sheet, names, done } = setup();
  try {
    getCharacterBook().put({ ...sheet, equipment: sheet.equipment.map((e) => ({ ...e, equipped: e.id === 'shield-h' })) });
    handleMessage(room, dm, { type: 'startCombat' });
    assert.deepEqual(names(), ['Battleaxe', 'Greatsword', 'Dagger']);
  } finally {
    done();
  }
});
