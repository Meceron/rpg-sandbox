// Landscapes and buildings placed with the map generator: on a map of the world editor, and on the grid of an adventure.
import { expect, test, type Page } from '@playwright/test';
import { ADVENTURE, DEMO_DM, command, dmMode, env, login, openAdventure } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

/** Pick a kind and click it onto the preview at a point given as fractions. */
async function placeAt(page: Page, kind: RegExp, fx: number, fy: number): Promise<void> {
  const placer = page.locator('.area-placer');
  const chip = placer.getByRole('button', { name: kind }).first();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  const canvas = placer.locator('.area-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * fx, y: box.height * fy } });
  await chip.click();
}

test('the world editor: an inn and a swamp placed on a forest are drawn, saved with the map and come back', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByPlaceholder('Neve').fill('Területpróba');
  await page.locator('.side-list select').last().selectOption('battle');
  await page.getByRole('button', { name: '+ Térkép' }).click();
  await dmMode(page, 'Térkép');
  await command(page, 'Generátor');
  await placeAt(page, /Fogadó/, 0.3, 0.3);
  await placeAt(page, /Mocsár/, 0.75, 0.65);
  const list = page.locator('.area-list li');
  await expect(list).toHaveCount(2);
  await list.first().getByLabel('Fogadó: bejárat').selectOption({ label: 'Bejárat keleten' });
  await list.first().getByLabel('Fogadó: alaprajz').selectOption({ label: 'L alak' });
  await expect(list.first().getByLabel('Fogadó: bejárat')).toHaveValue('e');
  await expect(list.first().getByLabel('Fogadó: alaprajz')).toHaveValue('l');
  await page.screenshot({ path: test.info().outputPath('editor.png') });
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: /Alkalmaz erre a térképre/ }).click();
  await expect(page.locator('.map-generator')).toContainText('2 tűz és gyertya világít', { timeout: 30_000 }); // the common room and the parlour in the wing
  // the furniture of the inn are objects: a bed can be dragged away and deleted, and a redraw does not bring it back
  await dmMode(page, 'Berendezés');
  await expect(page.locator('g.furniture[data-kind="hearth"]')).toHaveCount(2);
  await expect(page.locator('g.furniture[data-kind="counter"]').first()).toBeVisible();
  const beds = page.locator('g.furniture[data-kind="bed"]');
  const count = await beds.count();
  expect(count).toBeGreaterThan(1);
  await page.screenshot({ path: test.info().outputPath('inn.png') });
  const from = (await beds.first().boundingBox())!;
  const x = from.x + from.width / 2;
  const y = from.y + from.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + from.width * 2, y + from.height * 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await beds.first().boundingBox())!.x - from.x)).toBeGreaterThan(from.width);
  await page.keyboard.press('Delete');
  await expect(beds).toHaveCount(count - 1);
  await dmMode(page, 'Térkép');
  await command(page, 'Generátor');
  await page.getByRole('button', { name: /Kép újrarajzolása/ }).click();
  await expect(page.locator('.map-generator')).toContainText('Újrarajzolva', { timeout: 30_000 });
  await expect(beds).toHaveCount(count - 1);
  // the recipe is stored with the map
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.locator('.map-pick', { hasText: 'Területpróba' }).click();
  await dmMode(page, 'Térkép');
  await command(page, 'Generátor');
  await expect(list).toHaveCount(2);
  await expect(list.first()).toContainText('Fogadó');
  await command(page, 'Adatok');
  await page.getByRole('button', { name: 'Térkép törlése' }).click();
  await expect(page.locator('.side-list li', { hasText: 'Területpróba' })).toHaveCount(0);
});

test('the world editor: a village in one click, laid out anew, taken apart, applied with its fires', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByPlaceholder('Neve').fill('Falupróba');
  await page.locator('.side-list select').last().selectOption('battle');
  await page.getByRole('button', { name: '+ Térkép' }).click();
  await dmMode(page, 'Térkép');
  await command(page, 'Generátor');
  const list = page.locator('.area-list li');
  const picture = () => page.locator('.gen-preview').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  await placeAt(page, /Falu/, 0.5, 0.45);
  await expect(list).toHaveCount(1);
  await page.waitForTimeout(800); // the preview is drawn a moment after the choice
  const first = await picture();
  await list.getByRole('button', { name: /Másik elrendezés/ }).click();
  await expect.poll(async () => (await picture()) !== first).toBe(true);
  // what a village can have besides; on this map the fields and the wall do not fit around it together
  const extra = (name: RegExp) => list.first().getByRole('button', { name });
  await expect(extra(/Kanyargós utcák/)).toHaveAttribute('aria-pressed', 'true');
  for (const name of [/Folyó/, /Cölöpfal/]) {
    const before = await picture();
    await extra(name).click();
    await expect(extra(name)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await picture()) !== before).toBe(true);
    await page.waitForTimeout(500);
    await page.locator('.map-generator').screenshot({ path: test.info().outputPath(`extra-${name.source}.png`) });
    await extra(name).click();
    await expect(extra(name)).toHaveAttribute('aria-pressed', 'false');
  }
  await extra(/Szántóföldek/).click();
  await expect(extra(/Szántóföldek/)).toHaveAttribute('aria-pressed', 'true');
  await expect(extra(/Cölöpfal/)).toBeDisabled();
  await page.locator('.map-generator').screenshot({ path: test.info().outputPath('village.png') });
  await list.getByRole('button', { name: /Szétszedés/ }).click();
  for (const part of ['Fogadó', 'Piac', 'Templom', 'Bolt']) await expect(list.filter({ hasText: part })).toHaveCount(1);
  await expect(list.filter({ hasText: 'Falu' })).toHaveCount(0);
  await page.locator('.map-generator').screenshot({ path: test.info().outputPath('apart.png') });
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: /Alkalmaz erre a térképre/ }).click();
  await expect(page.locator('.map-generator')).toContainText('tűz és gyertya világít', { timeout: 30_000 });
  await dmMode(page, 'Berendezés');
  for (const kind of ['bed', 'altar', 'counter', 'well']) await expect(page.locator(`g.furniture[data-kind="${kind}"]`).first()).toBeVisible();
  const table = page.locator('g.furniture[data-kind="table"]').first();
  const from = (await table.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width * 2.5, from.y + from.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await table.boundingBox())!.x - from.x)).toBeGreaterThan(from.width);
  await page.screenshot({ path: test.info().outputPath('table.png') });
  await dmMode(page, 'Térkép');
  await command(page, 'Adatok');
  await page.getByRole('button', { name: 'Térkép törlése' }).click();
  await expect(page.locator('.side-list li', { hasText: 'Falupróba' })).toHaveCount(0);
});

