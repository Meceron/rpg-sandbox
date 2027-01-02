// The isometric view of a generated map: switched on beside the top-down one, seen from four sides; the game's own map comes back unharmed.
import { expect, test } from '@playwright/test';
import { DEMO_DM, command, env, login, otherPerson, post, villageTable } from './helpers';

// without a graphics card every frame takes long: no turning there, and more time
test.use({ baseURL: process.env.HEXA_BASE, contextOptions: { reducedMotion: 'reduce' } });
test.setTimeout(150_000);

test('a generated village in the isometric view, from four sides, for the DM and for a player', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, DEMO_DM, env().demoPassword);
  const code = await villageTable(page, 'Izometrikus próba');
  const toIso = page.getByRole('button', { name: 'Izometrikus nézet' });
  await toIso.click();
  const iso = page.locator('.iso-map[data-ready]');
  await expect(iso).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('svg.map')).toHaveCount(0);
  const seen = new Set<string>();
  for (const from of ['délnyugat', 'délkelet', 'északkelet', 'északnyugat']) {
    const button = page.getByRole('button', { name: `Nézet ${from} felől` });
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(800);
    seen.add((await iso.locator('.iso-view').screenshot({ path: test.info().outputPath(`${from}.png`) })).toString('base64'));
  }
  expect(seen.size).toBe(4);

  // painting is done from above; after that the isometric view is back
  const wall = () => command(page, 'Fal');
  await wall();
  await expect(page.locator('svg.map')).toBeVisible();
  await wall();
  await expect(iso).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Felülnézet' }).click();
  await expect(page.locator('svg.map')).toBeVisible();
  expect(errors).toEqual([]);

  // a browser without 3D drawing says so, and the way back is there
  await page.evaluate(() => {
    const real = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      return String(a[0]).startsWith('webgl') ? null : real.apply(this, a);
    } as never;
  });
  await toIso.click();
  await expect(page.locator('.iso-note')).toContainText('WebGL');
  await page.getByRole('button', { name: 'Felülnézet' }).click();
  await expect(page.locator('svg.map')).toBeVisible();

  // a player's: with the fog, at their hero
  const player = await otherPerson(browser);
  await login(player, 'Jaina_P', env().demoPassword);
  await post(player, `/api/rooms/${code}/join`);
  await player.goto(`/#${code}`);
  await player.reload();
  await expect(player.locator('svg.map')).toBeVisible();
  await player.getByRole('button', { name: 'Izometrikus nézet' }).click();
  await expect(player.locator('.iso-map[data-ready]')).toBeVisible({ timeout: 60_000 });
  await player.waitForTimeout(2000);
  await player.screenshot({ path: test.info().outputPath('jatekos.png') });
  await player.context().close();
});
