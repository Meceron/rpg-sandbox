import { expect, test } from '@playwright/test';
import { login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the world editor puts a world together from books; the character form then offers that world', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByTitle(/Melyik világot szerkeszted/).selectOption('sandbox');
  await page.getByRole('button', { name: '📚 Szabályok' }).click();
  const tab = page.locator('.world-rules');
  await expect(tab.getByRole('heading', { name: /Üres homokozó: szabálykönyvek/ })).toBeVisible();
  await expect(tab.getByText('Nincs saját lista')).toBeVisible();

  // two books, the second ticked is below: it wins a name both have
  await tab.getByRole('checkbox', { name: /World of Warcraft/ }).click();
  await tab.getByRole('checkbox', { name: /Player's Handbook \(2024\)/ }).click();
  await expect(tab.getByRole('heading', { name: 'A világ könyvei (2)' })).toBeVisible();
  await tab.getByRole('button', { name: 'Mentés' }).click();
  await expect(tab.getByText(/Elmentve/)).toBeVisible();

  // kept after a reload
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByTitle(/Melyik világot szerkeszted/).selectOption('sandbox');
  await page.getByRole('button', { name: '📚 Szabályok' }).click();
  await expect(tab.getByRole('heading', { name: 'A világ könyvei (2)' })).toBeVisible();

  // back to how it was, so the other tests find the world untouched
  await tab.getByRole('button', { name: 'Alaphelyzet' }).click();
  await expect(tab.getByText('Nincs saját lista')).toBeVisible();
  await page.getByRole('button', { name: 'Bezár ✕' }).click();

  // a new character: the world is chosen with the rulebook
  await page.getByRole('button', { name: /Karakterek kezelése/ }).click();
  await page
    .getByRole('button', { name: /Új karakter/ })
    .first()
    .click();
  await page.locator('.char-editor').getByLabel('Szabálykönyv').selectOption('dnd5e');
  await expect(page.locator('.char-editor').getByLabel('Világ')).toBeVisible();
});