test('the world editor: the water can lie as a river or as lakes, and the choice is stored with the map', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByPlaceholder('Neve').fill('Vízpróba');
  await page.locator('.side-list select').last().selectOption('battle');
  await page.getByRole('button', { name: '+ Térkép' }).click();
  await dmMode(page, 'Térkép');
  await command(page, 'Generátor');
  const form = page.getByLabel('Víz elrendezése');
  const picture = () => page.locator('.gen-preview').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  await expect(form).toHaveValue('');
  const seen = new Set<string>();
  for (const value of ['river', 'lake']) {
    await form.selectOption(value);
    await expect.poll(async () => !seen.has(await picture())).toBe(true);
    await page.waitForTimeout(400); // the preview is drawn a moment after the choice
    seen.add(await picture());
    await page.locator('.map-generator').screenshot({ path: test.info().outputPath(`${value}.png`) });
  }
  expect(seen.size).toBe(2);
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: /Alkalmaz erre a térképre/ }).click();
  await expect(page.locator('.map-generator')).toContainText('Kész: ', { timeout: 30_000 });
  await page.reload();
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.locator('.map-pick', { hasText: 'Vízpróba' }).click();
  await dmMode(page, 'Térkép');
  await command(page, 'Generátor');
  await expect(form).toHaveValue('lake');
  await command(page, 'Adatok');
  await page.getByRole('button', { name: 'Térkép törlése' }).click();
  await expect(page.locator('.side-list li', { hasText: 'Vízpróba' })).toHaveCount(0);
});

test('the world editor: a coast with a snowy patch on it becomes the map', async ({ page }) => {
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByPlaceholder('Neve').fill('Partpróba');
  await page.locator('.side-list select').last().selectOption('battle');
  await page.getByRole('button', { name: '+ Térkép' }).click();
  await dmMode(page, 'Térkép');
  await command(page, 'Generátor');
  const gen = page.locator('.map-generator');
  await gen.getByLabel(/^Biom/).selectOption('coast');
  await expect(gen).toContainText('Füves dűnék');
  await gen.getByLabel('Stílus').selectOption('realistic');
  await gen.getByRole('textbox', { name: 'Seed' }).fill('4');
  await placeAt(page, /Havas táj/, 0.75, 0.7);
  await expect(page.locator('.area-list li')).toContainText('Havas táj');
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: /Alkalmaz erre a térképre/ }).click();
  await expect(gen).toContainText('Kész: ', { timeout: 30_000 });
  await page.screenshot({ path: test.info().outputPath('coast.png') });
  await command(page, 'Adatok');
  await page.getByRole('button', { name: 'Térkép törlése' }).click();
  await expect(page.locator('.side-list li', { hasText: 'Partpróba' })).toHaveCount(0);
});

test('an adventure: a house placed on the painted terrain changes only its own surroundings and keeps its doors', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  page.on('dialog', (d) => void d.accept());
  const gen = page.locator('.map-generator.boxed');
  const openTool = async () => {
    await dmMode(page, 'Terep');
    await command(page, 'Pálya, háttér');
  };
  await openTool();
  await gen.getByText('🏘 Települések, utak, tájak, épületek').click();
  await placeAt(page, /Ház/, 0.5, 0.5);
  await expect(page.locator('.area-list li')).toHaveCount(1);
  await gen.getByRole('button', { name: /Területek a festett terepre/ }).click();
  await expect(gen).toContainText('A területek a pályán vannak: 1 darab', { timeout: 30_000 });
  await expect(gen).toContainText('A harci pálya ezt mutatja.');
  // the house's furniture stands on the map, its hearth shines
  await expect(gen).toContainText('1 tűz és gyertya világít');
  await dmMode(page, 'Berendezés');
  await expect(page.locator('g.furniture[data-kind="hearth"]')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('adventure.png') });
  // remembered in this browser until it is taken off
  await page.reload();
  await openTool();
  await expect(gen.getByText('🏘 Települések, utak, tájak, épületek (1)')).toBeVisible();
  await gen.getByText('🏘 Települések, utak, tájak, épületek (1)').click();
  await gen.getByRole('button', { name: 'Ház levétele' }).click();
  await expect(gen.getByText('🏘 Települések, utak, tájak, épületek', { exact: true })).toBeVisible();
});
