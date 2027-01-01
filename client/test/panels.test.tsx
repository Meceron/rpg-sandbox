// The panels of the room screen, rendered to markup (react-dom/server, no browser): what is shown to whom, and which buttons are greyed out.
// Clicks are not covered here (the e2e session drives the same messages through a real server); the logic that decides a button is a plain function.
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { expect, test } from 'vitest';
import { offsetToAxial, type ClientMsg, type FeatureView, type RoomView, type TokenView } from '@rpg/shared';
import { DoorDialog, LockForm } from '../src/DoorDialog';
import { Minimap } from '../src/Minimap';
import { InitiativePanel, TokenPanel, isOwnTurn } from '../src/Panels';
import { TurnOrder } from '../src/RoomParts';
import { AttackPanel } from '../src/rules/dnd5e/AttackPanel';
import { SpellPanel } from '../src/rules/dnd5e/SpellPanel';
import { FeaturePanel } from '../src/rules/dnd5e/FeaturePanel';
import { OpportunityAlerts } from '../src/rules/dnd5e/OpportunityAlerts';
import { RestPanel } from '../src/rules/dnd5e/RestPanel';
import { EffectList, effectsOf } from '../src/rules/dnd5e/Effects';
import { featureBlock, type FeatureState } from '../src/rules/dnd5e/featureBlock';

const token = (p: Partial<TokenView> & { id: string; name: string }): TokenView =>
  ({
    kind: 'pc',
    ownerId: null,
    q: 0,
    r: 0,
    color: '#fff',
    hp: 20,
    maxHp: 20,
    ac: 12,
    speed: 30,
    initBonus: 0,
    initiative: null,
    conditions: [],
    hidden: false,
    movementUsed: 0,
    ...p,
  }) as TokenView;

const feature = (p: Partial<FeatureView> & { key: string }): FeatureView => ({
  name: p.key,
  summary: 'Leírás.',
  cost: 'bonus',
  recharge: 'short',
  max: 1,
  left: 1,
  ...p,
});

const view = (role: 'dm' | 'player', tokens: TokenView[], extra: Partial<RoomView['battle']> = {}, playerId = 'p1'): RoomView =>
  ({
    code: 'TEST0001',
    you: { role, playerId: role === 'dm' ? null : playerId, name: 'Teszt' },
    battle: { cols: 10, rows: 10, terrainRows: [], locks: {}, tokens, combat: { active: false, round: 1, turnTokenId: null }, ...extra },
  }) as unknown as RoomView;

const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el);
const noop = () => undefined;

// ---------- featureBlock ----------

const idle: FeatureState = { isDm: false, stuck: false, combatActive: false, ownTurn: false, bonusUsed: false, actionUsed: false };

test('featureBlock: a spent feature that something else pays for may be used', () => {
  expect(featureBlock(feature({ key: 'holy-nimbus', left: 0, max: 1 }), idle)).not.toBe('');
  expect(featureBlock(feature({ key: 'holy-nimbus', left: 0, max: 1, revive: 'egy 5. szintű varázshely' }), idle)).toBe('');
});
test('featureBlock: outside combat a feature with uses left is free to use', () => {
  expect(featureBlock(feature({ key: 'second-wind' }), idle)).toBe('');
});

test('featureBlock: no uses left names the rest that gives them back', () => {
  expect(featureBlock(feature({ key: 'second-wind', left: 0 }), idle)).toMatch(/rövid pihenőig/);
  expect(featureBlock(feature({ key: 'rage', left: 0, recharge: 'long' }), idle)).toMatch(/hosszú pihenőig/);
  expect(featureBlock(feature({ key: 'lay-on-hands', left: null, max: null }), idle)).toBe('');
});

