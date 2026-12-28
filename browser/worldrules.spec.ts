import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

test('the world editor puts a world together from books; the character form then offers that world', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByTitle(/Melyik világot szerkeszted/).selectOption('sandbox');
  await page.getByRole('button', { name: 'Szabályok', exact: true }).click();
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
  await page.getByRole('button', { name: 'Szabályok', exact: true }).click();
  await expect(tab.getByRole('heading', { name: 'A világ könyvei (2)' })).toBeVisible();

  // back to how it was, so the other tests find the world untouched
  await tab.getByRole('button', { name: 'Alaphelyzet' }).click();
  await expect(tab.getByText('Nincs saját lista')).toBeVisible();
  await page.getByRole('button', { name: 'Vissza', exact: true }).click();

  // a new character: the world is chosen with the rulebook
  await page.getByRole('button', { name: 'Új karakter' }).click();
  await page.locator('.char-editor').getByLabel('Szabálykönyv').selectOption('dnd5e');
  await expect(page.locator('.char-editor').getByLabel('Világ')).toBeVisible();
});

test('the world editor has a spell editor: a new spell, its description and rules fields, a picture, and the list finds it', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: 'Varázslatok', exact: true }).click();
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
  await page.getByRole('button', { name: 'Varázslatok', exact: true }).click();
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
  await page.getByRole('button', { name: 'Varázslatok', exact: true }).click();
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
  await page.getByRole('button', { name: 'Varázslatok', exact: true }).click();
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

test('icon packs: installed from a zip, chosen in the spell editor, served, and removable', async ({ page }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const manifest = { format: 1, kind: 'icons', id: 'browser-icons', name: 'Böngésző-ikonok', license: 'CC0', author: 'Teszt' };
  const buffer = Buffer.from(zipSync({ 'pack.json': strToU8(JSON.stringify(manifest)), 'images/sword.png': png, 'images/fire-bolt.png': png }));
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: 'Csomagok', exact: true }).click();
  await page.getByRole('tab', { name: '🖼 Ikonok' }).click();
  await page.getByLabel('Ikoncsomag').setInputFiles({ name: 'icons.zip', mimeType: 'application/zip', buffer });
  await expect(page.getByText('Telepítve: Böngésző-ikonok (2 ikon).')).toBeVisible();
  // a pack without a licence is refused with the reason
  const bad = Buffer.from(zipSync({ 'pack.json': strToU8(JSON.stringify({ ...manifest, license: '' })), 'images/x.png': png }));
  await page.getByLabel('Ikoncsomag').setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: bad });
  await expect(page.getByText(/license.*kell/)).toBeVisible();

  // the icons are served to anyone
  const served = await page.request.get('/icon-packs/browser-icons/images/sword.png');
  expect(served.status()).toBe(200);
  expect(served.headers()['content-type']).toContain('image/png');
  expect((await page.request.get('/icon-packs/browser-icons/images/nope.png')).status()).toBe(404);

  // the spell editor offers them; the choice is kept
  await page.getByRole('button', { name: 'Varázslatok', exact: true }).click();
  await page.getByRole('button', { name: '+', exact: true }).click();
  const pane = page.locator('.editor-pane');
  await pane.getByLabel('Neve', { exact: true }).fill('Ikonos varázslat');
  await pane
    .locator('.icon-picker label', { hasText: /^Forrás/ })
    .locator('select')
    .selectOption('browser-icons');
  await pane.getByLabel('Ikon keresése').fill('fire');
  await expect(pane.locator('.icon-grid button')).toHaveCount(1);
  await pane.locator('.icon-grid button').click();
  await expect(pane.locator('.icon-current')).toHaveAttribute('src', '/icon-packs/browser-icons/images/fire-bolt.png');
  await pane.getByRole('button', { name: 'Létrehozás' }).click();
  await expect(page.getByText('Mentve.')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: 'Varázslatok', exact: true }).click();
  await page.getByPlaceholder('Keresés…').fill('Ikonos varázslat');
  await page.locator('li.init-row', { hasText: 'Ikonos varázslat' }).click();
  await expect(pane.locator('.icon-current')).toHaveAttribute('src', '/icon-packs/browser-icons/images/fire-bolt.png');

  // Wowhead names: typed, kept as a hotlink (nothing is stored)
  await pane
    .locator('.icon-picker label', { hasText: /^Forrás/ })
    .locator('select')
    .selectOption('wowhead');
  await pane.getByPlaceholder('pl. spell_fire_fireball02').fill('spell_fire_fireball02');
  await pane.getByPlaceholder('pl. spell_fire_fireball02').press('Enter');
  await expect(pane.locator('.icon-current')).toHaveAttribute('src', 'https://wow.zamimg.com/images/wow/icons/large/spell_fire_fireball02.jpg');

  // clean up
  page.once('dialog', (d) => void d.accept());
  await pane.getByRole('button', { name: 'Törlés', exact: true }).click();
  await page.getByRole('button', { name: 'Csomagok', exact: true }).click();
  await page.getByRole('tab', { name: '🖼 Ikonok' }).click();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Böngésző-ikonok törlése' }).click();
  await expect(page.getByText('Az ikoncsomag törölve.')).toBeVisible();
});
