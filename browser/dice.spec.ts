import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADVENTURE, DEMO_DM, env, login, openAdventure } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

/** Where something sits once the window has finished popping up. */
async function box(page: Page, what: Locator) {
  await page.waitForFunction(() => !document.querySelector('.dice-window')!.getAnimations().length);
  const b = (await what.boundingBox())!;
  return { x: Math.round(b.x), y: Math.round(b.y), bottom: Math.round(b.y + b.height) };
}

/** Take hold of a point of `what` (from its top left corner) and carry it away. */
async function drag(page: Page, what: Locator, at: { x: number; y: number }, by: { x: number; y: number }): Promise<void> {
  const b = (await what.boundingBox())!;
  await page.mouse.move(b.x + at.x, b.y + at.y);
  await page.mouse.down();
  await page.mouse.move(b.x + at.x + by.x, b.y + at.y + by.y, { steps: 5 });
  await page.mouse.up();
}

test('the dice window: opens in the corner with its controls, is dragged by its bar or felt without moving the map, folds, stays', async ({ page }) => {
  // the 3D engine never finishes a throw in a headless browser: without it a throw is a plain random one, on the same table
  await page.route(/\/assets\/dice-box\.es-[^/]*\.js$/, (route) => route.abort());
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const win = page.locator('.dice-window');
  const felt = page.locator('.dice-table');
  const map = page.locator('svg.map > g');
  const view = await map.getAttribute('transform');

  await expect(win).toBeHidden();
  await page.locator('.dice-toggle').click();
  await expect(win.locator('.dice-panel')).toBeVisible();
  const home = await box(page, win);
  expect(home.x).toBe(14);
  expect(home.bottom).toBe(900 - 66);
  const feltHome = await box(page, felt);
  expect(feltHome.y).toBeGreaterThan((await box(page, win.locator('.dice-panel'))).y); // the controls are over the felt

  // by the bar, then by the felt: the window moves, the map does not
  await drag(page, page.locator('.dice-bar'), { x: 60, y: 18 }, { x: 300, y: -20 });
  await drag(page, felt, { x: 200, y: 150 }, { x: 100, y: -10 });
  const moved = await box(page, win);
  expect([moved.x - home.x, moved.y - home.y]).toEqual([400, -30]);
  expect(await map.getAttribute('transform')).toBe(view);

  // folding the controls leaves the felt where it is
  const before = await box(page, felt);
  await page.locator('.dice-fold').click();
  await expect(win.locator('.dice-panel')).toHaveCount(0);
  expect(await box(page, felt)).toEqual(before);
  await page.locator('.dice-fold').click();

  // a window the user opened does not fold away after a throw
  await win.locator('.dice-panel').getByRole('button', { name: 'd20', exact: true }).last().click();
  await expect(page.locator('.dice-bubble')).toBeVisible();
  await page.waitForTimeout(9500);
  await expect(win).toBeVisible();

  await page.locator('.dice-table-close').click();
  await expect(win).toBeHidden();
  await page.locator('.dice-toggle').click();
  expect((await box(page, win)).x).toBe(moved.x);

  await page.locator('.dice-bar').dblclick({ position: { x: 60, y: 18 } });
  expect((await box(page, win)).x).toBe(14);
});