test('featureBlock: in combat a player needs their own turn and a free bonus action / action; the DM bends it', () => {
  const fight = { ...idle, combatActive: true };
  expect(featureBlock(feature({ key: 'second-wind' }), fight)).toBe('Nem a te köröd.');
  expect(featureBlock(feature({ key: 'second-wind' }), { ...fight, ownTurn: true })).toBe('');
  expect(featureBlock(feature({ key: 'second-wind' }), { ...fight, ownTurn: true, bonusUsed: true })).toMatch(/bónusz/);
  expect(featureBlock(feature({ key: 'lay-on-hands', cost: 'action' }), { ...fight, ownTurn: true, actionUsed: true })).toMatch(/akciód/);
  expect(featureBlock(feature({ key: 'second-wind' }), { ...fight, isDm: true, bonusUsed: true })).toBe('');
});

test('featureBlock: a held hero cannot act, Rage can always be ended, Arcane Recovery is for rests, Action Surge needs a spent action', () => {
  expect(featureBlock(feature({ key: 'second-wind' }), { ...idle, stuck: true })).toMatch(/nem cselekedhetsz/);
  expect(featureBlock(feature({ key: 'rage', active: true, left: 0 }), { ...idle, stuck: true, combatActive: true })).toBe('');
  expect(featureBlock(feature({ key: 'arcane-recovery', cost: 'none', restOnly: true }), { ...idle, combatActive: true, isDm: true })).toMatch(/harcon kívül/);
  const surge = feature({ key: 'action-surge', cost: 'free' });
  expect(featureBlock(surge, idle)).toBe('Csak harcban.');
  expect(featureBlock(surge, { ...idle, combatActive: true, ownTurn: true })).toMatch(/Előbb használd el/);
  expect(featureBlock(surge, { ...idle, combatActive: true, ownTurn: true, actionUsed: true })).toBe('');
});

// ---------- FeaturePanel ----------

test("FeaturePanel: the owner and the DM see a hero's features; another player, a monster and a hero without features see nothing", () => {
  const hero = token({
    id: 'h',
    name: 'Mirel',
    ownerId: 'p1',
    features: [feature({ key: 'second-wind', name: 'Második szél' })],
    hitDice: { die: 10, left: 3, max: 5 },
  });
  const mine = html(createElement(FeaturePanel, { view: view('player', [hero]), send: noop, token: hero }));
  expect(mine).toContain('Képességek');
  expect(mine).toContain('Második szél');
  expect(html(createElement(FeaturePanel, { view: view('dm', [hero]), send: noop, token: hero }))).toContain('Második szél');
  expect(html(createElement(FeaturePanel, { view: view('player', [hero], {}, 'p2'), send: noop, token: hero }))).toBe('');
  const monster = token({ id: 'm', name: 'Ogre', kind: 'npc', features: hero.features });
  expect(html(createElement(FeaturePanel, { view: view('dm', [monster]), send: noop, token: monster }))).toBe('');
  const bare = token({ id: 'b', name: 'Bárd', ownerId: 'p1' });
  expect(html(createElement(FeaturePanel, { view: view('player', [bare]), send: noop, token: bare }))).toBe('');
  expect(html(createElement(FeaturePanel, { view: view('player', [hero]), send: noop, token: null }))).toBe('');
});

test('FeaturePanel: the button of a spent feature is greyed out with the reason; automatic features are only listed; the state shows', () => {
  const hero = token({
    id: 'h',
    name: 'Vex',
    ownerId: 'p1',
    raging: true,
    inspiration: 8,
    features: [
      feature({ key: 'second-wind', name: 'Second Wind', left: 0 }),
      feature({ key: 'sneak-attack', name: 'Sneak Attack', cost: 'none', max: null, left: null, auto: true }),
      feature({ key: 'cunning-action', name: 'Cunning Action', cost: 'none', max: null, left: null, auto: true }),
    ],
  });
  const out = html(createElement(FeaturePanel, { view: view('player', [hero]), send: noop, token: hero }));
  expect(out).toMatch(/Nincs több használat/);
  expect(out).toContain('disabled');
  expect(out).toContain('Dühöng');
  expect(out).toContain('d8');
  expect(out).toContain('Sneak Attack');
  expect(out).toContain('Automatikus képességek');
  expect(out).toContain('<details class="feature-row"><summary class="feature-head"><b>Second Wind</b>'); // one feature at a time opens
  // the Cunning Action buttons only exist in combat
  expect(out).not.toContain('Rohanás');
  const fight = view('player', [hero], { combat: { active: true, round: 1, turnTokenId: 'h' } });
  expect(html(createElement(FeaturePanel, { view: fight, send: noop, token: hero }))).toContain('Rohanás');
});

