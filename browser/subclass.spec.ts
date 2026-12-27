// A hero's own aimed abilities: a Dragonborn's breath and a monk's Shadow Step are started from the feature list, aimed on the map and used.
import { expect, test } from '@playwright/test';
import { ADVENTURE, command, env, login, openAdventure, tell } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const HERO = 'Zara Tűzlehelet';

test('a dragonborn monk aims a breath and a teleport from the feature list', async ({ page }) => {
  // the 3D engine never finishes a throw in a headless browser: without it the throw is a plain random one
  await page.route(/\/assets\/dice-box\.es-[^/]*\.js$/, (route) => route.abort());
  await login(page, 'Jaina_P', env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const id = await page.evaluate(async (name) => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const res = await fetch('/api/characters', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rulesetId: 'dnd5e-wow',
        character: {
          name,
          classId: 'monk',
          raceId: 'dragonborn',
          level: 6,
          abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 14, cha: 10 },
          options: { 'draconic ancestry': 'ancestry-red' },
        },
      }),
    });
    return ((await res.json()) as { id: string }).id;
  }, HERO);
  await tell(page, () => [
    { type: 'attachCharacter', characterId: id },
    { type: 'spawnCharacter', id },
  ]);
  const mine = page.locator('g.token', { hasText: 'ZA' });
  await mine.locator('circle.body').click({ force: true });

  // the feature leads to the spell panel; a click on the map says where
  const spells = page.locator('section.spell-panel');
  const features = page.locator('.feature-panel');
  await command(page, 'Képesség');
  const step = features.locator('details', { hasText: 'Shadow Step' });
  await step.locator('summary').click();
  await step.getByRole('button', { name: '🎯 Shadow Step' }).click();
  await expect(spells.getByText('Kattints a térképen a helyre (jobb klikk: újra).')).toBeVisible();
  await expect(page.getByText(/Shadow Step: kattints a térképen a helyre/).first()).toBeVisible(); // the panel has taken the request over
  const was = (await mine.locator('circle.body').boundingBox())!;
  const near = { x: was.x + was.width * 2.5, y: was.y + was.height / 2 };
  await page.mouse.click(near.x, near.y);
  await expect(spells.getByText(/Hely kijelölve/)).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/step.png` });
  await spells.getByRole('button', { name: '⭐ Használom' }).click();
  await expect(page.locator('.log-line', { hasText: /Zara Tűzlehelet teleportál \(Shadow Step\)/ }).first()).toBeVisible();
  // it is used: the next click on the map is a click again, not the aim of a second one
  await expect(spells.getByText('Kattints a térképen a helyre (jobb klikk: újra).')).toHaveCount(0);

  await command(page, 'Képesség');
  const breath = features.locator('details', { hasText: 'Breath Weapon' });
  await breath.locator('summary').click();
  await breath.getByRole('button', { name: '🎯 Breath Weapon (kúp)' }).click();
  await expect(spells.getByText(/15 láb/).first()).toBeVisible();
  await expect(page.getByText(/Breath Weapon \(kúp\): kattints a térképen a területre/).first()).toBeVisible();
  const now = (await mine.locator('circle.body').boundingBox())!;
  await page.mouse.click(now.x + now.width * 2, now.y + now.height / 2);
  await expect(spells.getByRole('button', { name: '↺ Újracélzás' })).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/breath.png` });
  await spells.getByRole('button', { name: '⭐ Használom' }).click();
  await expect(page.locator('.log-line', { hasText: /Zara Tűzlehelet.*Breath Weapon \(kúp\)/ }).first()).toBeVisible({ timeout: 30_000 });

  // a player may bring three characters into an adventure: the next tests need the place
  await tell(page, () => [{ type: 'detachCharacter', characterId: id }]);
  await expect(mine).toHaveCount(0);
});
