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

test('the world editor has a spell editor: a new spell, its description and rules fields, a picture, and the list finds it', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '✨ Varázslatok' }).click();
  await page.getByRole('button', { name: '+', exact: true }).click();
  const pane = page.locator('.editor-pane');

  await pane.getByLabel('Neve', { exact: true }).fill('Böngésző-lángnyelv');
  await pane
    .locator('label', { hasText: /^Szint/ })
    .locator('select')
    .selectOption('2');
  await pane
    .locator('label', { hasText: /^Leírás/ })
    .locator('textarea')
    .fill('Egy láng csap ki az ujjadból.');
  await pane
    .locator('label', { hasText: /^Mentő/ })
    .locator('select')
    .selectOption('dex');
  await pane.getByRole('button', { name: '+ sebzéssor' }).click();
  await pane.getByPlaceholder('2d6').fill('3d6');
  await pane.getByRole('button', { name: 'Létrehozás' }).click();
  await expect(page.getByText('Mentve.')).toBeVisible();
  await expect(page.locator('li.init-row', { hasText: 'Böngésző-lángnyelv' })).toContainText('2. · Evokáció');

  // the picture is uploaded to the saved spell, like a monster's
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await pane.locator('input[type=file]').setInputFiles({ name: 'flame.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByText('A kép feltöltve.')).toBeVisible();

  // what was written is what comes back after a reload
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '✨ Varázslatok' }).click();
  await page.getByPlaceholder('Keresés…').fill('lángnyelv');
  await page.locator('li.init-row', { hasText: 'Böngésző-lángnyelv' }).click();
  await expect(pane.locator('label', { hasText: /^Leírás/ }).locator('textarea')).toHaveValue('Egy láng csap ki az ujjadból.');
  await expect(pane.locator('label', { hasText: /^Mentő/ }).locator('select')).toHaveValue('dex');
  await expect(pane.getByPlaceholder('2d6')).toHaveValue('3d6');
  await expect(page.locator('.image-row img')).toBeVisible();

  // clean up: the demo's other tests do not expect it
  page.once('dialog', (d) => void d.accept());
  await pane.getByRole('button', { name: 'Törlés', exact: true }).click();
  await expect(page.locator('li.init-row', { hasText: 'Böngésző-lángnyelv' })).toHaveCount(0);
});

test('spell effects: the preview shows what the game reads, writing them down protects them from rewording the description, and they can be edited', async ({
  page,
}) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '✨ Varázslatok' }).click();
  await page.getByRole('button', { name: '+', exact: true }).click();
  const pane = page.locator('.editor-pane');
  const preview = pane.locator('.spell-effects .panel');
  const description = pane.locator('label', { hasText: /^Leírás/ }).locator('textarea');

  await pane.getByLabel('Neve', { exact: true }).fill('Böngésző-jel');
  await expect(preview).toContainText('Nincs automatikus hatás');
  // the engine reads the description's wording: a mark
  await description.fill('You mark a creature. You deal an extra 1d6 Force damage to the target whenever you hit it with an attack roll.');
  await expect(preview).toContainText('Jelölés');
  await expect(preview).toContainText('+1d6 force');

  // written down: rewording the description no longer changes it
  await pane.getByRole('button', { name: 'Rögzítem a hatásokat' }).click();
  await expect(pane.getByText('rögzített hatások')).toBeVisible();
  await description.fill('Nothing mechanical is written here any more.');
  await expect(preview).toContainText('+1d6 force');

  // and the editor changes the rule itself, saved and kept after a reload
  await pane
    .locator('.effect-rows label', { hasText: /^Plusz kocka/ })
    .first()
    .locator('input')
    .fill('2d8');
  await expect(preview).toContainText('+2d8 force');
  await pane.getByRole('button', { name: 'Létrehozás' }).click();
  await expect(page.getByText('Mentve.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: '✨ Varázslatok' }).click();
  await page.getByPlaceholder('Keresés…').fill('Böngésző-jel');
  await page.locator('li.init-row', { hasText: 'Böngésző-jel' }).click();
  await expect(pane.locator('.spell-effects .panel')).toContainText('+2d8 force');
  await expect(pane.getByText('rögzített hatások')).toBeVisible();

  // back to reading the description: the text has no mark, so none is left
  await pane.getByRole('button', { name: 'Vissza a leírás olvasására' }).click();
  await expect(pane.locator('.spell-effects .panel')).toContainText('Nincs automatikus hatás');

  page.once('dialog', (d) => void d.accept());
  await pane.getByRole('button', { name: 'Törlés', exact: true }).click();
  await expect(page.locator('li.init-row', { hasText: 'Böngésző-jel' })).toHaveCount(0);
});