test('FeaturePanel: a target is asked for Bardic Inspiration (the button waits for it) and Lay on Hands lists who is within touch', () => {
  const bard = token({
    id: 'b',
    name: 'Bárd',
    ownerId: 'p1',
    q: 5,
    r: 5,
    features: [feature({ key: 'bardic-inspiration', name: 'Bardic Inspiration', target: 'ally', max: 3, left: 3 })],
  });
  const mate = token({ id: 'm', name: 'Thrall', q: 6, r: 5 });
  const out = html(createElement(FeaturePanel, { view: view('player', [bard, mate]), send: noop, token: bard }));
  expect(out).toContain('Thrall');
  expect(out).toMatch(/<button[^>]*disabled[^>]*>Használom/);
  const paladin = token({
    id: 'p',
    name: 'Mirel',
    ownerId: 'p1',
    q: 5,
    r: 5,
    features: [feature({ key: 'lay-on-hands', name: 'Lay on Hands', cost: 'action', target: 'touch', max: 25, left: 25, recharge: 'long' })],
  });
  const near = token({ id: 'n', name: 'Közel', q: 6, r: 5 });
  const far = token({ id: 'f', name: 'Messze', q: 9, r: 5 });
  const lay = html(createElement(FeaturePanel, { view: view('player', [paladin, near, far]), send: noop, token: paladin }));
  expect(lay).toContain('Közel');
  expect(lay).not.toContain('Messze');
  expect(lay).toContain('25/25 pont');
});

test('FeaturePanel: Heroic Inspiration can be handed to a companion without one; with nobody to take it the row says why', () => {
  const hero = token({ id: 'h', name: 'Brom', ownerId: 'p1', heroicInspiration: true, hitDice: { die: 10, left: 2, max: 4 } });
  const alone = html(createElement(FeaturePanel, { view: view('player', [hero]), send: noop, token: hero }));
  expect(alone).toContain('Átadás: nincs kinek');
  const mate = token({ id: 'm', name: 'Thrall' });
  const two = html(createElement(FeaturePanel, { view: view('player', [hero, mate]), send: noop, token: hero }));
  expect(two).toContain('Átadás…');
  expect(two).toContain('Thrall');
});

// ---------- RestPanel ----------

const restHtml = (v: RoomView, t: TokenView | null) => html(createElement(RestPanel, { view: v, send: noop, token: t }));

test('RestPanel: both rests sit in one box, and it is the owner’s and the DM’s', () => {
  const hero = token({ id: 'h', name: 'Brom', ownerId: 'p1', hitDice: { die: 10, left: 3, max: 5 } });
  const mine = restHtml(view('player', [hero]), hero);
  expect(mine).toContain('Rövid pihenő');
  expect(mine).toContain('3/5');
  expect(mine).toContain('Hosszú pihenő');
  expect(html(createElement(FeaturePanel, { view: view('player', [hero]), send: noop, token: hero }))).not.toContain('pihenő');
  expect(restHtml(view('player', [hero], {}, 'p2'), hero)).toBe('');
  const monster = token({ id: 'm', name: 'Ogre', kind: 'npc' });
  expect(restHtml(view('dm', [monster]), monster)).toBe('');
  expect(restHtml(view('player', [hero]), null)).toBe('');
});

