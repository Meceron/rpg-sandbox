import { expect, test } from '@playwright/test';
import { login } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

const COMMIT = 'https://github.com/Meceron/rpg-sandbox/commit/0957e0900000000000000000000000000000abcd';

test('the build line is at the bottom of the sign-in screen, the home page and the users page, and links to the commit', async ({ page }) => {
  await page.goto('/');
  const footer = page.locator('footer.build-footer');
  await expect(footer).toContainText(/Build: 2026\. 12\. 01\. \d\d:\d\d · 0957e09/);
  await expect(footer.getByRole('link')).toHaveAttribute('href', COMMIT);

  await login(page, ADMIN, ADMIN_PASSWORD);
  await expect(page.locator('footer.build-footer')).toContainText('0957e09');
  await page.goto('/admin/users');
  await expect(page.locator('footer.build-footer')).toContainText('0957e09');
  // what it says on hover: the full commit, the profile
  await expect(page.locator('footer.build-footer')).toHaveAttribute('title', /Commit: 0957e0900000000000000000000000000000abcd[\s\S]*Profil: full/);
});
