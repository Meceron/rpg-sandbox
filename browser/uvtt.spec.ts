// A Universal VTT file on the battle map: picture, grid, walls and doors in one step; then the DM opens the door and edits the walls.
import { expect, test } from '@playwright/test';
import { DEMO_DM, command, dmMode, env, login } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('a .dd2vtt file brings its walls and doors; the door opens, a wall is drawn and rubbed out', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  const { code, image } = await page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'VTT-próba', rulesetId: 'dnd5e-wow' }),
    });
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 480;
    const x = c.getContext('2d')!;
    x.fillStyle = '#6b5a45';
    x.fillRect(0, 0, 600, 480);
    return { code: ((await res.json()) as { code: string }).code, image: c.toDataURL('image/png').split(',')[1] };
  });
  await page.goto(`/#${code}`);
  await page.reload();
  const file = {
    format: 0.2,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 60 },
    line_of_sight: [
      [
        { x: 5.2, y: 0 },
        { x: 5.2, y: 3 },
      ],
      [
        { x: 5.2, y: 5 },
        { x: 5.2, y: 8 },
      ],
    ],
    portals: [
      {
        position: { x: 5.2, y: 4 },
        bounds: [
          { x: 5.2, y: 3 },
          { x: 5.2, y: 5 },
        ],
        closed: true,
      },
    ],
    image,
  };
  page.on('dialog', (d) => void d.accept());
  await dmMode(page, 'Terep');
  await command(page, 'Pálya, háttér');
  const tools = page.locator('.bg-tools:visible');
  await tools.locator('.vtt-import input').setInputFiles({ name: 'Fogadó.dd2vtt', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(tools.locator('.grid-note')).toContainText('2 faldarab, 1 ajtó', { timeout: 30_000 });
  await expect(page.locator('line.thin.wall')).toHaveCount(2);

  // a right click on the door opens it, with Shift it is bolted
  const door = page.locator('line.thin-hit');
  const middle = async () => {
    const b = (await door.boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  let at = await middle();
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(page.locator('line.thin.opendoor')).toHaveCount(1);
  at = await middle();
  await page.keyboard.down('Shift');
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await page.keyboard.up('Shift');
  await expect(page.locator('line.thin.lockeddoor')).toHaveCount(1);

  // draw a wall, then rub it out
  await command(page, 'Vékony falak');
  const walls = page.locator('.thin-tools:visible');
  await walls.getByRole('button', { name: 'Fal', exact: true }).click();
  await page.mouse.move(at.x + 60, at.y - 40);
  await page.mouse.down();
  await page.mouse.move(at.x + 90, at.y + 20, { steps: 4 });
  await page.mouse.move(at.x + 110, at.y + 40);
  await page.mouse.up();
  await expect(page.locator('line.thin.wall')).toHaveCount(3);
  await walls.getByRole('button', { name: /Törlés/ }).click();
  await page.mouse.click(at.x + 85, at.y);
  await expect(page.locator('line.thin.wall')).toHaveCount(2);
  await walls.getByRole('button', { name: /Nincs/ }).click();
  await page.reload();
  await expect(page.locator('line.thin')).toHaveCount(3);
});