test('RestPanel: a token without hit dice, or a dead one, has the long rest only', () => {
  const bare = token({ id: 'b', name: 'Bárd', ownerId: 'p1' });
  const dead = token({ id: 'd', name: 'Vex', ownerId: 'p1', dead: true, hitDice: { die: 8, left: 2, max: 4 } });
  for (const t of [bare, dead]) {
    const out = restHtml(view('player', [t]), t);
    expect(out).toContain('Hosszú pihenő');
    expect(out).not.toContain('Rövid pihenő');
  }
});

test('RestPanel: in combat only the DM may rest', () => {
  const hero = token({ id: 'h', name: 'Brom', ownerId: 'p1', hitDice: { die: 10, left: 2, max: 4 } });
  const fight = { combat: { active: true, round: 1, turnTokenId: 'h' } };
  const off = /<button[^>]*disabled[^>]*>(☕|🛏)/g;
  expect(restHtml(view('player', [hero], fight), hero).match(off)).toHaveLength(2);
  expect(restHtml(view('dm', [hero], fight), hero)).not.toMatch(off);
  expect(restHtml(view('player', [hero]), hero)).not.toMatch(off);
});

// ---------- Minimap ----------

test('Minimap: a player’s covers what they have not explored and dims what they only remember, the DM’s shows the whole map', () => {
  const battle = {
    ...view('player', []).battle,
    cols: 3,
    rows: 1,
    terrainRows: [],
    fog: { enabled: true, visionFt: 60, arc: 360, rows: ['21'] }, // seen now, remembered, and the third cell never seen
  } as unknown as RoomView['battle'];
  const covers = (fog: boolean) =>
    html(createElement(Minimap, { battle, imageUrl: 'terkep.png', selectedId: null, fog })).match(/<path[^>]*minimap-fog[^>]*>/g) ?? [];
  expect(covers(false)).toEqual([]);
  const [dim, black] = covers(true);
  expect(dim).toContain('fill-opacity="0.55"');
  expect(black).not.toContain('fill-opacity');
  expect(dim?.match(/M/g)).toHaveLength(1); // one cell
  expect(black?.match(/M/g)).toHaveLength(3); // one cell, and the picture's edge around the cells (a rectangle with a hole)
  expect(dim).not.toBe(black);
});

// ---------- TurnOrder ----------

test('TurnOrder: nothing outside combat; in combat the round, the order and the one on turn', () => {
  const a = token({ id: 'a', name: 'Lyra', ownerId: 'p1', initiative: 12 });
  const b = token({ id: 'b', name: 'Ogre', kind: 'npc', initiative: 17 });
  const c = token({ id: 'c', name: 'Thrall', ownerId: 'p2', initiative: 9, hp: 0, down: true });
  expect(html(createElement(TurnOrder, { view: view('player', [a, b, c]), selectedId: null, onSelect: noop }))).toBe('');
  const bar = html(
    createElement(TurnOrder, { view: view('player', [a, b, c], { combat: { active: true, round: 3, turnTokenId: 'b' } }), selectedId: 'a', onSelect: noop }),
  );
  expect(bar).toContain('<b>3.</b> kör');
  expect(bar.indexOf('Ogre')).toBeLessThan(bar.indexOf('Lyra'));
  expect(bar.indexOf('Lyra')).toBeLessThan(bar.indexOf('Thrall'));
  expect(bar).toMatch(/class="turn-face turn[^"]*" title="Ogre/);
  expect(bar).toMatch(/class="turn-face\s+sel[^"]*" title="Lyra/);
  expect(bar).toMatch(/title="Thrall[^"]*földön/);
});

test('isOwnTurn: only in combat, and only for the player whose hero is on turn', () => {
  const a = token({ id: 'a', name: 'Lyra', ownerId: 'p1', initiative: 12 });
  const b = token({ id: 'b', name: 'Ogre', kind: 'npc', initiative: 17 });
  const on = (id: string, pid = 'p1', active = true) => isOwnTurn(view('player', [a, b], { combat: { active, round: 1, turnTokenId: id } }, pid));
  expect(on('a')).toBe(true);
  expect(on('a', 'p2')).toBe(false);
  expect(on('b')).toBe(false);
  expect(on('a', 'p1', false)).toBe(false);
});

