// The furniture of the battle map: put down, dragged, turned, a picture of the DM's own, and what a player sees of it.
import { expect, test, type Page } from '@playwright/test';
import { ADVENTURE, DEMO_DM, dmMode, env, login, openAdventure, otherPerson } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

/** The screen position of a cell, by the offset from a place on the map in pixels. */
async function mapPoint(page: Page, fx: number, fy: number): Promise<{ x: number; y: number }> {
  const box = (await page.locator('svg.map').boundingBox())!;
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

test('the DM furnishes the map; a piece follows the pointer, turns, blocks, and a player sees it', async ({ page, browser }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await dmMode(page, 'Berendezés');
  const box = page.locator('section.furniture-tools');
  const pieces = page.locator('svg.map g.furniture:not([opacity="0.6"])');
  await expect(pieces).toHaveCount(0);

  // two different pieces, one of them twice
  await box.getByRole('button', { name: 'Műhely', exact: true }).click();
  await box.getByRole('button', { name: 'Üllő' }).click();
  const a = await mapPoint(page, 0.45, 0.4);
  await page.mouse.click(a.x, a.y);
  await expect(pieces).toHaveCount(1);
  await box.getByRole('button', { name: 'Kohó' }).click();
  const b = await mapPoint(page, 0.55, 0.4);
  await page.mouse.click(b.x, b.y);
  const c = await mapPoint(page, 0.55, 0.6);
  await page.mouse.click(c.x, c.y);
  await expect(pieces).toHaveCount(3);
  await page.keyboard.press('Escape');

  // drag the anvil: it goes, and stays there
  const anvil = pieces.and(page.locator('[data-kind="anvil"]'));
  const before = await anvil.getAttribute('transform');
  const to = await mapPoint(page, 0.45, 0.6);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect(anvil).not.toHaveAttribute('transform', before!);
  await page.waitForTimeout(1700); // the drop's own preview is over: this is the server's word
  await expect(anvil).not.toHaveAttribute('transform', before!);

  // it is selected: turn it, then let it block
  const edit = page.getByRole('group', { name: 'A kijelölt tárgy' });
  await expect(edit).toContainText('Üllő');
  await page.keyboard.press('r');
  await expect(anvil).toHaveAttribute('transform', /rotate\(30\)/);
  await edit.getByRole('combobox').selectOption('block');
  await expect(edit.getByRole('combobox')).toHaveValue('block');

  // a picture of the DM's own
  await box.getByRole('button', { name: 'Saját', exact: true }).click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 900;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#3aa';
    g.fillRect(200, 200, 500, 500);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await box.locator('input[type=file]').setInputFiles({ name: 'Kék doboz.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(box.getByRole('button', { name: 'Kék doboz', exact: true })).toBeVisible();
  const d = await mapPoint(page, 0.5, 0.5);
  await page.mouse.click(d.x, d.y);
  await expect(pieces).toHaveCount(4);
  const image = pieces.locator('image');
  const href = await image.getAttribute('href');
  expect((await page.request.get(href!)).status()).toBe(200);
  expect((await page.request.get(href!.split('?')[0])).status()).toBe(404); // nobody without a key
  await page.mouse.move(5, 5);
  await page.screenshot({ path: test.info().outputPath('berendezes.png') });

  // the player's screen has the pieces, but not the box
  const player = await otherPerson(browser);
  await login(player, 'Jaina_P', env().demoPassword);
  await openAdventure(player, ADVENTURE);
  await expect(player.locator('svg.map g.furniture')).toHaveCount(4);
  await expect(player.locator('section.furniture-tools')).toHaveCount(0);
  await player.context().close();

  // removing: the selected one with Delete, the rest at once (the demo adventure is shared with the other tests)
  await page.keyboard.press('Escape');
  const at = (await anvil.boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect(edit).toContainText('Üllő');
  await page.keyboard.press('Delete');
  await expect(pieces).toHaveCount(3);
  page.on('dialog', (dialog) => void dialog.accept());
  await box.getByRole('button', { name: /Kék doboz törlése/ }).click();
  await expect(pieces).toHaveCount(2);
  await box.getByRole('button', { name: /Minden tárgy levétele/ }).click();
  await expect(pieces).toHaveCount(0);
});
