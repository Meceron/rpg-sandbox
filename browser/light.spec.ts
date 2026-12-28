// Light and dark on the battle map: the lights of a VTT file, the DM's own lamps, and what a player sees of it.
import { expect, test, type Page } from '@playwright/test';
import { DEMO_DM, command, dmMode, env, login, otherPerson, tell } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const darkness = (n: number) => `.map-cells path[fill-opacity="${n}"]`;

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

test('the DM makes it dark: the lights of the file shine, a torch is put down and put out, the player sees only what is lit', async ({ page, browser }) => {
  await login(page, DEMO_DM, env().demoPassword);
  // an adventure of its own: the other tests play the demo one by day
  const { code } = await post(page, '/api/rooms', { name: 'Fény-próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [1800, 720];
    const x = c.getContext('2d')!;
    x.fillStyle = '#8b7a65';
    x.fillRect(0, 0, 1800, 720);
    return c.toDataURL('image/png').split(',')[1];
  });
  const file = {
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 30, y: 12 }, pixels_per_grid: 60 },
    line_of_sight: [],
    lights: [{ position: { x: 27, y: 6 }, range: 4, intensity: 3 }],
    image,
  };
  page.on('dialog', (d) => void d.accept());
  await dmMode(page, 'Terep');
  await command(page, 'Pálya, háttér');
  const tools = page.locator('.bg-tools:visible');
  await tools.locator('.vtt-import input').setInputFiles({ name: 'Rét.dd2vtt', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(tools.locator('.grid-note')).toContainText('1 fény', { timeout: 30_000 });
  await expect(page.locator(darkness(0.62))).toHaveCount(0);

  await dmMode(page, 'Köd');
  await command(page, 'Sötét');
  await expect(page.locator('.map-hud')).toContainText('sötét');
  await expect(page.locator(darkness(0.62)).first()).toBeAttached();

  await tell(page, () => [{ type: 'addToken', token: { name: 'Hős', kind: 'pc', q: 2, r: 5 } }]);
  const player = await otherPerson(browser);
  await login(player, 'Jaina_P', env().demoPassword);
  await post(player, `/api/rooms/${code}/join`);
  await player.goto(`/#${code}`);
  await player.reload();
  await expect(player.locator('.map-hud')).toContainText('sötét');
  await expect(player.locator('g.furniture')).toHaveCount(0); // the unseen light is the DM's alone

  await expect(player.locator(darkness(0.42))).toHaveCount(0); // too far from the heroes to see

  // a torch beside the heroes
  await dmMode(page, 'Berendezés');
  await expect(page.locator('g.furniture[data-kind="glow"]')).toHaveCount(1); // the DM's mark, while arranging
  await page.getByRole('button', { name: 'Fények', exact: true }).click();
  await page.locator('.furniture-grid').getByRole('button', { name: 'Fáklya' }).click();
  const hero = (await page.locator('g.token circle').first().boundingBox())!;
  const at = { x: hero.x + hero.width * 1.7, y: hero.y + hero.height / 2 };
  await page.mouse.click(at.x, at.y);
  await expect(player.locator('g.furniture[data-kind="torch"]')).toHaveCount(1);
  await expect(player.locator(darkness(0.42)).first()).toBeAttached();
  await page.keyboard.press('Escape');
  await page.mouse.click(at.x, at.y);
  await page.getByRole('button', { name: 'Eloltás' }).click();
  await expect(player.locator('g.furniture.out[data-kind="torch"]')).toHaveCount(1);
  await expect(player.locator(darkness(0.42))).toHaveCount(0);

  // the hero takes a torch: it lights the way, and a flame stands on the token
  await dmMode(page, 'Játék');
  await page.locator('g.token circle').first().click({ force: true });
  await command(page, 'Fény');
  const light = page.locator('.light-panel:visible');
  await light.getByRole('button', { name: 'Fáklya' }).click();
  await expect(light).toContainText('40 lábra világít');
  await expect(player.locator('.tok-light[data-carries="torch"]')).toHaveCount(1);
  await expect(player.locator(darkness(0.42)).first()).toBeAttached();
  if (process.env.HEXA_SHOTS) {
    await page.screenshot({ path: `${process.env.HEXA_SHOTS}/dm.png` });
    await player.screenshot({ path: `${process.env.HEXA_SHOTS}/player.png` });
  }
  await light.getByRole('button', { name: 'Nincs' }).click();
  await expect(player.locator(darkness(0.42))).toHaveCount(0);
  await expect(light).toContainText('Sötétlátás: nincs');
  await light.getByRole('spinbutton').fill('60');
  await light.getByRole('spinbutton').press('Enter');
  await expect(light).toContainText('Sötétlátás: 60 láb');
  await expect(player.locator(darkness(0.42)).first()).toBeAttached();

  await dmMode(page, 'Köd');
  await command(page, 'Nappal');
  await expect(page.locator(darkness(0.62))).toHaveCount(0);
  await player.context().close();
});