// ---------- InitiativePanel ----------

test('InitiativePanel: a player has the roll button only until their hero has a value, and cannot edit it; the DM can', () => {
  const panel = (role: 'dm' | 'player', initiative: number | null) =>
    html(
      createElement(InitiativePanel, {
        view: view(role, [token({ id: 'a', name: 'Lyra', ownerId: 'p1', initiative })]),
        send: noop,
        selectedId: null,
        onSelect: noop,
      }),
    );
  expect(panel('player', null)).toContain('Kezdeményezés dobás');
  const rolled = panel('player', 14);
  expect(rolled).not.toContain('Kezdeményezés dobás');
  expect(rolled).not.toContain('<input');
  expect(panel('dm', 14)).toContain('<input');
});

// ---------- following ----------

test('TokenPanel: a player picks whom their token follows from the party, without those already coming after it', () => {
  const me = token({ id: 'a', name: 'Lyra', ownerId: 'p1' });
  const pet = token({ id: 'b', name: 'Bagoly', ownerId: 'p1', follows: 'a' });
  const friend = token({ id: 'c', name: 'Brom', ownerId: 'p2' });
  const ogre = token({ id: 'd', name: 'Ogre', kind: 'npc' });
  const panel = (role: 'dm' | 'player', selected: TokenView) => {
    const v = view(role, [me, pet, friend, ogre]);
    const out = html(createElement(TokenPanel, { view: { ...v, players: [] }, send: noop, token: selected }));
    return /Követi:<select[^>]*>(.*?)<\/select>/.exec(out)?.[1] ?? '';
  };
  const own = panel('player', me);
  expect(own).toContain('Brom');
  expect(own).not.toContain('Bagoly'); // it follows Lyra: that would be a circle
  expect(own).not.toContain('Ogre');
  expect(panel('dm', me)).toContain('Ogre');
  expect(panel('player', friend)).toBe(''); // somebody else's hero
});

// ---------- OpportunityAlerts ----------

test('OpportunityAlerts: the player is asked about their own creature, the DM about the monsters, only in a fight', () => {
  const hero = token({ id: 'a', name: 'Lyra', ownerId: 'p1', opportunity: [{ id: 'b', q: 0, r: 0 }] });
  const ogre = token({ id: 'b', name: 'Ogre', kind: 'npc', opportunity: [{ id: 'a', q: 0, r: 0 }] });
  const alerts = (role: 'dm' | 'player', active = true) =>
    html(
      createElement(OpportunityAlerts, {
        view: view(role, [hero, ogre], { combat: { active, round: 1, turnTokenId: 'x' } }),
        send: noop,
        onAct: noop,
      }),
    );
  expect(alerts('player')).toContain('Lyra: Ogre ellen (reakció)');
  expect(alerts('player')).not.toContain('Ogre: Lyra ellen');
  expect(alerts('dm')).toContain('Ogre: Lyra ellen (reakció)');
  expect(alerts('dm')).not.toContain('Lyra: Ogre ellen');
  expect(alerts('player', false)).toBe('');
});

test('OpportunityAlerts: a waiting concentration save is shown to who rolls it, whichever creature is selected', () => {
  const lyra = token({ id: 'a', name: 'Lyra', ownerId: 'p1', concentration: 'Magic Weapon', concentrationSaves: [10] });
  const npc = token({ id: 'c', name: 'Tirion', concentration: 'Bless', concentrationSaves: [12] });
  const friend = token({ id: 'f', name: 'Thrall', ownerId: 'p2', concentration: 'Bless', concentrationSaves: [11] });
  const alerts = (role: 'dm' | 'player', active = true) =>
    html(
      createElement(OpportunityAlerts, { view: view(role, [lyra, npc, friend], { combat: { active, round: 1, turnTokenId: 'x' } }), send: noop, onAct: noop }),
    );
  expect(alerts('player')).toContain('Lyra</b>: koncentrációs mentő (Magic Weapon), DC 10');
  expect(alerts('player')).not.toContain('Thrall');
  expect(alerts('player')).not.toContain('Tirion');
  expect(alerts('dm')).toContain('Tirion</b>: koncentrációs mentő (Bless), DC 12');
  expect(alerts('dm')).not.toContain('Lyra');
  expect(alerts('player', false)).toContain('Lyra</b>: koncentrációs mentő'); // out of combat too
});

