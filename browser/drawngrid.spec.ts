// A map picture with a hex grid drawn on it: the game's grid goes exactly on the drawn one, and stays there after a reload.
import { expect, test } from '@playwright/test';
import { DEMO_DM, command, dmMode, env, login } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('the battle grid follows the hex grid drawn on an uploaded map', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  // a green field with thin dark pointy-top hexes, 60 pixels wide
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 780;
    const x = c.getContext('2d')!;
    x.fillStyle = '#7d8f4a';
    x.fillRect(0, 0, 900, 780);
    x.strokeStyle = '#56643a';
    x.lineWidth = 2;
    const R = 60 / Math.sqrt(3);
    for (let row = 0; row < 18; row++)
      for (let col = -1; col < 17; col++) {
        x.beginPath();
        for (let i = 0; i < 7; i++)
          x.lineTo(30 + col * 60 + (row % 2) * 30 + R * Math.sin((i * Math.PI) / 3), 10 + row * 1.5 * R + R * Math.cos((i * Math.PI) / 3));
        x.stroke();
      }
    return c.toDataURL('image/png').split(',')[1];
  });
  // an adventure of its own: the demo's battle map belongs to the other tests
  const code = await page.evaluate(async (data) => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const headers = { Authorization: `Bearer ${token}` };
    const room = (await (
      await fetch('/api/rooms', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Rácspróba', rulesetId: 'dnd5e-wow' }),
      })
    ).json()) as { code: string };
    const body = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
    const up = await fetch(`/api/rooms/${room.code}/maps?name=${encodeURIComponent('Rajzolt rács')}`, { method: 'POST', headers, body });
    if (!up.ok) throw new Error(await up.text());
    return room.code;
  }, png);
  await page.goto(`/#${code}`);
  await page.reload();
  await dmMode(page, 'Terep');
  await command(page, 'Pálya, háttér');
  const tools = page.locator('.bg-tools:visible');
  await tools.getByRole('button', { name: /Pálya erről a térképről/ }).click();
  await expect(tools.locator('.grid-note')).toContainText('követi: 15 × 16 mező', { timeout: 30_000 });
  // the picture's place under the grid came back from the server: one hex of the game is 60 pixels of the picture
  const wide = () =>
    page
      .locator('image[href*="/maps/"]')
      .first()
      .evaluate((el) => Number(el.getAttribute('width')) / Number(el.getAttribute('height')));
  await expect.poll(wide).toBeCloseTo(900 / 780, 3);
  await page.reload();
  await expect.poll(wide).toBeCloseTo(900 / 780, 3);
});
