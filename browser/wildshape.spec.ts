import { expect, test } from '@playwright/test';
import { ADVENTURE, command, env, login, openAdventure, tell } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const HERO = 'Borka Bozontos';

test('a druid takes a beast shape from the feature list and turns back', async ({ page }) => {
  await login(page, 'Jaina_P', env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const id = await page.evaluate(async (name) => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const res = await fetch('/api/characters', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rulesetId: 'dnd5e-wow',
        character: { name, classId: 'druid', raceId: 'human', level: 3, abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 10 } },
      }),
    });
    return ((await res.json()) as { id: string }).id;
  }, HERO);
  await tell(page, () => [
    { type: 'attachCharacter', characterId: id },
    { type: 'spawnCharacter', id },
  ]);
  // a hero without a portrait shows two letters of the name on the map, not the name
  const mine = page.locator('g.token', { hasText: 'BO' });
  await mine.locator('circle.body').click({ force: true });

  await command(page, 'Képesség');
  const feature = page.locator('.feature-panel details', { hasText: 'Wild Shape' });
  await feature.locator('summary').click();
  await feature.getByLabel('Melyik alakot veszed fel?').selectOption({ label: 'Dire Rat · CR 1/4 · 11 HP · VÉ 13 · 30 ft.' });
  await feature.getByRole('button', { name: /Átalakulás/ }).click();
  await expect(feature.getByText('Alakban:')).toContainText('Dire Rat');
  await command(page, 'Állapot');
  await expect(page.getByText('Statblokk')).toBeVisible();
  await command(page, 'Képesség');
  await expect(feature.getByRole('button', { name: /Vége/ })).toHaveCount(0); // the form is left with its own button
  await expect(page.getByText('Wild Shape: Dire Rat').first()).toBeVisible();

  await feature.getByRole('button', { name: 'Visszaalakulás' }).click();
  await expect(feature.getByText('Alakban:')).toHaveCount(0);
  await expect(page.getByText('Statblokk')).toHaveCount(0);
});