test('TokenPanel: the DM takes a token off the map with a button in sight, a player has none', () => {
  const ogre = token({ id: 'o', name: 'Ogre', kind: 'npc' });
  const panel = (role: 'dm' | 'player') => html(createElement(TokenPanel, { view: view(role, [ogre]), send: noop, token: ogre }));
  const dm = panel('dm');
  expect(dm.indexOf('Levétel a pályáról')).toBeGreaterThan(-1);
  expect(dm.indexOf('Levétel a pályáról')).toBeLessThan(dm.indexOf('Szerkesztés (DM)'));
  expect(panel('player')).not.toContain('Levétel a pályáról');
});

// ---------- DoorDialog ----------

const door = offsetToAxial(2, 1);
const doorView = (role: 'dm' | 'player', locks: RoomView['battle']['locks'] = {}) => {
  const rows = ['..........', '..L.......'];
  return view(role, [], { terrainRows: rows, locks });
};

test('DoorDialog: a player is offered the key, picking and forcing', () => {
  const out = html(createElement(DoorDialog, { view: doorView('player', { [`${door.q},${door.r}`]: {} as never }), send: noop, cell: door, onClose: noop }));
  expect(out).toContain('Zárt ajtó');
  expect(out).toContain('Kulcs használata');
  expect(out).toContain('Zár feltörése');
  expect(out).toContain('Betörés');
  expect(out).not.toContain('Nehézség (DC');
});

test('DoorDialog: the DM sees the lock (difficulty, key) and can change or remove it; a bolt has no lock to remove', () => {
  const locked = html(
    createElement(DoorDialog, { view: doorView('dm', { [`${door.q},${door.r}`]: { dc: 18, key: 'Vaskulcs' } }), send: noop, cell: door, onClose: noop }),
  );
  expect(locked).toContain('nehézség 18, kulcs: Vaskulcs');
  expect(locked).toContain('Zár módosítása');
  expect(locked).toContain('Zár levétele');
  expect(locked).toContain('value="Vaskulcs"');
  const bolt = html(createElement(DoorDialog, { view: doorView('dm'), send: noop, cell: door, onClose: noop }));
  expect(bolt).toContain('Reteszelve');
  expect(bolt).toContain('Zár ráhelyezése');
  expect(bolt).not.toContain('Zár levétele');
  const sent: ClientMsg[] = [];
  html(createElement(DoorDialog, { view: doorView('dm'), send: (m) => sent.push(m), cell: door, onClose: noop }));
  expect(sent).toEqual([]); // rendering sends nothing
});

test('FeaturePanel: the ki moves are listed by their own names (one pool), and a started Flurry of Blows shows how many strikes are left', () => {
  const ki = { cost: 'bonus' as const, recharge: 'short' as const, max: 5, left: 4 };
  const monk = token({
    id: 'k',
    name: 'Mei',
    ownerId: 'p1',
    flurry: 1,
    features: [
      feature({ key: 'flurry-of-blows', name: 'Ütéssorozat (Flurry of Blows)', ...ki }),
      feature({ key: 'patient-defense', name: 'Türelmes védekezés (Patient Defense)', ...ki }),
    ],
  });
  const out = html(createElement(FeaturePanel, { view: view('player', [monk]), send: noop, token: monk }));
  expect(out).toContain('Ütéssorozat (Flurry of Blows)');
  expect(out).toContain('Türelmes védekezés');
  expect(out).toContain('4/5');
  expect(out).toContain('még 1 ütés');
});

