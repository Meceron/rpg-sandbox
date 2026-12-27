import { expect, test } from '@playwright/test';
import { accountMenu, env, login, otherPerson, uniqueName } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the admin manages the users on their own page: creates an account, gives a role, resets a password, deletes an account', async ({ page, browser }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await accountMenu(page);
  await page.getByRole('button', { name: 'Felhasználók' }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole('heading', { name: 'Felhasználók' })).toBeVisible();
  const row = (name: string) => page.locator('tr', { hasText: name });
  await expect(row('Jaina_P')).toBeVisible();
  await expect(row(ADMIN)).toContainText('(te)');
  await expect(row(ADMIN).getByRole('button', { name: '🗑' }), 'no delete button for oneself').toHaveCount(0);
  await expect(page.getByRole('button', { name: /Adatbázis-mentés letöltése/ })).toBeVisible();

  // a new account: a generated password (shown once), an e-mail address and the world editor role
  const name = uniqueName('Uj');
  await page.getByLabel('Felhasználónév').fill(name);
  await page.getByLabel(/E-mail cím/).fill('uj@pelda.hu');
  await page.getByLabel('🌍 Világszerkesztő', { exact: true }).check();
  await page.getByRole('button', { name: 'Fiók létrehozása' }).click();
  await expect(row(name)).toContainText('uj@pelda.hu');
  const generated = await page.locator('p.notice code').innerText();
  expect(generated).toMatch(/^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
  await expect(page.getByLabel('Felhasználónév')).toHaveValue(''); // the form is empty again

  // the new person signs in with it, and has the role
  const guest = await otherPerson(browser);
  try {
    await login(guest, name, generated);
    await expect(guest.getByRole('button', { name: /Világszerkesztő/ })).toBeVisible();
    await accountMenu(guest);
    await expect(guest.getByRole('button', { name: 'Fiók adatai' })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Felhasználók' }), 'a world editor is no admin').toHaveCount(0);
  } finally {
    await guest.context().close();
  }

  // the form refuses a taken name with the server's own words, and keeps what was typed
  await page.getByLabel('Felhasználónév').fill(name.toLowerCase());
  await page.getByRole('button', { name: 'Fiók létrehozása' }).click();
  await expect(page.getByText('Ez a felhasználónév már foglalt.')).toBeVisible();

  // a role for another player, kept after a reload (the box follows the server's answer: click(), not check())
  const box = row('Selene_P').getByRole('checkbox', { name: /Világszerkesztő/ });
  await box.click();
  await expect(box).toBeChecked();
  await page.reload();
  await expect(row('Selene_P').getByRole('checkbox', { name: /Világszerkesztő/ })).toBeChecked();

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

  // the account made above is deleted from the list, and cannot sign in any more
  await row(name).getByRole('button', { name: '🗑' }).click();
  await expect(row(name)).toHaveCount(0);
  const gone = await otherPerson(browser);
  try {
    await gone.goto('/');
    await gone.getByLabel('Felhasználónév').fill(name);
    await gone.getByLabel('Jelszó', { exact: true }).fill(generated);
    await gone.locator('form').getByRole('button', { name: 'Belépés' }).click();
    await expect(gone.getByText('Hibás felhasználónév vagy jelszó.')).toBeVisible();
  } finally {
    await gone.context().close();
  }
});

test('the page is for admins: a player has no button to it and is told so when going there; nobody signed out gets the sign-in form', async ({
  page,
  browser,
}) => {
  await login(page, 'Thrall_P', env().demoPassword);
  await accountMenu(page);
  await expect(page.getByRole('button', { name: 'Fiók adatai' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Felhasználók' })).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByText('Ehhez admin jog kell.')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(0); // no list
  // and the form cannot make an account either: the server refuses it
  const attempt = uniqueName('Hack');
  await page.getByLabel('Felhasználónév').fill(attempt);
  await page.getByRole('button', { name: 'Fiók létrehozása' }).click();
  await expect(page.getByText('Ehhez admin jog kell.')).toBeVisible();
  const adminLogin = await fetch(`${env().base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: ADMIN, password: ADMIN_PASSWORD }),
  });
  const { token } = (await adminLogin.json()) as { token: string };
  const list = await fetch(`${env().base}/api/admin/users`, { headers: { Authorization: `Bearer ${token}` } });
  const names = ((await list.json()) as { users: { username: string }[] }).users.map((u) => u.username);
  expect(names, 'no account was made by the refused form').not.toContain(attempt);

  const anon = await otherPerson(browser);
  try {
    await anon.goto('/admin/users');
    await expect(anon.getByRole('button', { name: 'Regisztráció' })).toBeVisible();
    await expect(anon.getByText('Ehhez admin jog kell.')).toHaveCount(0);
  } finally {
    await anon.context().close();
  }
});
