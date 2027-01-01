// From a prepared scene to the fight: a village is built, started for the players in the dark, and the DM presses the fight button at once.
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

test('a village scene: its foes are townsfolk, nothing is missing when it starts, the fight rolls for those who have not', async ({ page, browser }) => {
  // the browser's question about notifications, not answered yet (a headless one says no by itself)
  await page.addInitScript(() => {
    let answer = 'default';
    Object.defineProperty(Notification, 'permission', { get: () => answer });
    Notification.requestPermission = () => Promise.resolve((answer = 'granted') as NotificationPermission);
  });
  const missing: string[] = [];
  const watch = (who: string, p: Page) => p.on('response', (r) => r.status() === 404 && missing.push(`${who}: ${r.url().split('?')[0]}`));
  watch('DM', page);
  const questions: string[] = [];
  let answer = true;
  page.on('dialog', (d) => {
    questions.push(d.message());
    void (answer ? d.accept() : d.dismiss());
  });

  await login(page, DEMO_DM, env().demoPassword);
  const { code } = await post(page, '/api/rooms', { name: 'Harckezdés-próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  const player = await otherPerson(browser);
  watch('player', player);
  await login(player, 'Jaina_P', env().demoPassword);
  const { playerId } = await post(player, `/api/rooms/${code}/join`);
  await tell(page, () => [{ type: 'addToken', token: { name: 'Hős', kind: 'pc', ownerId: playerId, q: 2, r: 5 } }]);
  await player.goto(`/#${code}`);
  await player.reload();
  await expect(player.locator('g.token')).toHaveCount(1);

  // a meadow with a village on it, built on the scene's own table
  await dmMode(page, 'Jelenetek');
  await command(page, 'Kaland');
  await page.getByRole('button', { name: '+ Új jelenet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Új jelenet' });
  await dialog.getByLabel('A jelenet neve').fill('Falu');
  await dialog.locator('.place-details select').first().selectOption('meadow');
  await dialog.getByLabel('Méret').selectOption('big');
  await dialog.getByRole('button', { name: 'Létrehozás és építés' }).click();
  await expect(page.locator('.builder-note')).toContainText('A pálya kész', { timeout: 45_000 });
  await dmMode(page, 'Jelenet');
  await command(page, 'Kép és rács');
  const panel = page.locator('.map-generator:visible');
  const canvas = panel.locator('.area-canvas');
  await panel.getByText(/Települések, utak/).click();
  await panel.getByRole('button', { name: /Falu/ }).first().click();
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
  await panel.getByRole('button', { name: 'Új terep + háttér' }).click();
  await expect(panel).toContainText('Új terep és háttér kész', { timeout: 30_000 });
  await dmMode(page, 'Köd');
  await command(page, 'Sötét');
  await page.getByRole('button', { name: 'Kész, vissza a kalandhoz' }).click();
  await page.getByRole('button', { name: 'Jelenet indítása' }).click();
  await page.getByRole('button', { name: '✕ Bezár' }).click();
  await expect(page.locator('.map-hud')).toContainText('sötét');
  await expect(player.locator('.map-hud')).toContainText('sötét');
  await page.screenshot({ path: test.info().outputPath('falu-sotetben.png') });

  await dmMode(page, 'Lények');
  await command(page, 'Ajánlás');
  const ideas = page.getByRole('dialog', { name: 'Ellenfél-ajánló' });
  await expect(ideas.getByLabel('Milyen tájon')).toHaveValue('town');
  await ideas.getByRole('button', { name: 'Bezár' }).click();

  // the question about notifications waits in the menu, not over the windows
  const ask = page.getByRole('button', { name: 'Értesítés kérése' });
  await expect(ask).toHaveCount(0);
  await page.getByRole('button', { name: 'Menü' }).click();
  await page.screenshot({ path: test.info().outputPath('menu.png') });
  await ask.click();
  await expect(ask).toHaveCount(0);
  await page.keyboard.press('Escape');

  // nobody has rolled yet
  const start = page.locator('.stage-fight').getByRole('button', { name: 'Harc indítása' });
  questions.length = 0;
  answer = false;
  await start.click();
  expect(questions).toEqual([expect.stringContaining('Még senkinek nincs kezdeményezése')]);
  await expect(start).toBeVisible();
  answer = true;
  await start.click();
  await expect(page.locator('.stage-fight').getByRole('button', { name: 'Következő' })).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0);
  await player.waitForTimeout(500);
  expect(missing).toEqual([]);
  await player.context().close();
});