test('the lock form: a plain door offers placing a lock, a locked one shows its lock and can drop it, a bolt has nothing to drop', () => {
  const plain = html(createElement(LockForm, { terrain: 'door', lock: undefined, onSet: noop }));
  expect(plain).toContain('Nincs zárva');
  expect(plain).toContain('Zár ráhelyezése');
  expect(plain).not.toContain('Zár levétele');
  expect(plain).toContain('value="15"'); // the default difficulty
  const locked = html(createElement(LockForm, { terrain: 'lockeddoor', lock: { dc: 22, key: 'Vaskulcs' }, onSet: noop }));
  expect(locked).toContain('nehézség 22, kulcs: Vaskulcs');
  expect(locked).toContain('Zár módosítása');
  expect(locked).toContain('Zár levétele');
  const bolt = html(createElement(LockForm, { terrain: 'lockeddoor', lock: undefined, onSet: noop }));
  expect(bolt).toContain('Reteszelve');
  expect(bolt).not.toContain('Zár levétele');
});

test('the active effects of a hero: what each does and until when; short on the party card with the details in the tooltip', () => {
  const cleric = token({ id: 'c', name: 'Selene', concentration: 'Bless' });
  const hero = token({
    id: 'h',
    name: 'Lyra',
    blessed: { by: 'c', spell: 'Bless' },
    riders: [
      { spell: 'Elemental Weapon', by: 'c', dice: '1d4', type: 'fire', attackBonus: 1, weaponOnly: true, concentration: true },
      { spell: 'Divine Favor', by: 'h', dice: '1d4', type: 'radiant', weaponOnly: true, rounds: 7 },
    ],
    tempHp: 5,
  });
  const v = view('player', [cleric, hero]);
  const list = effectsOf(hero, v.battle.tokens);
  expect(list.map((e) => e.name)).toEqual(['Elemental Weapon', 'Divine Favor', 'Bless', 'Ideiglenes HP']);
  expect(list[0].what).toContain('+1 a támadásra, +1d4 fire sebzés fegyveres találatkor');
  expect(list[0].until).toBe('amíg Selene koncentrál');
  expect(list[1].until).toBe('még 7 kör');
  expect(effectsOf(cleric, v.battle.tokens).map((e) => e.name)).toEqual(['Bless']);
  const full = html(createElement(EffectList, { view: v, token: hero }));
  expect(full).toContain('<b>Bless</b>: +1d4 a támadásra és a mentőkre');
  const compact = html(createElement(EffectList, { view: v, token: hero, compact: true }));
  expect(compact).toContain('title="Divine Favor: +1d4 radiant sebzés fegyveres találatkor – még 7 kör"');
  expect(html(createElement(EffectList, { view: v, token: token({ id: 'x', name: 'X' }) }))).toBe('');
});

// ---------- the rarer subclasses: abilities aimed on the map, choices of a feature, what a hit brings ----------

const ability = (id: string, name: string, featureKey: string, extra: object = {}) =>
  ({
    id: `hero:${id}`,
    name,
    source: '',
    level: 0,
    school: '',
    castingTime: 'action',
    castingText: '',
    range: 'Önmaga',
    components: '',
    duration: '',
    concentration: false,
    ritual: false,
    text: '',
    saveDc: 13,
    feature: featureKey,
    uses: 1,
    ...extra,
  }) as NonNullable<TokenView['abilities']>[number];
const table = (t: TokenView, others: TokenView[] = [], extra: Partial<RoomView['battle']> = {}): RoomView =>
  ({ ...view('player', [t, ...others], extra), rulesetId: 'dnd5e-wow', worldId: 'azeroth', characters: [], rolls: [] }) as unknown as RoomView;

