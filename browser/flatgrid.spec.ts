// A map picture with FLAT-TOP hexes in the world editor: the grid follows it, the picture stays upright, the water of the picture is read
// where it is, a creature goes to the hex that was clicked, and an adventure that gets there finds the same map.
import { expect, test, type Page } from '@playwright/test';
import { command, dmMode, login, otherPerson } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });

const [W, H, SIZE, X0, Y0] = [960, 720, 60, 30, 20];
const R = SIZE / Math.sqrt(3);
/** The middle of a drawn hex, in pixels of the picture. */
const hex = (col: number, row: number) => ({ x: X0 + col * 1.5 * R, y: Y0 + row * SIZE + (col % 2) * (SIZE / 2) });

const drawnMap = async (page: Page) => ({
  name: 'fekvo.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate(
      ([w, h, size, x0, y0, r]) => {
        const c = document.createElement('canvas');
        [c.width, c.height] = [w!, h!];
        const x = c.getContext('2d')!;
        x.fillStyle = '#7d8f4a';
        x.fillRect(0, 0, w!, h!);
        x.fillStyle = '#285abe'; // a lake in the upper left corner
        x.fillRect(0, 0, 300, 250);
        x.strokeStyle = '#46543a';
        x.lineWidth = 2;
        for (let col = -1; col < 22; col++)
          for (let row = -1; row < 14; row++) {
            x.beginPath();
            for (let i = 0; i < 7; i++)
              x.lineTo(
                x0! + col * 1.5 * r! + r! * Math.cos((i * Math.PI) / 3),
                y0! + row * size! + (Math.abs(col) % 2) * (size! / 2) + r! * Math.sin((i * Math.PI) / 3),
              );
            x.stroke();
          }
        return c.toDataURL('image/png').split(',')[1]!;
      },
      [W, H, SIZE, X0, Y0, R],
    ),
    'base64',
  ),
});

/** Where a point of the picture is on the screen. */
const onPage = async (page: Page, p: { x: number; y: number }) => {
  const b = (await page.locator('.map-cells image').first().boundingBox())!;
  return { x: b.x + (p.x / W) * b.width, y: b.y + (p.y / H) * b.height, scale: b.width / W, wide: b.width / b.height };
};
const middle = async (page: Page, what: string) => {
  const b = (await page.locator(what).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('the grid follows flat-top hexes: the map is shown upright and played on the drawn cells', async ({ page, browser }) => {
  page.on('dialog', (d) => void d.accept());
  await login(page, ADMIN, ADMIN_PASSWORD);
  await page.getByRole('button', { name: /Világszerkesztő/ }).click();
  const top = page.getByRole('button', { name: 'Inkább legfelülre' });
  if (await top.isVisible()) await top.click();
  await page.getByPlaceholder('Neve').fill('Fekvő rács');
  await page.locator('.map-new select').selectOption('battle');
  await page.getByRole('button', { name: '+ Térkép' }).click();
  await dmMode(page, 'Térkép');
  await command(page, 'Kép és rács');
  const tools = page.locator('.bg-tools:visible');
  await page
    .getByText('Kép feltöltése')
    .locator('input')
    .setInputFiles(await drawnMap(page));
  await expect(tools.locator('.grid-note')).toContainText('fekvő hatszögekkel', { timeout: 30_000 });
  await expect.poll(async () => (await onPage(page, hex(0, 0))).wide).toBeCloseTo(W / H, 2);

  // the entry point of a new map is its middle, and it stayed there
  const gate = await middle(page, '.entrance-mark polygon');
  const centre = await onPage(page, { x: W / 2, y: H / 2 });
  expect(Math.hypot(gate.x - centre.x, gate.y - centre.y) / (SIZE * centre.scale)).toBeLessThan(0.7);

  // the lake is read in the upper left corner, and nowhere else
  await tools.getByRole('button', { name: /Terep felismerése/ }).click();
  const water = page.locator('.minimap-ground path.t-water');
  const spread = async () => {
    const [lake, map] = [(await water.boundingBox())!, (await page.locator('.minimap-ground image').boundingBox())!];
    return [(lake.x + lake.width - map.x) / map.width, (lake.y + lake.height - map.y) / map.height];
  };
  await expect(tools).toContainText(/[1-9]\d* víz/);
  await expect.poll(async () => (await spread())[0]).toBeLessThan(0.42);
  expect((await spread())[1]).toBeLessThan(0.45);

  await dmMode(page, 'Lények');
  await command(page, 'Új token');
  await page.getByPlaceholder('Név', { exact: true }).fill('Strázsa');
  await page.getByRole('button', { name: '+ Hozzáad' }).click();
  await expect(page.locator('g.token')).toBeVisible();
  await page.keyboard.press('Escape');

  // it stands on a drawn hex, its name upright, and goes to the one that is clicked
  const disc = 'g.token circle.body';
  const start = await middle(page, disc);
  await page.mouse.click(start.x, start.y);
  for (const to of [hex(8, 7), hex(11, 5)]) {
    const want = await onPage(page, to);
    await page.mouse.click(want.x, want.y);
    await expect
      .poll(async () => {
        const at = await middle(page, disc);
        return Math.hypot(at.x - want.x, at.y - want.y) / (SIZE * want.scale);
      })
      .toBeLessThan(0.12);
  }
  const name = (await page.locator('g.token text.tok-initials').boundingBox())!;
  expect(name.width).toBeGreaterThan(name.height * 0.7);

  // an adventure that travels there
  const dm = await otherPerson(browser);
  await login(dm, ADMIN, ADMIN_PASSWORD);
  const code = await dm.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const res = await fetch('/api/rooms', { method: 'POST', headers, body: JSON.stringify({ name: 'Fekvő próba', rulesetId: 'dnd5e-wow' }) });
    return ((await res.json()) as { code: string }).code;
  });
  await dm.goto(`/#${code}`);
  await dm.reload();
  await dm.locator('.location-bar select').selectOption({ label: '⬡ Fekvő rács' });
  await expect(dm.locator('g.token')).toBeVisible();
  const [there, want] = [await middle(dm, disc), await onPage(dm, hex(11, 5))];
  expect(Math.hypot(there.x - want.x, there.y - want.y) / (SIZE * want.scale)).toBeLessThan(0.12);
  expect(want.wide).toBeCloseTo(W / H, 2);
  if (process.env.SHOT) {
    await dm.screenshot({ path: `${process.env.SHOT}/kaland.png` });
    await page.screenshot({ path: `${process.env.SHOT}/szerkeszto.png` });
  }
  await dm.close();

  await dmMode(page, 'Térkép');
  await command(page, 'Adatok');
  await page.getByRole('button', { name: 'Térkép törlése' }).click();
  await expect(page.locator('.map-pick', { hasText: 'Fekvő rács' })).toHaveCount(0);
});
