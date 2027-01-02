// The isometric view of a generated map: switched on beside the top-down one, seen from four sides; the game's own map comes back unharmed.
import { expect, test, type Page } from '@playwright/test';
import { DEMO_DM, command, dmMode, env, login, otherPerson, tell } from './helpers';

// without a graphics card every frame takes long: no turning there, and more time
test.use({ baseURL: process.env.HEXA_BASE, contextOptions: { reducedMotion: 'reduce' } });
test.setTimeout(150_000);

/** Call the server as the person of the page. */
const post = (page: Page, path: string, body: object = {}) =>
  page.evaluate(
    async ([to, json]) => {
      const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
      const res = await fetch(to, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: json });
      return (await res.json()) as { code: string };
    },
    [path, JSON.stringify(body)] as const,
  );

test('a generated village in the isometric view, from four sides, for the DM and for a player', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, DEMO_DM, env().demoPassword);
  const { code } = await post(page, '/api/rooms', { name: 'Izometrikus próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  const toIso = page.getByRole('button', { name: 'Izometrikus nézet' });
  await expect(toIso).toHaveCount(0); // a bare grid has nothing to raise
  await tell(page, () => [{ type: 'resizeGrid', cols: 44, rows: 32 }]);
  page.on('dialog', (d) => void d.accept());
  await dmMode(page, 'Terep');
  await command(page, 'Pálya, háttér');
  const styles = page.locator('.map-generator:visible');
  await styles.locator('summary', { hasText: 'épületek' }).click();
  const placer = page.locator('.area-placer:visible');
  await placer.getByRole('button', { name: /Falu/ }).first().click();
  const canvas = placer.locator('.area-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * 0.5, y: box.height * 0.5 } });
  await expect(placer.locator('.area-list li')).toHaveCount(1);
  await page.getByRole('button', { name: /Új terep \+ háttér/ }).click();
  await expect(styles).toContainText('Új terep és háttér kész', { timeout: 60_000 });

  await page.keyboard.press('Escape');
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
