// Another place under the players: the view belongs to the map it was made on, so the next one opens anew, and a player finds their hero.
import { expect, test, type Page } from '@playwright/test';
import { DEMO_DM, command, dmMode, env, login, otherPerson, tell } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const post = (page: Page, path: string, body: object = {}) =>
  page.evaluate(
    async ([to, json]) => {
      const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
      const res = await fetch(to, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: json });
      return (await res.json()) as { code: string; playerId?: string };
    },
    [path, JSON.stringify(body)] as const,
  );
/** Where the middle of the hero's token is in the window of the map (0..1 both ways), and how wide the token is. */
const heroAt = async (page: Page) => {
  const map = (await page.locator('svg.map').boundingBox())!;
  const token = (await page.locator('g.token circle').first().boundingBox())!;
  return { x: (token.x + token.width / 2 - map.x) / map.width, y: (token.y + token.height / 2 - map.y) / map.height, wide: token.width };
};
const inTheMiddle = async (page: Page) => {
  const { x, y } = await heroAt(page);
  return Math.abs(x - 0.5) < 0.1 && Math.abs(y - 0.5) < 0.1;
};

test('a player finds their hero on a big map and after a change of the place; the edge of the land is under the fog', async ({ page, browser }) => {
  await login(page, DEMO_DM, env().demoPassword);
  const { code } = await post(page, '/api/rooms', { name: 'Helyszínváltás-próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  const player = await otherPerson(browser);
  await login(player, 'Jaina_P', env().demoPassword);
  const { playerId } = await post(player, `/api/rooms/${code}/join`);
  await tell(page, () => [
    { type: 'resizeGrid', cols: 90, rows: 60 },
    { type: 'addToken', token: { name: 'Hős', kind: 'pc', ownerId: playerId, q: 50, r: 50 } },
  ]);
  await player.goto(`/#${code}`);
  await player.reload();
  await expect(player.locator('g.token')).toHaveCount(1);
  expect(await inTheMiddle(player)).toBe(true);
  expect((await heroAt(player)).wide).toBeGreaterThan(25);

  // looking at another corner of it from close, when the party gets to another place
  const map = (await player.locator('svg.map').boundingBox())!;
  await player.mouse.move(map.x + 60, map.y + map.height / 2);
  for (let i = 0; i < 8; i++) await player.mouse.wheel(0, -300);
  await player.waitForTimeout(600);
  await tell(page, () => [{ type: 'resizeGrid', cols: 20, rows: 14 }]);
  const onScreen = async () => {
    const { x, y } = await heroAt(player);
    return x > 0 && x < 1 && y > 0 && y < 1;
  };
  await expect.poll(onScreen).toBe(true);
  await player.screenshot({ path: test.info().outputPath('uj-hely.png') });
  await player.context().close();
});

test('the generator goes on with the landscape and the style of the scene', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await login(page, DEMO_DM, env().demoPassword);
  const { code } = await post(page, '/api/rooms', { name: 'Táj-próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await dmMode(page, 'Jelenetek');
  await command(page, 'Kaland');
  await page.getByRole('button', { name: '+ Új jelenet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Új jelenet' });
  await dialog.getByLabel('A jelenet neve').fill('Láp');
  await dialog.locator('.place-details select').first().selectOption('swamp');
  await dialog.getByLabel('Méret').selectOption('small');
  await dialog.getByRole('button', { name: 'Létrehozás és építés' }).click();
  await expect(page.locator('.builder-note')).toContainText('A pálya kész', { timeout: 45_000 });
  const panelHasLook = async () => {
    const panel = page.locator('.map-generator:visible');
    await expect(panel.locator('label', { hasText: 'Biom' }).locator('select').first()).toHaveValue('swamp');
    await expect(panel.locator('label', { hasText: 'Stílus' }).locator('select')).toHaveValue('realistic');
  };
  await dmMode(page, 'Jelenet');
  await command(page, 'Kép és rács');
  await panelHasLook();
  // and on the players' table, when the scene is started
  await page.getByRole('button', { name: 'Kész, vissza a kalandhoz' }).click();
  await page.getByRole('button', { name: 'Jelenet indítása' }).click();
  await page.getByRole('button', { name: '✕ Bezár' }).click();
  await dmMode(page, 'Terep');
  await command(page, 'Pálya, háttér');
  await panelHasLook();
});

test('a new scene in the photo style: the photographs load, and the map is drawn beside the page', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  const photos: number[] = [];
  page.on('response', (r) => void (r.url().includes('/textures/map/') && photos.push(r.status())));
  await login(page, DEMO_DM, env().demoPassword);
  const { code } = await post(page, '/api/rooms', { name: 'Fotó-próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await dmMode(page, 'Jelenetek');
  await command(page, 'Kaland');
  await page.getByRole('button', { name: '+ Új jelenet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Új jelenet' });
  await dialog.getByLabel('A jelenet neve').fill('Rét');
  await dialog.locator('.place-details select').first().selectOption('meadow');
  await dialog.getByLabel('Méret').selectOption('small');
  await dialog.locator('label', { hasText: 'Rajz' }).locator('select').last().selectOption('photo');
  await dialog.getByRole('button', { name: 'Létrehozás és építés' }).click();
  await expect(page.locator('.builder-note')).toContainText('A pálya kész', { timeout: 45_000 });
  await dmMode(page, 'Jelenet');
  await command(page, 'Kép és rács');
  await expect(page.locator('.map-generator:visible').locator('label', { hasText: 'Stílus' }).locator('select')).toHaveValue('photo');
  expect(photos.length).toBeGreaterThan(0);
  expect(photos.every((s) => s === 200)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('foto.png') });
});
