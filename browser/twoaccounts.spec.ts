// The table rules with two separate accounts, a DM's and a player's (#36, #10): what the server refuses to each, and what the player
// is told about an enemy.
import { expect, test, type Page } from '@playwright/test';
import { ADVENTURE, DEMO_DM, env, login, openAdventure, otherPerson } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

interface Seen {
  id: string;
  name: string;
  q: number;
  r: number;
  [key: string]: unknown;
}

interface Sheet {
  id: string;
  name: string;
  level: number;
}

/** Send one message as the person of the page; back comes the table as they see it afterwards, and the refusal if there was one. */
const say = (page: Page, message?: object): Promise<{ tokens: Seen[]; characters: Sheet[]; error: string }> =>
  page.evaluate(async (msg) => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const code = location.hash.slice(1);
    const res = await fetch(`/api/rooms/${code}/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { ticket } = (await res.json()) as { ticket: string };
    const ws = new WebSocket(`ws://${location.host}/ws?code=${code}&ticket=${ticket}`);
    let tokens: Seen[] = [];
    let characters: Sheet[] = [];
    let error = '';
    let sent = false;
    await new Promise<void>((done) => {
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data as string) as { view?: { battle: { tokens: Seen[] }; characters: Sheet[] }; type: string; message?: string };
        if (m.view) ({ characters } = m.view);
        if (m.view) ({ tokens } = m.view.battle);
        if (m.type === 'error') error = m.message ?? 'error';
        if (!sent && m.view) {
          sent = true;
          if (msg) ws.send(JSON.stringify(msg));
          setTimeout(done, 400);
        }
      };
    });
    ws.close();
    return { tokens, characters, error };
  }, message);

const PALADIN = 'Mirel';

test('#36: one action a turn for the player and for the DM alike: two attacks of the level 5 paladin, no spell; the player learns nothing of the enemy (#10)', async ({
  page,
  browser,
}) => {
  const jaina = await otherPerson(browser);
  let heroId = '';
  let was: { id: string; q: number; r: number; hp: unknown } | undefined;
  try {
    await login(page, DEMO_DM, env().demoPassword);
    await openAdventure(page, ADVENTURE);
    await login(jaina, 'Jaina_P', env().demoPassword);
    await openAdventure(jaina, ADVENTURE);
    const { characters } = await say(jaina);
    const sheet = characters.find((c) => c.name.startsWith(PALADIN))!;
    await say(page, { type: 'saveCharacter', character: { ...sheet, level: 5, xp: 6500 } });
    const { tokens } = await say(jaina, { type: 'spawnCharacter', id: sheet.id });
    const hero = tokens.find((t) => t.name.startsWith(PALADIN))!;
    heroId = hero.id;
    const ogre = (await say(page)).tokens.find((t) => t.name.startsWith('Foreman'))!;
    was = { id: ogre.id, q: ogre.q, r: ogre.r, hp: ogre.hp };
    await say(page, { type: 'updateToken', id: hero.id, patch: { initiative: 40 } });
    await say(page, { type: 'moveToken', id: ogre.id, q: hero.q + 1, r: hero.r });

    const attack = { type: 'attack', attackerId: hero.id, targetId: ogre.id, attackId: 'w0', d20: [2] }; // a miss: the enemy stands
    const spell = { type: 'cast', casterId: hero.id, spellId: 'wow-cure-wounds', slot: 1, targetIds: [hero.id] };
    for (const [who, by] of [
      ['player', jaina],
      ['DM', page],
    ] as const) {
      await say(page, { type: 'startCombat' });
      expect((await say(by, attack)).error, `${who}: the first attack`).toBe('');
      expect((await say(by, spell)).error, `${who}: a spell between the attacks`).toMatch(/akció/i);
      expect((await say(by, attack)).error, `${who}: the Extra Attack`).toBe('');
      expect((await say(by, attack)).error, `${who}: a third attack`).toMatch(/akció/i);
      expect((await say(by, spell)).error, `${who}: a spell after them`).toMatch(/akció/i);
      await say(page, { type: 'endCombat' });
      await say(page, { type: 'updateToken', id: hero.id, patch: { initiative: 40 } });
    }

    // #10: the enemy selected by the player: the bar stays their own hero's, and nothing of what the enemy can do is sent to them
    // (a player sees an enemy's initials on the map, not its name)
    await jaina.locator('g.token', { hasText: /^FO/ }).locator('circle.body').click({ force: true });
    const looked = jaina.getByRole('region', { name: 'Kijelölt lény' });
    await expect(looked.getByRole('heading', { name: /Foreman/ })).toBeVisible();
    await expect(looked.locator('.hp-bar')).toHaveText('Talpon'); // how it is, not its numbers
    await expect(jaina.locator('.action-owner')).toHaveText(/Lyra|Mirel/);
    await expect(jaina.locator('.action-slot', { hasText: 'Greatclub' })).toHaveCount(0);
    await expect(jaina.locator('.monster-panel')).toHaveCount(0);
    if (process.env.SHOT) await jaina.screenshot({ path: `${process.env.SHOT}/enemy.png` });
    const seen = (await say(jaina)).tokens.find((t) => t.id === ogre.id)!;
    for (const key of ['hp', 'maxHp', 'ac', 'features', 'abilities', 'slotsMax', 'hitOptions', 'attacksLeft']) expect(seen[key], key).toBeUndefined();
  } finally {
    // the other tests get the table back as it was
    await say(page, { type: 'endCombat' });
    if (heroId) await say(page, { type: 'removeToken', id: heroId });
    if (was) await say(page, { type: 'moveToken', id: was.id, q: was.q, r: was.r });
    await jaina.context().close();
  }
});
