import { test } from 'node:test';
import assert from 'node:assert/strict';
import { featFreeCast, featSpellsOf, mergeCatalogs, offsetToAxial, sanitizeCharacter, type Catalog, type FeatDef, type SpellDef } from '@rpg/shared';
import { addPlayer, catalogOf, createRoom, getCatalog, getCharacterBook, handleMessage, setAttackRng, setCatalog, type Actor, type Room } from '../src/rooms';

const spell = (id: string, name: string, level: number): SpellDef => ({
  id,
  name,
  source: 'XPHB',
  level,
  school: 'C',
  castingTime: 'bonus',
  castingText: '1 bónusz akció',
  range: 'Önmaga',
  components: 'V',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
});
const FEY: FeatDef = {
  id: 'fey',
  name: 'Fey Touched',
  source: 'builtin',
  text: 'Ability Score Increase. Increase your Intelligence, Wisdom, or Charisma score by 1, to a maximum of 20. Fey Magic. You learn the Misty Step spell. You can cast it without expending a spell slot. Once you cast it in this way, you cannot cast it in this way again until you finish a Long Rest. The spell’s spellcasting ability is the ability increased by this feat.',
};
const INITIATE: FeatDef = {
  id: 'mi',
  name: 'Magic Initiate',
  source: 'builtin',
  text: 'Intelligence, Wisdom, or Charisma is your spellcasting ability for this feat’s spells (choose when you select this feat). You can cast it once without a spell slot, and you regain the ability to cast it in that way when you finish a Long Rest.',
};
const catalog: Partial<Catalog> = {
  classes: [{ id: 'blade', name: 'Blade', source: 'builtin', hitDie: 10, saves: [], skillCount: 2, skillOptions: [], features: [] }],
  feats: [FEY, INITIATE],
  spells: [spell('misty-step', 'Misty Step', 2)],
};

test("a feat's text tells how its spells are cast without a slot", () => {
  assert.equal(featFreeCast(FEY.text), 'long');
  assert.equal(featFreeCast('You can cast Mage Armor on yourself at will, without expending a spell slot or material components.'), 'atwill');
  assert.equal(
    featFreeCast('Using this feat, you can cast the spell once at its lowest level. You must finish a long rest before you can cast it in this way again.'),
    'long',
  );
  assert.equal(featFreeCast('You can cast it using spell slots.'), undefined);
});

test("a feat's spells use the feat's ability: the one it raised, or the one chosen for it", () => {
  const cat = mergeCatalogs(catalog);
  const c = sanitizeCharacter(
    { name: 'X', classId: 'blade', feats: ['fey', 'mi'], featChoices: { fey: { ability: 'wis' }, mi: { castWith: 'int', ability: 'str' } } },
    cat,
    { id: 'x', ownerId: null, rulesetId: 'x' },
    () => 'e',
  );
  assert.equal(featSpellsOf(c, cat).get('misty-step')?.ability, 'wis');
  assert.deepEqual(c.featChoices?.mi, { castWith: 'int' }, 'Magic Initiate keeps the chosen casting ability');
});

test("in play: a feat's spell is cast once without a slot, the long rest gives it back", () => {
  const prev = getCatalog();
  setCatalog(mergeCatalogs(prev, catalog));
  setAttackRng(() => 0.5);
  try {
    const room: Room = createRoom('FTS001', 'Teszt', 'dnd5e-wow', 'u-dm');
    const p = addPlayer(room, 'Robi', 'u-robi-fey');
    const player: Actor = { role: 'player', playerId: p.id };
    const sheet = sanitizeCharacter(
      { name: 'Robi', classId: 'blade', level: 4, abilities: { wis: 15 }, feats: ['fey'], featChoices: { fey: { ability: 'wis' } } },
      catalogOf('dnd5e-wow'),
      { id: 'fey-hero', ownerId: p.id, rulesetId: 'dnd5e-wow' },
      () => 'e',
    );
    assert.ok(sheet.spells?.includes('misty-step'), 'the feat gives the spell');
    getCharacterBook().put(sheet);
    handleMessage(room, player, { type: 'attachCharacter', characterId: sheet.id });
    handleMessage(room, player, { type: 'spawnCharacter', id: sheet.id });
    const me = room.battle.tokens.find((t) => t.characterId === sheet.id)!;
    handleMessage(room, { role: 'dm', playerId: null }, { type: 'moveToken', id: me.id, ...offsetToAxial(5, 5) });
    const cast = (extra: object) => handleMessage(room, player, { type: 'cast', casterId: me.id, spellId: 'misty-step', targetIds: [], ...extra });
    assert.throws(() => cast({ slot: 2 }), /Nincs szabad 2\. szintű/, 'a fighter has no slots');
    cast({ featFree: true });
    assert.ok(room.log.some((l) => /hely nélkül: Fey Touched/.test(l.text)));
    assert.throws(() => cast({ featFree: true }), /már elhasználtad/);
    handleMessage(room, player, { type: 'longRest', id: me.id });
    cast({ featFree: true });
  } finally {
    setCatalog(prev);
    setAttackRng(Math.random);
  }
});
