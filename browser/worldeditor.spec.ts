// The world editor's maps: a battle map with the DM's own tools (what is prepared there waits for the party), and a free map with its pins.
import { expect, test, type Page } from '@playwright/test';
import { command, dmMode, login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

/** A token of a small map shows the first two letters of its name. */
const mapToken = (page: Page, name: string) => page.locator('g.token', { hasText: name.slice(0, 2).toUpperCase() });

const picture = async (page: Page, color: string) => ({
  name: 'kep.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate((fill) => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [1200, 800];
      const x = c.getContext('2d')!;
      x.fillStyle = fill;
      x.fillRect(0, 0, 1200, 800);
      return c.toDataURL('image/png').split(',')[1]!;
    }, color),
    'base64',
  ),
});

const newMap = async (page: Page, name: string, kind: 'battle' | 'free') => {
  const top = page.getByRole('button', { name: 'Inkább legfelülre' });
  if (await top.isVisible()) await top.click();
  await page.getByPlaceholder('Neve').fill(name);
  await page.locator('.map-new select').selectOption(kind);
  await page.getByRole('button', { name: '+ Térkép' }).click();
  await expect(page.locator('.map-row.sel', { hasText: name })).toBeVisible();
};

const removeMap = async (page: Page, name: string) => {
  await command(page, 'Adatok');
  await page.getByRole('button', { name: 'Térkép törlése' }).click();
  await expect(page.locator('.map-pick', { hasText: name })).toHaveCount(0);
};

const addToken = async (page: Page, name: string) => {
  await page.getByPlaceholder('Név', { exact: true }).fill(name);
  await page.getByRole('button', { name: '+ Hozzáad' }).click();
  await expect(mapToken(page, name)).toBeVisible();
};

test('a battle map gets its picture and a creature with the tools of the DM, a trial fight leaves no trace, and the party finds what was prepared', async ({
  page,
}) => {
  page.on('dialog', (d) => void d.accept());
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await newMap(page, 'Őrtorony', 'battle');
  await expect(page.locator('.stage-hint')).toContainText('még nincs kép');
  await dmMode(page, 'Térkép');
  await command(page, 'Kép és rács');
  await page
    .getByText('Kép feltöltése')
    .locator('input')
    .setInputFiles(await picture(page, '#567'));
  await expect(page.locator('.map-row.sel')).not.toContainText('nincs kép'); // the list hears of it
  await expect(page.locator('.stage-hint')).toBeEmpty();

  await dmMode(page, 'Lények');
  await command(page, 'Új token');
  await addToken(page, 'Strázsa');

  // the trial fight: a newcomer in it is gone when it ends
  await page.getByRole('button', { name: 'Próbaharc' }).click();
  await expect(page.getByRole('status')).toContainText('nem mentődik');
  await addToken(page, 'Vendég');
  await page.getByRole('button', { name: 'Próbaharc vége' }).click();
  await expect(mapToken(page, 'Vendég')).toHaveCount(0);
  await expect(mapToken(page, 'Strázsa')).toBeVisible();

  // left and opened again: it is all there
  await page.getByRole('button', { name: 'Vissza', exact: true }).click();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.locator('.map-pick', { hasText: 'Őrtorony' }).click();
  await expect(mapToken(page, 'Strázsa')).toBeVisible();

  // an adventure's party arrives
  const code = await page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const res = await fetch('/api/rooms', { method: 'POST', headers, body: JSON.stringify({ name: 'Torony-próba', rulesetId: 'dnd5e-wow' }) });
    return ((await res.json()) as { code: string }).code;
  });
  await page.goto(`/#${code}`);
  await page.reload();
  await page.locator('.location-bar select').selectOption({ label: '⬡ Őrtorony' });
  await expect(mapToken(page, 'Strázsa')).toBeVisible();

  await page.goto('/');
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.locator('.map-pick', { hasText: 'Őrtorony' }).click();
  await dmMode(page, 'Térkép');
  await removeMap(page, 'Őrtorony');
});

test('a free map: a pin is put on the picture, named, linked to another map and followed there', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await newMap(page, 'Kikötőváros', 'free');
  await command(page, 'Kép');
  await page
    .getByText('Kép feltöltése')
    .locator('input')
    .setInputFiles(await picture(page, '#385'));
  await command(page, 'Új pin');
  await page.locator('.pin-canvas img').click({ position: { x: 120, y: 90 } });
  await page.getByLabel('Pin neve').fill('Tengeri út');
  await page.getByLabel('Pin neve').press('Tab');
  await page.getByLabel('Ide vezet').selectOption({ label: 'Azeroth' });
  await expect(page.locator('.atlas-pin.linked')).toContainText('Tengeri út');
  await command(page, 'Megnyitás');
  await expect(page.locator('.map-row.sel')).toContainText('Azeroth');

  await page.getByLabel('Térkép keresése').fill('kikötő');
  await expect(page.locator('.map-pick')).toHaveCount(1);
  await page.locator('.map-pick').click();
  await expect(page.locator('.atlas-pin')).toContainText('Tengeri út');
  await removeMap(page, 'Kikötőváros');
});
