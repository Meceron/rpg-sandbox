// A new adventure from its places: every one becomes a scene, with its map drawn and its enemies chosen; and the suggested enemies.
import { expect, test } from '@playwright/test';
import { command, dmMode, login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the places of a new adventure become scenes, and enemies are suggested for a scene and for the map', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Új kaland' }).click();
  const dialog = page.getByRole('dialog', { name: 'Új kaland' });
  await dialog.getByLabel('Neve', { exact: true }).fill('Vázlat-próba');
  await dialog.getByLabel('Szabálykönyv').selectOption('dnd5e-wow');
  await dialog.getByLabel('Miről szól?').fill('Eltűnt egy karaván.');
  const place = (n: number) => dialog.getByRole('group', { name: `${n}. helyszín` });
  for (const [i, name] of ['Fogadó', 'Erdei út', 'Barlang'].entries()) {
    await dialog.getByRole('button', { name: '+ Helyszín' }).click();
    await place(i + 1)
      .getByLabel('A helyszín neve')
      .fill(name);
  }
  await place(1).getByLabel('Pálya').selectOption('');
  await place(2).getByLabel('Ellenfelek').selectOption('moderate');
  await place(3).getByLabel('Pálya').selectOption({ index: 4 });
  await expect(dialog.getByText('Hősök száma')).toBeVisible();
  await dialog.getByRole('button', { name: 'Kaland létrehozása' }).click();

  // it opens at its own window, with everything in it
  const list = page.locator('.modal .char-item');
  await expect(list).toHaveCount(4, { timeout: 45_000 });
  await expect(page.locator('.char-editor textarea').first()).toHaveValue('Eltűnt egy karaván.');
  await expect(list.nth(1)).toContainText('Fogadó');
  await expect(list.nth(2)).toContainText(/[1-9]\d* ellenfél/);
  await list.nth(2).click();
  await expect(page.locator('.char-editor')).toContainText('A pályán már ott áll');
  await list.nth(3).click();
  await expect(page.locator('.char-editor')).toContainText('30×20 mező');

  // a suggestion for the scene's list
  await list.nth(1).click();
  await page.getByRole('button', { name: 'Ajánlás' }).click();
  const ideas = page.getByRole('dialog', { name: 'Ellenfél-ajánló' });
  await expect(ideas.locator('.idea-list li').first()).toBeVisible();
  await ideas.getByRole('button', { name: 'A jelenethez' }).first().click();
  await expect(list.nth(1)).toContainText(/[1-9]\d* ellenfél/);

  // and one onto the map that is being built
  await list.nth(3).click();
  await page.getByRole('button', { name: 'Pálya szerkesztése' }).click();
  await dmMode(page, 'Lények');
  await command(page, 'Ajánlás');
  await expect(ideas.getByLabel('Milyen tájon')).toHaveValue('desert'); // as the map was drawn
  await ideas.getByRole('button', { name: 'A pályára' }).first().click();
  await expect(page.locator('g.token').first()).toBeVisible();
});
