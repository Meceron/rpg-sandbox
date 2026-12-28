// Putting an adventure together scene by scene: a new scene gets its map at once and is built on a table of its own.
import { expect, test, type Page } from '@playwright/test';
import { command, dmMode, login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

const newScene = async (page: Page, name: string, biome: number) => {
  await page.getByRole('button', { name: '+ Új jelenet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Új jelenet' });
  await dialog.getByLabel('A jelenet neve').fill(name);
  await dialog.locator('.place-details select').first().selectOption({ index: biome });
  await dialog.getByLabel('Méret').selectOption('small');
  await dialog.getByRole('button', { name: 'Létrehozás és építés' }).click();
  await expect(page.locator('.builder-note')).toContainText('A pálya kész', { timeout: 45_000 });
};
const back = (page: Page) => page.getByRole('button', { name: 'Kész, vissza a kalandhoz' }).click();
/** Which picture is under the map (the minimap shows the same one). */
const picture = async (page: Page) => (await page.locator('svg.minimap-ground image').getAttribute('href'))!.split('?')[0].split('/').at(-2);

test('a scene is made with its map, a creature and a chest are put where the DM clicks, and it starts from the adventure', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await login(page, ADMIN, ADMIN_PASSWORD);
  const code = await page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const res = await fetch('/api/rooms', { method: 'POST', headers, body: JSON.stringify({ name: 'Jelenet-próba', rulesetId: 'dnd5e-wow' }) });
    return ((await res.json()) as { code: string }).code;
  });
  await page.goto(`/#${code}`);
  await page.reload();
  await dmMode(page, 'Jelenetek');
  await command(page, 'Kaland');
  await newScene(page, 'Rajtaütés', 1);

  await dmMode(page, 'Lények');
  await command(page, 'Bestiary');
  await page.locator('.modal .char-item').first().click();
  await page.getByRole('button', { name: 'Leteszem a térképre' }).click();
  await expect(page.locator('.stage-hint')).toContainText('Kattints egy mezőre');
  const map = (await page.locator('svg.map').boundingBox())!;
  await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
  await expect(page.locator('g.token')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await dmMode(page, 'Kincsek');
  await command(page, 'Új láda');
  await page.mouse.click(map.x + map.width / 2 + 120, map.y + map.height / 2 + 60);

  // the text saves itself, also when the DM leaves at once
  await dmMode(page, 'Jelenet');
  await command(page, 'Szövegek');
  await page.getByLabel('Történet (DM jegyzet)').fill('A banditák a fák közt várnak.');
  await back(page);

  // the adventure's window is open at the scene and tells what stands on its map
  const editor = page.locator('.char-editor');
  await expect(editor.getByLabel('Jelenet címe')).toHaveValue('Rajtaütés');
  await expect(editor).toContainText('A pályán már ott áll');
  await expect(editor).toContainText('1 láda');
  await expect(editor.getByPlaceholder('Mi történik,')).toHaveValue('A banditák a fák közt várnak.');
  await expect(page.locator('g.token')).toHaveCount(0); // the players' table is as it was

  // closed right after typing: nothing is lost
  await editor.getByPlaceholder('Mi történik,').fill('Hosszú szöveg.');
  await page.getByRole('button', { name: '✕ Bezár' }).click();
  await dmMode(page, 'Jelenetek');
  await command(page, 'Kaland');
  await page.locator('.modal .char-item', { hasText: 'Rajtaütés' }).click();
  await expect(editor.getByPlaceholder('Mi történik,')).toHaveValue('Hosszú szöveg.');

  // a second scene has a picture of its own
  await page.getByRole('button', { name: 'Pálya szerkesztése' }).click();
  await expect(page.locator('g.token')).toHaveCount(1);
  const first = await picture(page);
  await back(page);
  await newScene(page, 'Barlang', 3);
  expect(await picture(page)).not.toBe(first);
  await back(page);

  await page.locator('.modal .char-item', { hasText: 'Rajtaütés' }).click();
  await page.getByRole('button', { name: 'Jelenet indítása' }).click();
  await page.getByRole('button', { name: '✕ Bezár' }).click();
  await expect(page.locator('g.token')).toHaveCount(1);
  expect(await picture(page)).toBe(first);
});
