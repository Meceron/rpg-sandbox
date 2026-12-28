// The character sheet: the gear stands around the hero, a place offers what fits it, and the pages below keep the rest.
import { expect, test, type Page } from '@playwright/test';
import { register, uniqueName } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

/** A fighter in the signed-in account (made over the API: the wizard has its own test). */
async function newHero(page: Page, name: string): Promise<void> {
  await page.evaluate(async (name) => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    await fetch('/api/characters', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ rulesetId: 'dnd5e-wow', character: { name, classId: 'fighter', raceId: 'human', level: 1 } }),
    });
  }, name);
  await page.reload();
}

test('gear goes from the bag to its place and back, the AC follows, and the saved sheet keeps it; all of it is usable in a small window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 700 });
  await register(page, uniqueName('Lap'), 'Lap-passw0rd-1');
  await newHero(page, 'Felszerelt Feri');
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

/** A picture made in the page: a figure on a see-through ground, twice as tall as wide. */
const drawnPicture = async (page: Page): Promise<Buffer> =>
  Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 1000;
      c.height = 2000;
      const g = c.getContext('2d')!;
      g.fillStyle = '#c33';
      g.fillRect(200, 100, 600, 1800);
      return c.toDataURL('image/png').split(',')[1];
    }),
    'base64',
  );

test('a player puts their own picture in the middle of the sheet: whole, stored at once, and it can be taken back', async ({ page }) => {
  await register(page, uniqueName('Kep'), 'Kep-passw0rd-1');
  await newHero(page, 'Képes Kata');
  await page.getByRole('button', { name: 'Karakterlap' }).click();
  const stage = page.locator('.cs-stage');
  const picture = stage.getByRole('img', { name: 'Képes Kata' });
  await expect(stage.locator('svg.home-figure')).toBeVisible();

  // something that is no picture is refused in words, and nothing changes
  await stage.locator('input[type=file]').setInputFiles({ name: 'rossz.png', mimeType: 'image/png', buffer: Buffer.from('nem kép') });
  await expect(stage.getByRole('alert')).toHaveText('Ezt a fájlt nem lehet képként megnyitni.');
  await expect(stage.locator('svg.home-figure')).toBeVisible();

  await stage.locator('input[type=file]').setInputFiles({ name: 'hos.png', mimeType: 'image/png', buffer: await drawnPicture(page) });
  await expect(picture).toBeVisible();
  await expect(stage.getByRole('alert')).toHaveCount(0);
  expect(await picture.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]), 'shrunk, not cropped').toEqual([500, 1000]);
  await expect(page.locator('.cs-face img'), 'the token’s picture is another one').toHaveCount(0);

  await page.getByRole('button', { name: '✕ Bezár' }).click(); // nothing to save: no question
  await page.reload();
  await page.getByRole('button', { name: 'Karakterlap' }).click();
  await expect(picture).toBeVisible();
  await stage.getByRole('button', { name: 'Kép törlése' }).click();
  await expect(stage.locator('svg.home-figure')).toBeVisible();
  await expect(stage.getByRole('button', { name: 'Saját kép' })).toBeVisible();
});
