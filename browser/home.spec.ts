// The home page as a character select: the hero and the adventure bring each other, the sheet opens on the chosen hero, the key admits.
import { expect, test } from '@playwright/test';
import { ADVENTURE, adventureRow, env, login, register, uniqueName } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('a player picks a hero: they stand in the middle, their sheet opens, and the button enters the adventure', async ({ page }) => {
  await login(page, 'Jaina_P', env().demoPassword);
  const stage = page.getByRole('main', { name: 'Kiválasztva' });
  await expect(stage.getByRole('heading', { name: 'Lyra Napfény' })).toBeVisible(); // the adventure brought her hero
  await expect(adventureRow(page, ADVENTURE).locator('.home-pick')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Karakterlap' }).click();
  await expect(page.locator('.char-item.sel')).toContainText('Lyra Napfény');
  await page.getByRole('button', { name: '✕ Bezár' }).click();
  await stage.getByRole('button', { name: 'Belépés a kalandba' }).click();
  await expect(page.locator('svg.map')).toBeVisible();
});

test('a new player: a wrong key is told on the page, the right one opens the adventure; everything fits in a small window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await register(page, uniqueName('Kulcs'), 'Kulcs-passw0rd-1');
  await expect(page.getByText('Még nincs kalandod.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Belépés a kalandba' })).toHaveCount(0);
  for (const name of ['Új kaland', 'Csatlakozom', 'Új karakter']) await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  const key = page.getByLabel('A DM-től kapott kulcs');
  await key.fill('NINCSILY');
  await page.getByRole('button', { name: 'Csatlakozom' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await key.fill(env().inviteKey);
  await page.getByRole('button', { name: 'Csatlakozom' }).click();
  await expect(page.locator('svg.map')).toBeVisible();
  await page.goto('/');
  await expect(adventureRow(page, ADVENTURE)).toBeVisible();
  // leave again: the demo table stays as the other tests know it
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Kilépek a kalandból' }).click();
  await expect(adventureRow(page, ADVENTURE)).toHaveCount(0);
});
