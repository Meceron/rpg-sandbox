// The floors of a generated building: an inn with an upper floor and a cellar on the battle map, and a hero who goes up its stairs.
import { expect, test, type Page } from '@playwright/test';
import { DEMO_DM, command, dmMode, env, login, otherPerson, tell } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

/** Call the server as the person of the page. */
const post = (page: Page, path: string, body: object = {}) =>
  page.evaluate(
    async ([to, json]) => {
      const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
      const res = await fetch(to, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: json });
      return (await res.json()) as { code: string };
    },
    [path, JSON.stringify(body)] as const,
  );

interface Piece {
  id: string;
  kind: string;
  q: number;
  r: number;
  link?: string;
}
/** The stairs and the players of the table, as the DM gets them. */
const table = (page: Page) =>
  page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const code = location.hash.slice(1);
    const res = await fetch(`/api/rooms/${code}/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { ticket } = (await res.json()) as { ticket: string };
    const ws = new WebSocket(`ws://${location.host}/ws?code=${code}&ticket=${ticket}`);
    const view = await new Promise<{ battle: { furniture: unknown[]; cols: number; rows: number }; players: { id: string }[] }>(
      (ok) => (ws.onmessage = (e) => ok(JSON.parse(e.data as string).view)),
    );
    ws.close();
    return { furniture: view.battle.furniture as Piece[], players: view.players, size: `${view.battle.cols}x${view.battle.rows}` };
  }) as Promise<{ furniture: Piece[]; players: { id: string }[]; size: string }>;

test('an inn gets an upper floor and a cellar; a hero goes up the stairs and the map goes after them', async ({ page, browser }) => {
  await login(page, DEMO_DM, env().demoPassword);
  const { code } = await post(page, '/api/rooms', { name: 'Emelet-próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  await tell(page, () => [{ type: 'resizeGrid', cols: 60, rows: 45 }]);
  page.on('dialog', (d) => void d.accept());
  await dmMode(page, 'Terep');
  await command(page, 'Pálya, háttér');
  await page.locator('.map-generator:visible summary', { hasText: 'épületek' }).click();
  const placer = page.locator('.area-placer:visible');
  await placer
    .getByRole('button', { name: /Fogadó/ })
    .first()
    .click();
  const canvas = placer.locator('.area-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * 0.45, y: box.height * 0.5 } });
  const row = placer.locator('.area-list li').first();
  await expect(row.getByRole('button', { name: /2\. emelet/ })).toHaveCount(0);
  await row.getByRole('button', { name: /Pince/ }).click();
  await row.getByRole('button', { name: /Emelet/ }).click();
  await row.getByRole('button', { name: /2\. emelet/ }).click();
  await expect(placer.locator('.area-frame.floor')).toHaveCount(3);
  await page.waitForTimeout(600); // the preview is drawn a little later
  await page.screenshot({ path: test.info().outputPath('generator.png') });
  await page.getByRole('button', { name: /Új terep \+ háttér/ }).click();
  await expect(page.locator('.map-generator:visible')).toContainText('Új terep és háttér kész', { timeout: 30_000 });
  await expect(page.locator('g.furniture[data-kind="stairsup"]')).toHaveCount(3);
  await expect(page.locator('g.furniture[data-kind="stairsdown"]')).toHaveCount(3);

  // the landscape is still 60 x 45, the floors lie in a strip on its right; built again, the strip takes the place of the old one
  await expect(placer).toContainText('a táj 60 × 45 mező marad');
  expect((await table(page)).size).toBe('77x45');
  const place = async () => {
    await page.getByRole('button', { name: /Területek a festett terepre/ }).click();
    await expect(page.locator('.map-generator:visible')).toContainText('A területek a pályán vannak', { timeout: 30_000 });
  };
  await place();
  expect((await table(page)).size).toBe('77x45');
  await expect(page.locator('g.furniture[data-kind="stairsup"]')).toHaveCount(3);
  await row
    .getByRole('button', { name: /Emelet/ })
    .first()
    .click();
  await row.getByRole('button', { name: /Pince/ }).click();
  await expect(placer.locator('.area-frame.floor')).toHaveCount(0);
  await place();
  await expect.poll(async () => (await table(page)).size).toBe('60x45');
  await expect(page.locator('g.furniture[data-kind="stairsup"]')).toHaveCount(0);
  await row.getByRole('button', { name: /Pince/ }).click();
  await row
    .getByRole('button', { name: /Emelet/ })
    .first()
    .click();
  await row.getByRole('button', { name: /2\. emelet/ }).click();
  await place();
  await expect.poll(async () => (await table(page)).size).toBe('77x45');
  await expect(page.locator('g.furniture[data-kind="stairsup"]')).toHaveCount(3);

  // a player's hero on the way up, with a follower of theirs
  const player = await otherPerson(browser);
  await login(player, 'Jaina_P', env().demoPassword);
  await post(player, `/api/rooms/${code}/join`);
  const { furniture, players } = await table(page);
  const up = furniture.find((f) => f.kind === 'stairsup' && f.link!.endsWith(':1'))!;
  const top = furniture.find((f) => f.link === up.link && f.id !== up.id)!;
  await tell(page, () => [{ type: 'addToken', token: { name: 'Hős', kind: 'pc', ownerId: players[0].id, q: up.q, r: up.r } }]);
  await player.goto(`/#${code}`);
  await player.reload();
  const go = player.getByRole('button', { name: /Fel a lépcsőn/ });
  await expect(go).toBeVisible();
  // look closely at the hero: the other floor is out of sight then
  const token = player.locator('g.token');
  const map = (await player.locator('svg.map').boundingBox())!;
  for (let i = 0; i < 12; i++) {
    const at = (await token.boundingBox())!;
    await player.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await player.mouse.wheel(0, -300);
    await player.waitForTimeout(120);
  }
  await player.screenshot({ path: test.info().outputPath('lent.png') });
  await go.click();
  await expect(player.getByRole('button', { name: /Le a lépcsőn/ })).toBeVisible();
  await expect(player.locator('.pl-log')).toContainText('felment a lépcsőn');
  await expect
    .poll(async () => {
      const at = (await token.boundingBox())!;
      return at.x > map.x && at.y > map.y && at.x + at.width < map.x + map.width && at.y + at.height < map.y + map.height;
    })
    .toBe(true);
  await player.waitForTimeout(700);
  await player.screenshot({ path: test.info().outputPath('fent.png') });
  await player.context().close();
  const after = await table(page);
  expect(after.furniture.find((f) => f.id === top.id)).toEqual(top);

  // the DM: the stairs show where they lead
  await page.keyboard.press('Escape');
  await page.screenshot({ path: test.info().outputPath('dm.png') });
});
