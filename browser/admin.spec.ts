import path from 'node:path';
import { expect, test } from '@playwright/test';
import { env, login, otherPerson, uniqueName } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the admin installs a world and a rules zip from the browser, gives a role, resets a password and sees the backup button', async ({ page, browser }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();

  // the zips: the file chooser installs at once
  await page.getByRole('button', { name: '📦 Csomagok' }).click();
  const chooser = page.locator('.panel', { hasText: 'Csomag telepítése' }).locator('input[type=file]');
  await chooser.setInputFiles(path.join(env().zips, 'browser-world.zip'));
  await expect(page.getByText(/Telepítve: Böngésző-világ/)).toBeVisible();
  await chooser.setInputFiles(path.join(env().zips, 'browser-rules.zip'));
  await expect(page.getByText(/Telepítve: Böngésző-szabályok/)).toBeVisible();
  const installed = page.locator('.panel', { hasText: 'Telepített csomagok' });
  await expect(installed.getByText('Böngésző-világ')).toBeVisible();
  await expect(installed.getByText('Böngésző-szabályok')).toBeVisible();

  // the users: everybody is listed with their roles; the admin is told apart
  await page.getByRole('button', { name: '👥 Felhasználók' }).click();
  const row = (name: string) => page.locator('tr', { hasText: name });
  await expect(row('Jaina_P')).toBeVisible();
  await expect(row(ADMIN)).toContainText('(te)');
  await expect(page.getByRole('button', { name: /Adatbázis-mentés letöltése/ })).toBeVisible();

  // a role: a world editor right for a player, at once (the box stays ticked after the server answered)
  const editorBox = row('Selene_P').getByRole('checkbox').first();
  await editorBox.click(); // (check() would insist on the state changing at once: the box follows the server's answer)
  await expect(editorBox).toBeChecked();
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '👥 Felhasználók' }).click();
  await expect(row('Selene_P').getByRole('checkbox').first()).toBeChecked();

  // a password reset: a new one is shown once, and works for that player (and the old one does not)
  page.on('dialog', (d) => void d.accept());
  await row('Valeera_P').getByRole('button', { name: '🔑' }).click();
  const shown = await page.locator('p.notice code').innerText();
  expect(shown).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
  const valeera = await otherPerson(browser);
  try {
    await login(valeera, 'Valeera_P', shown);
    const old = await otherPerson(browser);
    await old.goto('/');
    await old.getByLabel('Felhasználónév').fill('Valeera_P');
    await old.getByLabel('Jelszó', { exact: true }).fill(env().demoPassword);
    await old.locator('form').getByRole('button', { name: 'Belépés' }).click();
    await expect(old.getByText('Hibás felhasználónév vagy jelszó.')).toBeVisible();
    await old.context().close();
  } finally {
    await valeera.context().close();
  }

  // a throw-away account is deleted from the list
  const guest = uniqueName('Vendeg');
  const reg = await fetch(`${env().base}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: guest, password: 'Guest-passw0rd-1' }),
  });
  expect(reg.status).toBe(200);
  await page.reload(); // the list is read again
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '👥 Felhasználók' }).click();
  await expect(row(guest)).toBeVisible();
  await row(guest).getByRole('button', { name: '🗑' }).click();
  await expect(row(guest)).toHaveCount(0);
});

test('an installed zip world is offered when a new adventure is made, and a player without a role has no editor button', async ({ page }) => {
  await login(page, 'Thrall_P', env().demoPassword);
  await expect(page.getByRole('button', { name: /Világszerkesztő/ })).toHaveCount(0);
  // the preset of the 5e rules offers the worlds of the installed zip next to the old ones
  const select = page.getByLabel('Világ');
  await expect(select).toBeVisible();
  await expect(select.locator('option', { hasText: 'Böngésző-világ' })).toHaveCount(1);
});
