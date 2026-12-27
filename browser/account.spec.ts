import { expect, test } from '@playwright/test';
import { accountMenu, adventureRow, env, login, register, uniqueName } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('a new player: registers, starts an adventure, saves an e-mail, changes the password, signs in again and deletes the account', async ({ page }) => {
  const name = uniqueName('Ui');
  const first = 'Ui-passw0rd-one';
  const second = 'Ui-passw0rd-two';

  await register(page, name, first);
  await expect(page.getByRole('button', { name: `${name} fiókja` })).toBeVisible();

  // an adventure: creating it opens it (the DM's own table)
  await page.getByRole('button', { name: 'Új kaland' }).click();
  await page.getByPlaceholder('Pl. Elwynn erdő').fill('Első kaland');
  await page.getByRole('button', { name: 'Kaland létrehozása' }).click();
  await page.getByRole('button', { name: 'Menü' }).click();
  await expect(page.getByRole('button', { name: /Meghívó link/ })).toBeVisible();
  await page.goto('/');
  await expect(adventureRow(page, 'Első kaland')).toBeVisible();

  // the account window: an e-mail address (kept after a reload), a refused one
  await accountMenu(page);
  await page.getByRole('button', { name: 'Fiók adatai' }).click();
  const email = page.getByLabel('E-mail cím');
  await email.fill('nem-cim');
  await page.locator('.modal').getByRole('button', { name: 'Mentés' }).click();
  await expect(page.getByText(/nem tűnik érvényes e-mail/)).toBeVisible();
  await email.fill('ui@pelda.hu');
  await page.locator('.modal').getByRole('button', { name: 'Mentés' }).click();
  await expect(page.getByText('Elmentve.')).toBeVisible();
  await page.reload();
  await accountMenu(page);
  await page.getByRole('button', { name: 'Fiók adatai' }).click();
  await expect(page.getByLabel('E-mail cím')).toHaveValue('ui@pelda.hu');

  // the password: a wrong old one is refused with its message (and nobody is signed out), the right one changes it
  await page.getByLabel('Régi jelszó').fill('rossz-jelszo');
  await page.getByLabel('Új jelszó (legalább 8 karakter)').fill(second);
  await page.getByLabel('Új jelszó még egyszer').fill(second);
  await page.getByRole('button', { name: 'Jelszó megváltoztatása' }).click();
  await expect(page.getByText('A régi jelszó hibás.')).toBeVisible();
  await expect(page.getByRole('heading', { name: new RegExp(name) })).toBeVisible();
  await page.getByLabel('Régi jelszó').fill(first);
  await page.getByRole('button', { name: 'Jelszó megváltoztatása' }).click();
  await expect(page.getByText(/A jelszó megváltozott/)).toBeVisible();

  // signing out and in with the new password (the old one no longer works)
  await page.getByRole('button', { name: '✕' }).click();
  await accountMenu(page);
  await page.getByRole('button', { name: 'Kilépés' }).click();
  await page.getByLabel('Felhasználónév').fill(name);
  await page.getByLabel('Jelszó', { exact: true }).fill(first);
  await page.locator('form').getByRole('button', { name: 'Belépés' }).click();
  await expect(page.getByText('Hibás felhasználónév vagy jelszó.')).toBeVisible();
  await login(page, name, second);

  // deleting the account: refused while the adventure exists, then allowed
  page.on('dialog', (d) => void d.accept());
  await accountMenu(page);
  await page.getByRole('button', { name: 'Fiók adatai' }).click();
  await page.getByRole('button', { name: 'Fiók törlése…' }).click();
  await page.getByLabel('Jelszavad').fill(second);
  await page.getByLabel(/Írd be a felhasználóneved/).fill(name);
  await page.getByRole('button', { name: 'Végleg törlöm a fiókom' }).click();
  await expect(page.getByText(/még 1 kaland DM-je/)).toBeVisible();
  await page.getByRole('button', { name: '✕' }).click();
  await adventureRow(page, 'Első kaland').getByRole('button', { name: 'Kaland törlése' }).click();
  await expect(adventureRow(page, 'Első kaland')).toHaveCount(0);
  await accountMenu(page);
  await page.getByRole('button', { name: 'Fiók adatai' }).click();
  await page.getByRole('button', { name: 'Fiók törlése…' }).click();
  await page.getByLabel('Jelszavad').fill(second);
  await page.getByLabel(/Írd be a felhasználóneved/).fill(name);
  await page.getByRole('button', { name: 'Végleg törlöm a fiókom' }).click();
  await expect(page.getByRole('button', { name: 'Regisztráció' })).toBeVisible(); // back at the sign-in screen

  // the account is gone
  await page.getByLabel('Felhasználónév').fill(name);
  await page.getByLabel('Jelszó', { exact: true }).fill(second);
  await page.locator('form').getByRole('button', { name: 'Belépés' }).click();
  await expect(page.getByText('Hibás felhasználónév vagy jelszó.')).toBeVisible();
  expect(env().base).toContain('http');
});
