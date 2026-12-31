// The visual rules editor: a rule system made without code, tried out beside the form, saved, and played at a table that follows its changes.
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';
import { clickToken, command, dmMode, login, otherPerson } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const SYSTEM = 'Hamuföld';

const pageOf = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'A szabályrendszer részei' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png` });
};
const ask = (page: Page, method: string, url: string, body?: object) =>
  page.evaluate(
    async ([m, u, b]) => {
      const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
      const res = await fetch(u!, {
        method: m!,
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(b ? { body: b } : {}),
      });
      return { status: res.status, data: (await res.json()) as Record<string, string> };
    },
    [method, url, body ? JSON.stringify(body) : ''],
  );

test('a rule system without code: a new field, a formula put together from names, a critical hit; then a table plays it', async ({ page, browser }) => {
  test.setTimeout(120_000);
  page.on('dialog', (d) => void d.accept());
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  await page.getByRole('button', { name: 'Szabályrendszer', exact: true }).click();
  await page.getByLabel('A rendszer neve').fill(SYSTEM);
  await page.getByRole('button', { name: 'Létrehozás' }).click();
  await expect(page.getByRole('heading', { name: SYSTEM })).toBeVisible();
  const save = page.getByRole('button', { name: 'Mentés', exact: true });
  await expect(save).toBeDisabled();
  await shot(page, 'alapok');

  let code = '';
  const dm = await otherPerson(browser);
  try {
    // a new field: the sheet of the trial has it at once
    await pageOf(page, 'Karakterlap');
    const group = page.getByRole('group').filter({ has: page.getByLabel('Erő: név') });
    await group.getByRole('button', { name: '+ Mező' }).click();
    await group.getByLabel('Új mező: név').fill('Szerencse');
    await group.getByLabel('Szerencse: új lapon').fill('2');
    const trial = page.getByRole('complementary', { name: 'Próba' });
    await expect(trial.getByLabel('Szerencse')).toHaveValue('2');
    await shot(page, 'karakterlap');

    // the formula takes it from the list of names
    await pageOf(page, 'Számolt értékek');
    const formula = page.getByRole('button', { name: /^Képlet: Támadó érték/ });
    await expect(formula).toHaveText('Erő + Fegyverek: Pontosság= 4');
    await formula.click();
    const box = page.getByRole('textbox', { name: 'Képlet: Támadó érték' });
    await expect(box).toHaveValue('[Erő] + [Fegyverek: Pontosság]');
    await page.getByTitle('meg', { exact: true }).click();
    await box.pressSequentially(' szer');
    await shot(page, 'keplet');
    await page.getByRole('group', { name: 'Beszúrható értékek' }).getByRole('button', { name: 'Szerencse' }).click();
    await expect(box).toHaveValue('[Erő] + [Fegyverek: Pontosság] + [Szerencse]');
    await box.press('Enter');
    await expect(formula).toHaveText('Erő + Fegyverek: Pontosság + Szerencse= 6');

    // a fault is told where it is, and nothing can be saved until it is mended
    await pageOf(page, 'Karakterlap');
    await page.getByRole('button', { name: 'Szerencse: törlés' }).click();
    await expect(page.getByRole('alert')).toContainText('Támadó érték: Olyan értéket használ, ami itt nincs meg');
    await expect(save).toBeDisabled();
    await shot(page, 'hiba');
    await page.getByRole('button', { name: '↶ Visszavonás' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);

    // a critical hit on top of the outcomes: 1d20 + 6 against 13; 10 over it is 17 or more, one in five
    await pageOf(page, 'Akciók');
    await page.getByRole('button', { name: '+ Kimenetel (felülre)' }).click();
    const crit = page.getByRole('group', { name: 'kritikus' });
    await crit.getByRole('button', { name: '+ Veszteség' }).click();
    await crit.getByRole('button', { name: /^A célpont ennyit veszít/ }).click();
    await crit.getByRole('textbox', { name: 'A célpont ennyit veszít' }).fill('Seb × 2');
    await crit.getByRole('textbox', { name: 'A célpont ennyit veszít' }).press('Enter');
    await expect(crit.getByRole('button', { name: /^A célpont ennyit veszít/ })).toContainText('Seb × 2');
    await expect(trial.locator('.trial-shares li').first()).toHaveText(/kritikus20%/);
    await shot(page, 'akcio');

    // half done work survives a reload
    await expect(page.getByRole('status')).toContainText('Mentetlen');
    await page.reload();
    await page.getByRole('button', { name: /Világszerkesztő/ }).click();
    await page.getByRole('button', { name: 'Szabályrendszer', exact: true }).click();
    const row = page.locator('.sysed-systems li', { hasText: SYSTEM });
    await expect(row).toContainText('mentetlen módosítások');
    await shot(page, 'lista');
    await row.getByRole('button', { name: 'Szerkesztés' }).click();
    await pageOf(page, 'Akciók');
    await expect(page.getByRole('group', { name: 'kritikus' })).toBeVisible();
    await save.click();
    await expect(page.getByRole('status')).toContainText('Elmentve');
    await expect(save).toBeDisabled();

    // another DM starts an adventure with it (the server knew it when this page was loaded)
    await login(dm, ADMIN, ADMIN_PASSWORD);
    await dm.getByRole('button', { name: 'Új kaland' }).click();
    await dm.getByLabel('Neve').fill('Hamu és por');
    await dm.getByLabel('Világ').selectOption({ label: 'Üres homokozó' });
    await dm.getByLabel('Szabálykönyv').selectOption({ label: SYSTEM });
    await dm.getByRole('button', { name: 'Kaland létrehozása' }).click();
    await expect(dm.locator('svg.map')).toBeVisible();
    code = await dm.evaluate(() => location.hash.slice(1));
    await dmMode(dm, 'Lények');
    await command(dm, 'Új token');
    for (const name of ['Ork', 'Goblin']) {
      await dm.getByPlaceholder('Név', { exact: true }).fill(name);
      await dm.getByRole('button', { name: '+ Hozzáad' }).click();
      await expect(dm.locator('g.token', { hasText: name.slice(0, 2).toUpperCase() })).toBeVisible();
    }
    await dmMode(dm, 'Játék');
    await clickToken(dm, 'OR');
    await command(dm, 'Harc');
    const panel = dm.locator('section.sys-actions');
    await expect(panel.locator('.chip', { hasText: 'Támadó érték' }).first()).toHaveText('Támadó érték 6');

    // the rules change while they play: the open table follows
    await pageOf(page, 'Számolt értékek');
    await page.getByRole('button', { name: /^Képlet: Támadó érték/ }).click();
    await page.getByRole('textbox', { name: 'Képlet: Támadó érték' }).fill('Erő × 10');
    await page.getByRole('textbox', { name: 'Képlet: Támadó érték' }).press('Enter');
    await save.click();
    await expect(page.getByRole('status')).toContainText('A kalandokban már ezek a szabályok élnek');
    await expect(panel.locator('.chip', { hasText: 'Támadó érték' }).first()).toHaveText('Támadó érték 30');

    // 1d20 + 30 against 13: always a critical hit, twice the Seb
    await dm.route(/\/assets\/dice-box\.es-[^/]*\.js$/, (route) => route.abort());
    await panel.getByLabel('Célpont').selectOption({ label: 'Goblin' });
    await panel.getByRole('button', { name: '⚔ Támadás' }).click();
    await expect(
      dm
        .locator('.log-line')
        .filter({ hasText: /Támadó érték 30 \+ 1d20 \[\d+\] = \d+ – kritikus/ })
        .first(),
    ).toBeVisible();
    await shot(dm, 'jatek');

    // a world for it from the editor
    await page.getByRole('button', { name: 'Világ ehhez' }).click();
    const dialog = page.getByRole('form', { name: 'Új világ' });
    await expect(dialog.getByLabel('Szabályrendszer')).toHaveValue('hamufold');
    await dialog.getByRole('button', { name: '✕ Mégse' }).click();

    // in use: it cannot be deleted
    await page.getByRole('button', { name: '← Rendszerek' }).click();
    await expect(page.locator('.sysed-systems li', { hasText: SYSTEM })).toContainText('Használja: 1 kaland');
    await expect(page.getByRole('button', { name: `${SYSTEM} törlése` })).toBeDisabled();
  } finally {
    if (code) expect((await ask(page, 'DELETE', `/api/rooms/${code}`)).status).toBeLessThan(300);
    expect((await ask(page, 'DELETE', '/api/systems/hamufold')).status).toBe(200);
    await dm.context().close();
  }
});
