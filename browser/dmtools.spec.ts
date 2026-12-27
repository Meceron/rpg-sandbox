// The DM's tools: how hard a fight is, the rules search at the table, races written in the world editor, a new world.
import { expect, test } from '@playwright/test';
import { ADVENTURE, DEMO_DM, command, dmMode, env, login, openAdventure } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the difficulty of a fight: in the bestiary and at a scene, by either edition, without the heroes who are away', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await dmMode(page, 'Lények');
  await command(page, 'Bestiary');
  await page.locator('.char-list .char-item').first().click();
  const meter = page.locator('.encounter-meter');
  await expect(meter.locator('.difficulty')).toBeVisible();
  await meter.getByLabel('Melyik szabály szerint').selectOption('2014');
  await expect(meter).toContainText('halálos');
  await meter.getByLabel('Melyik szabály szerint').selectOption('2024');
  await expect(meter).not.toContainText('halálos');
  // every hero sits out: nobody to measure the fight against
  const on = meter.locator('button.chip.on');
  while (await on.count()) await on.first().click();
  await expect(meter).toContainText('nincs hős');
  await page.getByRole('button', { name: '✕ Bezár' }).click();

  await dmMode(page, 'Jelenetek');
  await command(page, 'Kaland');
  await page
    .locator('.char-list .char-item', { hasText: /[1-9]\d* ellenfél/ })
    .first()
    .click();
  await expect(meter.locator('.difficulty')).toBeVisible();
});

test('the rules search finds a condition by both of its names and opens it', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await page.getByRole('button', { name: 'Szabályok' }).click();
  const box = page.getByLabel('Keresés a szabályokban');
  await box.fill('kabult');
  await expect(page.locator('.rules-search .char-item').first()).toContainText('Kábult');
  await box.fill('prone');
  await expect(page.locator('.rules-search .char-item').first()).toContainText('Földön fekvő');
  await box.press('Enter');
  await expect(page.locator('.rules-search .statblock')).toContainText('Csak kúszhat');
});

test('a new world gets its books, then a race of the editors: the character form offers both; afterwards they are removed', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '+ Új világ' }).click();
  const dialog = page.getByRole('form', { name: 'Új világ' });
  await dialog.getByLabel('A világ neve').fill('Böngésző-földek');
  await dialog.getByRole('button', { name: 'Létrehozás' }).click();
  const books = page.locator('.world-rules');
  await expect(books.getByRole('heading', { name: /Böngésző-földek: szabálykönyvek/ })).toBeVisible();
  await books.getByRole('checkbox', { name: /World of Warcraft/ }).click();
  await books.getByRole('button', { name: 'Mentés' }).click();
  await expect(books.getByText(/Elmentve/)).toBeVisible();

  await page.getByRole('button', { name: '🧬 Faj, háttér, feat' }).click();
  await page.getByRole('button', { name: '+', exact: true }).click();
  const pane = page.locator('.editor-pane');
  await pane.getByLabel('Neve', { exact: true }).fill('Böngésző-ködfi');
  await pane.getByRole('button', { name: '+ hozzáadás' }).click();
  await pane.getByPlaceholder('Neve').fill('Ködjárás');
  await pane.getByRole('button', { name: 'Létrehozás' }).click();
  await expect(page.getByText('Mentve.')).toBeVisible();
  // the two other lists open and make an entry's form
  for (const name of ['Hátterek', 'Feat-ek']) {
    await page.getByRole('tab', { name }).click();
    await page.getByRole('button', { name: '+', exact: true }).click();
    await expect(pane.getByRole('button', { name: 'Létrehozás' })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Bezár ✕' }).click();

  await page.getByRole('button', { name: /Karakterek kezelése/ }).click();
  await page
    .getByRole('button', { name: /Új karakter/ })
    .first()
    .click();
  const editor = page.locator('.char-editor');
  await editor.getByLabel('Világ').selectOption({ label: 'Böngésző-földek' });
  await editor.getByLabel('A karakter neve').fill('Ködlény');
  await editor.getByRole('button', { name: 'Tovább →' }).click();
  await expect(editor.getByText('Böngésző-ködfi').first()).toBeVisible();

  // back to how it was
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '🧬 Faj, háttér, feat' }).click();
  await page.locator('li.init-row', { hasText: 'Böngésző-ködfi' }).click();
  page.once('dialog', (d) => void d.accept());
  await pane.getByRole('button', { name: 'Törlés', exact: true }).click();
  await expect(page.locator('li.init-row', { hasText: 'Böngésző-ködfi' })).toHaveCount(0);
  await page.getByRole('button', { name: '📦 Csomagok' }).click();
  await page.getByRole('tab', { name: '🌍 Világok' }).click();
  page.once('dialog', (d) => void d.accept());
  await page
    .locator('li.init-row', { hasText: 'Böngésző-földek' })
    .getByRole('button', { name: /Eltávolít/ })
    .click();
  await expect(page.getByText('Eltávolítva: Böngésző-földek.')).toBeVisible();
});
