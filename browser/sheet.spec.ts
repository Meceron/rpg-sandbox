// The character sheet: the gear stands around the hero, a place offers what fits it, and the pages below keep the rest.
import { expect, test } from '@playwright/test';
import { register, uniqueName } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('gear goes from the bag to its place and back, the AC follows, and the saved sheet keeps it; all of it is usable in a small window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await register(page, uniqueName('Lap'), 'Lap-passw0rd-1');
  await page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    await fetch('/api/characters', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rulesetId: 'dnd5e-wow', character: { name: 'Felszerelt Feri', classId: 'fighter', raceId: 'human', level: 1 } }),
    });
  });
  await page.reload();
  await page.getByRole('button', { name: 'Karakterlap' }).click();
  const sheet = page.locator('.sheet-modal');
  await expect(sheet.getByRole('heading', { name: 'Felszerelt Feri' })).toBeVisible();
  const place = (name: string) => sheet.locator('.cs-stage').getByRole('button', { name });
  const ac = sheet.locator('.cs-vitals .stat', { hasText: 'AC' }).locator('b.big');
  await expect(place('Páncél: üres')).toBeVisible();

  await sheet.getByRole('button', { name: '🎒 Katalógusból' }).click();
  for (const name of ['Chain Mail', 'Shield']) {
    await page.getByPlaceholder('Keresés…').fill(name);
    await page.locator('.small-modal .char-item', { hasText: name }).first().click();
    await page.getByRole('button', { name: '+ Hozzáadás' }).click();
    await expect(page.getByText(`${name} hozzáadva`)).toBeVisible();
  }
  await page.locator('.small-modal').getByRole('button', { name: '✕ Bezár' }).click();
  await expect(place('Páncél: Chain Mail')).toBeVisible(); // armor from the catalog is put on at once
  await expect(ac).toHaveText('18');

  // off: it is in the bag; its place offers it again
  const bag = sheet.getByRole('region', { name: 'Táska' });
  await place('Másik kéz: Shield').click();
  await sheet.getByRole('button', { name: 'Levétel' }).click();
  await expect(ac).toHaveText('16');
  await expect(bag.getByRole('button', { name: 'Shield' })).toBeVisible();
  await place('Másik kéz: üres').click();
  await page.keyboard.press('Escape'); // closes only the choice
  await expect(sheet.locator('.cs-slot-menu')).toHaveCount(0);
  await expect(sheet).toBeVisible();

  // a thing of the bag opens under it
  await bag.getByRole('button', { name: 'Shield' }).click();
  await expect(bag.getByLabel('A tárgy neve')).toHaveValue('Shield');
  await bag.getByLabel('Darab').fill('2');
  await bag.getByLabel('Darab').press('Enter');
  await expect(bag.getByRole('button', { name: 'Shield, 2 db' })).toBeVisible();

  // every page is reached, nothing hangs out sideways, and saving is always at hand
  for (const name of ['Varázskönyv', 'Képességek', 'Történet', 'Szerkesztés', 'Karakter']) {
    await sheet.getByRole('button', { name, exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'Mentés' })).toBeInViewport({ ratio: 1 });
    expect(await sheet.locator('.char-editor').evaluate((e) => e.scrollWidth - e.clientWidth), name).toBeLessThanOrEqual(0);
  }
  await sheet.getByRole('button', { name: 'Mentés' }).click();
  await expect(sheet.getByRole('button', { name: 'Mentve' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Karakterlap' }).click();
  await expect(place('Páncél: Chain Mail')).toBeVisible();
  await expect(place('Másik kéz: üres')).toBeVisible();
  await expect(bag.getByRole('button', { name: 'Shield, 2 db' })).toBeVisible();
});
