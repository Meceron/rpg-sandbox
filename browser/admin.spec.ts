import path from 'node:path';
import { expect, test } from '@playwright/test';
import { env, login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the admin installs a world and a rules zip from the browser', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();

  // the zips: the file chooser installs at once
  await page.getByRole('button', { name: '📦 Csomagok' }).click();
  const chooser = page.locator('.panel', { hasText: 'Csomag telepítése' }).locator('input[type=file]');
  await chooser.setInputFiles(path.join(env().zips, 'browser-world.zip'));
  await expect(page.getByText(/Telepítve: Böngésző-világ/)).toBeVisible();
  await chooser.setInputFiles(path.join(env().zips, 'browser-rules.zip'));
  await expect(page.getByText(/Telepítve: Böngésző-szabályok/)).toBeVisible();
  // each kind has a tab of its own
  const installed = page.locator('.panel', { hasText: 'Telepített csomagok' });
  await expect(installed.getByText('Böngésző-szabályok')).toBeVisible();
  await expect(installed.getByText('Böngésző-világ')).toHaveCount(0);
  await page.getByRole('tab', { name: '🌍 Világok' }).click();
  await expect(installed.getByText('Böngésző-világ')).toBeVisible();
  await page.getByRole('tab', { name: '🎨 Témák' }).click();
  await expect(page.getByRole('heading', { name: '🎨 Téma-képek' })).toBeVisible();
});

test('an installed zip world is offered when a new adventure is made, and a player without a role has no editor button', async ({ page }) => {
  await login(page, 'Thrall_P', env().demoPassword);
  await expect(page.getByRole('button', { name: /Világszerkesztő/ })).toHaveCount(0);
  // the preset of the 5e rules offers the worlds of the installed zip next to the old ones
  const select = page.getByLabel('Világ');
  await expect(select).toBeVisible();
  await expect(select.locator('option', { hasText: 'Böngésző-világ' })).toHaveCount(1);
});
