import { expect, test } from '@playwright/test';
import { ADVENTURE, DEMO_DM, env, login, openAdventure, otherPerson, party } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const NPC = 'Garrick Segéd';

test('the DM brings a character of their own as a support NPC: it is on the party cards, the players cannot open its sheet', async ({ browser }) => {
  const dm = await otherPerson(browser);
  const jaina = await otherPerson(browser);
  try {
    await login(dm, DEMO_DM, env().demoPassword);
    await openAdventure(dm, ADVENTURE);
    const tokens = await dm.locator('g.token').count();
    // a character of the DM's own account (made in the library; here over the API, the wizard has its own test)
    const id = await dm.evaluate(async (name) => {
      const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
      const res = await fetch('/api/characters', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ rulesetId: 'dnd5e-wow', character: { name, classId: 'fighter', raceId: 'human', level: 1 } }),
      });
      return ((await res.json()) as { id: string }).id;
    }, NPC);
    try {
      await dm.getByRole('button', { name: /Karakterlap/ }).click();
      const modal = dm.locator('.modal');
      await expect(modal.getByRole('heading', { name: 'Behozható karaktereid (segéd-NPC)' })).toBeVisible();
      await modal.getByRole('button', { name: new RegExp(`\\+ ${NPC}`) }).click();
      await expect(modal.locator('.char-item', { hasText: NPC })).toContainText('DM-karakter');
      await modal.locator('.char-item', { hasText: NPC }).click();
      await modal.getByRole('button', { name: '🎯 Token a pályára' }).click();
      await modal.getByRole('button', { name: '✕ Bezár' }).click();

      // the DM has its party card and its token; it is the DM's to move
      await expect(party(dm, NPC)).toBeVisible();
      await expect(dm.locator('g.token')).toHaveCount(tokens + 1);

      // a player sees the card (marked) and the token, and no sheet of it
      await login(jaina, 'Jaina_P', env().demoPassword);
      await openAdventure(jaina, ADVENTURE);
      await expect(jaina.locator('g.token')).toHaveCount(tokens + 1);
      await jaina.getByRole('button', { name: /Karakterlap/ }).click();
      await expect(jaina.locator('.modal .party-mini.npc', { hasText: NPC })).toContainText('DM-karakter');
      await expect(jaina.locator('.modal .char-item', { hasText: NPC }), 'no sheet of it for a player').toHaveCount(0);
      await jaina.getByRole('button', { name: '✕ Bezár' }).click();

      // taken out again
      await dm.getByRole('button', { name: /Karakterlap/ }).click();
      await dm.locator('.modal .char-item', { hasText: NPC }).click();
      dm.once('dialog', (d) => void d.accept());
      await dm.locator('.modal').getByRole('button', { name: 'Kivétel a kalandból' }).click();
      await dm.locator('.modal').getByRole('button', { name: '✕ Bezár' }).click();
      await expect(party(dm, NPC)).toHaveCount(0);
    } finally {
      await dm.evaluate(async (cid) => {
        const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
        await fetch(`/api/characters/${cid}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      }, id);
    }
  } finally {
    await dm.context().close();
    await jaina.context().close();
  }
});
