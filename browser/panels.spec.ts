import { expect, test } from '@playwright/test';
import { ADVENTURE, DEMO_DM, env, login, openAdventure } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('a box of the adventure screen folds to its title, and stays folded after a reload', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const box = page.locator('.panel', { has: page.getByRole('heading', { name: 'Csapat' }) });
  await expect(box.locator('.party-card').first()).toBeVisible();
  await box.getByRole('heading', { name: 'Csapat' }).click();
  await expect(box.locator('.party-card').first()).toBeHidden();
  await expect(box.getByRole('heading', { name: 'Csapat' })).toBeVisible();

  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  await expect(box.locator('.party-card').first()).toBeHidden();
  await box.getByRole('heading', { name: 'Csapat' }).click();
  await expect(box.locator('.party-card').first()).toBeVisible();
});

test('a box can be dragged to the other side and stays there after a reload', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const left = page.locator('aside.partybar');
  const title = page.getByRole('heading', { name: 'Kezdeményezés' });
  await expect(left.getByRole('heading', { name: 'Kezdeményezés' })).toHaveCount(0);
  await title.dragTo(page.getByRole('heading', { name: 'Csapat' }), { targetPosition: { x: 10, y: 2 } });
  await expect(left.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();
  await expect(left.locator('.fold-head').first()).toHaveText('Kezdeményezés');

  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  await expect(left.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();
});

test('a box can be dropped into the strip under the map, which stays there after a reload', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const strip = page.locator('aside.footbar');
  // the strip is there only while a box is dragged, or when it holds one
  await expect(strip).toHaveCount(0);
  const data = await page.evaluateHandle(() => new DataTransfer());
  await page.getByRole('heading', { name: 'Kezdeményezés' }).dispatchEvent('dragstart', { dataTransfer: data });
  await expect(strip).toBeVisible();
  await strip.dispatchEvent('dragover', { dataTransfer: data });
  await strip.dispatchEvent('drop', { dataTransfer: data });
  await expect(strip.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();

  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  await expect(strip.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();
});
