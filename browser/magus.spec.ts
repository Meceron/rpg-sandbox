// A rule system that is only data (M.A.G.U.S. on the generic engine), played through the interface: the sheet, the fight, unconscious, dead.
import { expect, test, type Page } from '@playwright/test';
import { clickToken, command, dmMode, otherPerson, register, uniqueName } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const SYSTEM = 'M.A.G.U.S. (próbaváltozat)';

/** Every die shows its highest side: the 3D engine never finishes in a headless browser, a throw without it is a plain random one. */
async function highDice(page: Page): Promise<void> {
  await page.route(/\/assets\/dice-box\.es-[^/]*\.js$/, (route) => route.abort());
  await page.evaluate(() => (Math.random = () => 0.999));
}

test('M.A.G.U.S.: a hero from its sheet, a hit, a túlütés, the enemy falls and dies', async ({ page, browser }) => {
  const player = await otherPerson(browser);
  try {
    // the DM's table
    await register(page, uniqueName('Meselo'), 'Meselo-passw0rd-1');
    await page.getByRole('button', { name: 'Új kaland' }).click();
    await page.getByLabel('Neve').fill('Erioni éjszaka');
    await page.getByLabel('Világ').selectOption({ label: 'Üres homokozó' });
    await page.getByLabel('Szabálykönyv').selectOption({ label: SYSTEM });
    await page.getByRole('button', { name: 'Kaland létrehozása' }).click();
    await expect(page.locator('svg.map')).toBeVisible();
    const code = await page.evaluate(() => location.hash.slice(1));

    // the player's hero: the sheet is drawn from the system, the counted values follow what is typed
    await register(player, uniqueName('Ravel'), 'Ravel-passw0rd-1');
    await player.getByRole('button', { name: 'Új karakter' }).click();
    const modal = player.locator('.modal');
    await modal.getByLabel('Világ').selectOption({ label: 'Üres homokozó' });
    await modal.getByLabel('Szabálykönyv').selectOption({ label: SYSTEM });
    await modal.getByLabel('A karakter neve').fill('Ravel');
    await modal.getByRole('button', { name: 'Létrehozás' }).click();
    await modal.getByLabel('Kaszt').fill('Fejvadász');
    await modal.getByLabel('Ügyesség').fill('14');
    await modal.getByLabel('Ügyesség').blur();
    await expect(modal.locator('.sys-stats .chip', { hasText: 'TÉ' })).toHaveText('TÉ 34');
    await expect(modal.locator('.sys-stats .chip', { hasText: 'VÉ' })).toHaveText('VÉ 94');
    await modal.getByRole('button', { name: 'Mentés' }).click();
    await expect(modal.getByRole('button', { name: 'Mentve ✔' })).toBeVisible();
    await expect(modal.locator('.char-item')).toContainText('Fejvadász · Szint: 1');
    await expect(modal.locator('.modal-head')).toContainText('Fejvadász · Szint: 1');
    await expect(modal.locator('.modal-head')).not.toContainText('XP');
    if (process.env.SHOT) await player.screenshot({ path: `${process.env.SHOT}/sheet.png` });
    await modal.getByRole('button', { name: '✕ Bezár' }).click();
    await expect(player.locator('.hero-row', { hasText: 'Ravel' })).toContainText('Fejvadász · Szint: 1');
    if (process.env.SHOT) await player.screenshot({ path: `${process.env.SHOT}/home.png` });

    // joins the table and steps on the map
    await player.goto(`/#${code}`);
    await expect(player.locator('svg.map')).toBeVisible();
    await player
      .getByRole('button', { name: /Karakter/ })
      .first()
      .click();
    await player.locator('.char-item', { hasText: '+ Ravel' }).click();
    await player.getByRole('button', { name: '🎯 Token a pályára' }).click();
    await player.getByRole('button', { name: '✕ Bezár' }).click();
    await expect(player.locator('g.token', { hasText: 'RA' })).toBeVisible(); // the own hero is selected by itself

    // the DM puts an enemy next to the hero, and gives it armor
    await dmMode(page, 'Lények');
    await command(page, 'Új token');
    const box = page.locator('section.panel', { has: page.getByRole('heading', { name: 'Új token' }) });
    await expect(box.getByText('AC', { exact: true })).toHaveCount(0);
    await box.getByPlaceholder('Név').fill('Ork');
    await box.getByRole('button', { name: '+ Hozzáad' }).click();
    await page.evaluate(async (room) => {
      const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
      const res = await fetch(`/api/rooms/${room}/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const { ticket } = (await res.json()) as { ticket: string };
      const ws = new WebSocket(`ws://${location.host}/ws?code=${room}&ticket=${ticket}`);
      await new Promise<void>((done) => {
        ws.onmessage = (e) => {
          const { view } = JSON.parse(e.data as string) as { view?: { battle: { tokens: { id: string; name: string; q: number; r: number }[] } } };
          if (!view) return;
          ws.onmessage = null;
          const at = (n: string) => view.battle.tokens.find((t) => t.name.startsWith(n))!;
          ws.send(JSON.stringify({ type: 'moveToken', id: at('Ork').id, q: at('Ravel').q, r: at('Ravel').r + 1 }));
          setTimeout(done, 300);
        };
      });
      ws.close();
    }, code);
    await dmMode(page, 'Játék');
    await clickToken(page, 'OR');
    await expect(page.locator('.unit-card')).toContainText(/Ép \d+\/\d+/);
    await expect(page.locator('.unit-card')).not.toContainText('AC');
    await command(page, 'Harc');
    const dmPanel = page.locator('section.sys-actions');
    await dmPanel.getByText('DM: Ork értékei').click();
    await dmPanel.getByLabel('SFÉ (páncél)').fill('2');
    await dmPanel.getByLabel('SFÉ (páncél)').blur();
    await dmPanel.getByRole('button', { name: 'Értékek mentése' }).click();
    await command(page, 'Adatlap');
    const orc = page.locator('.drawer section.panel:visible', { has: page.locator('h3', { hasText: 'Ork' }) });
    await expect(orc.locator('.hp-row').first()).toContainText('Fp');

    // the fight: TÉ 34 + 100 against VÉ 90: 44 over, a hit; 10 of the sword less 2
    await highDice(player);
    const own = player.getByRole('region', { name: 'Saját karakter' });
    await expect(own).toContainText(/Ép \d+\/\d+/);
    await expect(own).not.toContainText('AC');
    await command(player, 'Harc');
    const fight = player.locator('section.sys-actions');
    await fight.getByLabel('Célpont').selectOption({ label: 'Ork' });
    const strike = fight.getByRole('button', { name: '⚔ Támadás' });
    await strike.click();
    const log = player.locator('.log-line');
    await expect(log.filter({ hasText: 'TÉ 34 + 1d100 [100] = 134 – találat – sebzés 1d10 [10], −8 Fp' })).toHaveCount(1);
    // from behind: 50 over is a túlütés, the wound goes to the Ép (7 of it: dead)
    await fight.getByLabel('Helyzeti módosító').fill('10');
    await fight.getByLabel('Helyzeti módosító').blur();
    await expect(strike).toBeEnabled();
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/dm.png` });
    await strike.click();
    await expect(log.filter({ hasText: /túlütés – sebzés 1d10 \[10\], −12 Fp, −7 Ép/ })).toHaveCount(1);
    await expect(log.filter({ hasText: 'Ork meghalt' })).toHaveCount(1);
    await expect(player.locator('g.token.dead')).toHaveCount(1);
    if (process.env.SHOT) await player.screenshot({ path: `${process.env.SHOT}/fight.png` });
  } finally {
    await player.context().close();
  }
});
