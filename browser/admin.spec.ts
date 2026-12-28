import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { env, login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the admin installs a world and a rules zip from the browser', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();

  // the zips: the file chooser installs at once
  await page.getByRole('button', { name: 'Csomagok', exact: true }).click();
  const chooser = page.locator('.panel', { hasText: 'Csomag telepítése' }).locator('input[type=file]');
  await chooser.setInputFiles(path.join(env().zips, 'browser-world.zip'));
  await expect(page.getByText(/Telepítve: Böngésző-világ/)).toBeVisible();
  await chooser.setInputFiles(path.join(env().zips, 'browser-rules.zip'));
  await expect(page.getByText(/Telepítve: Böngésző-szabályok/)).toBeVisible();
  // several at once: the installed ones are updated, a broken file gets its own line and stops nothing
  const zip = (name: string) => ({ name, mimeType: 'application/zip', buffer: readFileSync(path.join(env().zips, name)) });
  await chooser.setInputFiles([
    zip('browser-world.zip'),
    { name: 'rossz.zip', mimeType: 'application/zip', buffer: Buffer.from('nem zip') },
    zip('browser-rules.zip'),
  ]);
  await expect(page.getByText('2 / 3 csomag rendben.')).toBeVisible();
  const lines = page.locator('.pack-results li');
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(0)).toContainText('Frissítve: Böngésző-világ');
  await expect(lines.nth(1)).toContainText('❌ rossz.zip');
  await expect(lines.nth(2)).toContainText('Frissítve: Böngésző-szabályok');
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
  await page.getByRole('button', { name: 'Új kaland' }).click();
  // the preset of the 5e rules offers the worlds of the installed zip next to the old ones
  const select = page.getByLabel('Világ');
  await expect(select).toBeVisible();
  await expect(select.locator('option', { hasText: 'Böngésző-világ' })).toHaveCount(1);
});
