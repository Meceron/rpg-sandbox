import { expect, test, type Page } from '@playwright/test';
import { register, uniqueName } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

/** The value of a stat box ("AC", "Max HP") on the wizard's summary or on the sheet. */
const stat = (page: Page, label: string) =>
  page
    .locator('.stat', { has: page.getByText(label, { exact: true }) })
    .locator('b.big')
    .first();

test('a new hero made with Chain Mail and a Shield has the armor in its AC: the summary and the finished sheet say 18 (the armor was only carried, not worn)', async ({
  page,
}) => {
  await register(page, uniqueName('Hos'), 'Hos-passw0rd-1');
  await page.getByRole('button', { name: 'Új karakter' }).click();
  // the rule book first (the character belongs to it for good): the D&D 5e one of the test server
  await page.locator('.modal').getByLabel('Szabálykönyv').selectOption({ label: 'D&D 5e – World of Warcraft' });

  // the steps on top are buttons: one can go back to any step, ahead only as far as the steps on the way are filled in
  const stepButton = (n: string) => page.locator('.steps').getByRole('button', { name: new RegExp(`^${n}\\.`) });
  await expect(stepButton('10'), 'nothing is filled in yet: no jump to the summary').toBeDisabled();
  await expect(page.locator('.steps-slot')).toHaveCSS('position', 'sticky');
  const [bar, world] = await Promise.all([page.locator('.steps').boundingBox(), page.locator('.modal').getByLabel('Világ').boundingBox()]);
  expect(bar!.y, 'the steps are on top of the dialog, above the world and the rule book').toBeLessThan(world!.y);

  // 1. the name, 2. a race and 3. a class with no AC of its own, 4. the standard array with Dex 14 (and Str 15), 5. the feats, 6. the skills
  await page.getByLabel('A karakter neve').fill('Páncélos Pál');
  await page.getByRole('button', { name: 'Tovább →' }).click();
  await page.locator('.pick', { hasText: 'Ember' }).first().click();
  await page.getByRole('button', { name: 'Tovább →' }).click();
  // the background step: this book has none, only the backstory is asked
  await page.getByLabel('Előtörténet').fill('Egy határőr fia.');
  await page.getByRole('button', { name: 'Tovább →' }).click();
  await page.locator('.pick', { hasText: 'Harcos' }).first().click();
  await page.getByRole('button', { name: 'Tovább →' }).click();
  const selects = page.locator('.abilities select');
  const standard = ['15', '12', '13', '10', '8', '14']; // str, dex, con, int, wis, cha order of the page: Dex gets 12 here, so the AC is easy to count
  for (let i = 0; i < standard.length; i++) await selects.nth(i).selectOption(standard[i]);
  await page.getByRole('button', { name: 'Tovább →' }).click();
  // the feats: a fighter of the 1st level has none to pick, the step only shows the feat field
  await expect(page.locator('.wizard-feats')).toBeVisible();
  await page.getByRole('button', { name: 'Tovább →' }).click();
  const skillBoxes = page.locator('.skills input[type=checkbox]');
  for (let i = 0; i < 2; i++) await skillBoxes.nth(i).check();
  await page.getByRole('button', { name: 'Tovább →' }).click();

  // 8. the equipment: Chain Mail and a Shield from the catalog, put on at once ("felvéve"), a Backpack only carried
  await page.getByRole('button', { name: '🎒 Katalógusból' }).click();
  const add = async (name: string) => {
    await page.getByPlaceholder('Keresés…').fill(name);
    await page.locator('.char-item', { hasText: name }).first().click();
    await page.getByRole('button', { name: '+ Hozzáadás' }).click();
    await expect(page.getByText(`${name} hozzáadva`)).toBeVisible();
  };
  await add('Chain Mail');
  await add('Shield');
  await add('Backpack');
  await page.getByRole('button', { name: '✕ Bezár' }).last().click();
  const worn = page
    .locator('.equip-row')
    .filter({ hasText: /Chain Mail|Shield/ })
    .getByRole('checkbox');
  await expect(worn).toHaveCount(2);
  await expect(worn.first()).toBeChecked();
  await expect(worn.last()).toBeChecked();
  await expect(page.locator('.equip-row', { hasText: 'Backpack' }).getByRole('checkbox'), 'a backpack is not armor').toHaveCount(0);
  await page.getByRole('button', { name: 'Tovább →' }).click();
  // 9. the spells: a fighter casts none, the step only shows the spell list
  await expect(page.locator('.wizard-spells')).toBeVisible();
  await expect(page.locator('.wizard-spells')).toContainText('nem használ varázslatot');
  await expect(page.getByRole('button', { name: /Varázslat felvétele/ }), 'a fighter learns no spell of its own').toHaveCount(0);
  await page.getByRole('button', { name: 'Tovább →' }).click();

  // 10. the summary: Chain Mail 16 (no Dex) + Shield 2 = 18, not 10 + Dex
  await expect(stat(page, 'AC')).toHaveText('18');

  // the steps stay at the top of the dialog while the page is scrolled
  const editor = page.locator('.char-editor');
  await editor.evaluate((e) => {
    const filler = document.createElement('div'); // the summary is short: a tall page, to have something to scroll
    filler.id = 'scroll-filler';
    filler.style.height = '2000px';
    e.appendChild(filler);
    e.scrollTop = e.scrollHeight;
  });
  const [top, barTop] = await Promise.all([editor.boundingBox(), page.locator('.steps-slot').boundingBox()]);
  expect(Math.abs(barTop!.y - top!.y), 'the step bar sticks to the top of the dialog').toBeLessThan(4);
  await editor.evaluate((e) => {
    document.getElementById('scroll-filler')?.remove();
    e.scrollTop = 0;
  });

  // taking the armor off in the wizard is possible and the summary follows
  await stepButton('8').click(); // straight back from the summary to the equipment
  await page.locator('.equip-row', { hasText: 'Chain Mail' }).getByRole('checkbox').uncheck();
  await stepButton('10').click(); // and straight ahead to the summary again
  await expect(stat(page, 'AC')).not.toHaveText('18');
  await page.getByRole('button', { name: '← Vissza' }).click();
  await page.getByRole('button', { name: '← Vissza' }).click();
  await page.locator('.equip-row', { hasText: 'Chain Mail' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Tovább →' }).click();
  await page.getByRole('button', { name: 'Tovább →' }).click();
  await expect(stat(page, 'AC')).toHaveText('18');

  // the finished hero: its sheet says 18 too, with the armor and the shield worn
  await page.getByRole('button', { name: '✔ Karakter létrehozása' }).click();
  await expect(page.locator('.modal').getByRole('button', { name: /Páncélos Pál/ })).toBeVisible();
  await expect(stat(page, 'AC')).toHaveText('18');

  // the languages of the world: Common is given, two more are picked (the select goes away), a picked one can be taken back
  await page.getByRole('button', { name: 'Szerkesztés', exact: true }).click();
  const langs = page.locator('.languages');
  await expect(langs.locator('.chip').first()).toHaveText('Common');
  const pick = langs.getByLabel('Nyelv felvétele');
  await expect(pick.locator('option', { hasText: 'Common' })).toHaveCount(0);
  await pick.selectOption({ label: 'Dwarven – Dwarves' });
  await pick.selectOption({ label: "Shath'Yar – Old Gods" });
  await expect(pick).toHaveCount(0);
  await expect(langs).toContainText('Dwarven');
  await langs.getByRole('button', { name: 'Dwarven törlése' }).click();
  await expect(langs.getByLabel('Nyelv felvétele')).toBeVisible();
  if (process.env.SHOT) await langs.screenshot({ path: process.env.SHOT });
});

test('a new mage picks a cantrip and a spell in the wizard: the picker marks them, and the finished sheet has them', async ({ page }) => {
  await register(page, uniqueName('Mago'), 'Mago-passw0rd-1');
  await page.getByRole('button', { name: 'Új karakter' }).click();
  await page.locator('.modal').getByLabel('Szabálykönyv').selectOption({ label: 'D&D 5e – World of Warcraft' });
  const next = () => page.getByRole('button', { name: 'Tovább →' }).click();

  await page.getByLabel('A karakter neve').fill('Varázsló Vera');
  await next();
  await page.locator('.pick', { hasText: 'Ember' }).first().click();
  await next();
  await page.getByLabel('Előtörténet').fill('Egy könyvtáros lánya.');
  await next();
  await page.locator('.pick', { hasText: 'Mágus' }).first().click();
  await next();
  const selects = page.locator('.abilities select');
  for (const [i, v] of ['8', '14', '13', '15', '12', '10'].entries()) await selects.nth(i).selectOption(v);
  await next();
  await expect(page.locator('.wizard-feats')).toBeVisible();
  await next();
  const skillBoxes = page.locator('.skills input[type=checkbox]');
  for (let i = 0; i < 2; i++) await skillBoxes.nth(i).check();
  await next();
  await next(); // no equipment

  // the spells: a mage learns from the class list; a pick shows ✔ in the list and lands on the sheet being made
  const step = page.locator('.wizard-spells');
  await expect(step).toBeVisible();
  await step.getByRole('button', { name: '✨ Varázslat felvétele…' }).click();
  const picker = page.locator('.small-modal');
  for (const name of ['Fire Bolt', 'Magic Missile']) {
    await picker.getByPlaceholder('Keresés…').fill(name);
    await picker.locator('.char-item', { hasText: name }).first().click();
    await picker.getByRole('button', { name: 'Kiválasztás' }).click();
    await expect(picker.locator('.char-item', { hasText: name }).first()).toContainText(`✔ ${name}`);
  }
  await picker.getByRole('button', { name: '✕ Bezár' }).click();
  await expect(step).toContainText('Fire Bolt');
  await expect(step).toContainText('Magic Missile');
  await next();

  await page.getByRole('button', { name: '✔ Karakter létrehozása' }).click();
  await expect(page.locator('.modal').getByRole('button', { name: /Varázsló Vera/ })).toBeVisible();
  await page.getByRole('button', { name: 'Varázskönyv', exact: true }).click();
  for (const name of ['Fire Bolt', 'Magic Missile']) await expect(page.locator('.char-editor').getByText(name, { exact: true })).toBeVisible();
});
