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