test('FeaturePanel: an aimed feature has a button for each of its abilities; one with choices asks which', () => {
  const hero = token({
    id: 'h',
    name: 'Hős',
    ownerId: 'p1',
    features: [
      feature({ key: 'breath-weapon', name: 'Breath Weapon', cost: 'action', aimed: true }),
      feature({ key: 'travel-along-the-tree', name: 'Travel Along the Tree', aimed: true }),
      feature({ key: 'primal-companion', name: 'Primal Companion', cost: 'none', max: null, left: null, choices: [{ value: 'land', label: 'Szárazföldi' }] }),
    ],
    abilities: [ability('breath:cone', 'Breath Weapon (kúp)', 'breath-weapon'), ability('breath:line', 'Breath Weapon (vonal)', 'breath-weapon')],
  });
  const out = html(createElement(FeaturePanel, { view: table(hero), send: noop, token: hero }));
  expect(out).toContain('🎯 Breath Weapon (kúp)');
  expect(out).toContain('🎯 Breath Weapon (vonal)');
  expect(out).toContain('Most nem használható'); // no rage, no way along the tree
  expect(out).toContain('<option value="land"');
});

test('SpellPanel: a hero who casts no spell still aims its abilities there; an ability with no use left says so', () => {
  const hero = token({ id: 'h', name: 'Hős', ownerId: 'p1', abilities: [ability('breath:cone', 'Breath Weapon (kúp)', 'breath-weapon')] });
  const out = html(createElement(SpellPanel, { view: table(hero), send: noop, token: hero }));
  expect(out).toContain('⭐ Képességek');
  expect(out).toContain('<option value="hero:breath:cone">Breath Weapon (kúp)</option>');
  const plain = token({ id: 'h', name: 'Hős', ownerId: 'p1' });
  expect(html(createElement(SpellPanel, { view: table(plain), send: noop, token: plain }))).toBe('');
});

const attackPanel = (v: RoomView, t: TokenView) =>
  html(
    createElement(AttackPanel, {
      view: v,
      send: noop,
      session: { code: 'TEST0001', token: 'x' } as never,
      token: t,
      targetId: null,
      setTargetId: noop,
      picking: false,
      setPicking: noop,
    }),
  );
test('AttackPanel: the bonus attacks and what a hit brings are offered; the choices of one group in one list', () => {
  const hero = token({
    id: 'h',
    name: 'Hős',
    ownerId: 'p1',
    bonusAttacks: [{ key: 'war-priest', name: 'War Priest' }],
    hitOptions: [
      { key: 'psi', name: 'Psionic Strike', group: 'psi' },
      { key: 'psi-prone', name: 'Psionic Strike és földre dönt', group: 'psi' },
      { key: 'rend', name: 'Rend Mind' },
    ],
  });
  const out = attackPanel(table(hero), hero);
  expect(out).toContain('War Priest');
  expect(out.match(/<option value="psi/g)).toHaveLength(2);
  expect(out).toMatch(/type="checkbox"[^>]*\/> 💥 Rend Mind/);
});
test("AttackPanel: a Beast Master's beast is told to strike for the bonus action or for an attack, in its ranger's turn", () => {
  const ranger = token({ id: 'r', name: 'Vadász', ownerId: 'p1' });
  const beast = token({ id: 'b', name: 'Bestia', ownerId: 'p1', summon: { by: 'r', spell: 'Primal Companion', level: 5, wis: 3 } });
  const fight = { combat: { active: true, round: 1, turnTokenId: 'r' } } as Partial<RoomView['battle']>;
  const out = attackPanel(table(beast, [ranger], fight), beast);
  expect(out).toContain('bónusz cselekvésért');
  expect(out).toContain('egy támadása helyett');
  expect(out).not.toContain('Nem a te köröd');
  const going = { ...ranger, command: { turn: '1:r', strikes: 1 } };
  expect(attackPanel(table(beast, [going], fight), beast)).toContain('még 1 ütés');
});
