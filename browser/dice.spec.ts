import { expect, test, type Page } from '@playwright/test';
import { ADVENTURE, DEMO_DM, env, login, openAdventure } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

/** Where the table sits once it has finished popping up. */
async function place(page: Page): Promise<{ x: number; y: number; bottom: number }> {
  await expect(page.locator('.dice-table.open')).toBeVisible();
  await page.waitForTimeout(400);
  const b = (await page.locator('.dice-table').boundingBox())!;
  return { x: Math.round(b.x), y: Math.round(b.y), bottom: Math.round(b.y + b.height) };
}

const throwOne = async (page: Page) => {
  await page.locator('.dice-panel').getByRole('button', { name: 'd20', exact: true }).last().click();
};

test('the dice table opens in the corner above its controls, can be dragged away, stays there and goes back on a double click', async ({ page }) => {
  // the 3D engine never finishes a throw in a headless browser: without it a throw is a plain random one, on the same table
  await page.route(/\/assets\/dice-box\.es-[^/]*\.js$/, (route) => route.abort());
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await page.locator('.dice-toggle').click();
  // measured before the throw: the panel grows by the note of the plain throw afterwards
  const controls = (await page.locator('.dice-dock').boundingBox())!;
  await throwOne(page);
  const home = await place(page);
  expect(home.x).toBe(14);
  expect(home.bottom).toBeLessThanOrEqual(controls.y);

  const grip = (await page.locator('.dice-table-grip').boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 400, grip.y + grip.height / 2 - 100, { steps: 5 });
  await page.mouse.up();
  const moved = await place(page);
  expect([moved.x - home.x, moved.y - home.y]).toEqual([400, -100]);

  await page.locator('.dice-table-close').click();
  await throwOne(page);
  expect(await place(page)).toEqual(moved);

  await page.locator('.dice-table-grip').dblclick();
  expect((await place(page)).x).toBe(14);
});
