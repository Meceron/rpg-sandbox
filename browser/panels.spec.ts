import { expect, test } from '@playwright/test';
import { ADVENTURE, DEMO_DM, command, dmMode, env, login, openAdventure, party } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('a box of the adventure screen folds to its title, and stays folded after a reload', async ({ page }) => {
  await login(page, 'Jaina_P', env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const box = page.locator('.panel', { has: page.getByRole('heading', { name: 'Napló & kockák' }) });
  await expect(box.locator('.log')).toBeVisible();
  await box.getByRole('heading', { name: 'Napló & kockák' }).click();
  await expect(box.locator('.log')).toBeHidden();
  await expect(box.getByRole('heading', { name: 'Napló & kockák' })).toBeVisible();

  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  await expect(box.locator('.log')).toBeHidden();
  await box.getByRole('heading', { name: 'Napló & kockák' }).click();
  await expect(box.locator('.log')).toBeVisible();
});

test('a box can be dragged to the other side and stays there after a reload', async ({ page }) => {
  await login(page, 'Jaina_P', env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const left = page.locator('aside.partybar');
  const title = page.getByRole('heading', { name: 'Kezdeményezés' });
  await expect(left.getByRole('heading', { name: 'Kezdeményezés' })).toHaveCount(0);
  // the left column is there only while a box is dragged, or when it holds one
  const data = await page.evaluateHandle(() => new DataTransfer());
  await title.dispatchEvent('dragstart', { dataTransfer: data });
  await expect(left).toBeVisible();
  await left.dispatchEvent('dragover', { dataTransfer: data });
  await left.dispatchEvent('drop', { dataTransfer: data });
  await expect(left.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();
  await expect(left.locator('.fold-head').first()).toHaveText('Kezdeményezés');

  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  await expect(left.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();
});

test('a box can be dropped into the strip under the map, which stays there after a reload', async ({ page }) => {
  await login(page, 'Jaina_P', env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const strip = page.locator('aside.footbar');
  // the strip is there only while a box is dragged, or when it holds one
  await expect(strip).toHaveCount(0);
  const data = await page.evaluateHandle(() => new DataTransfer());
  await page.getByRole('heading', { name: 'Kezdeményezés' }).dispatchEvent('dragstart', { dataTransfer: data });
  await expect(strip).toBeVisible();
  await strip.dispatchEvent('dragover', { dataTransfer: data });
  await strip.dispatchEvent('drop', { dataTransfer: data });
  await expect(strip.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();

  await page.reload();
  await expect(page.locator('svg.map')).toBeVisible();
  await expect(strip.getByRole('heading', { name: 'Kezdeményezés' })).toBeVisible();
});

test('the DM’s console: a mode puts its commands on the card, a command opens its panel over the map, Escape puts things down in order', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const drawer = page.locator('.drawer');
  const card = page.getByRole('region', { name: 'Parancsok' });
  await expect(drawer).toBeHidden();
  // nobody is selected: what acts on a creature waits; the log does not
  await expect(card.getByRole('button', { name: 'Támadás', exact: true })).toBeDisabled();
  await command(page, 'Napló');
  await expect(drawer.getByRole('heading', { name: 'Napló & kockák' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // a hero has no monster abilities: that button says so instead of opening an empty panel
  await party(page, 'Lyra Napfény').click();
  await expect(page.getByRole('region', { name: 'Kijelölve' }).getByRole('heading', { name: 'Lyra Napfény' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Szörny', exact: true })).toBeDisabled();
  await command(page, 'Támadás');
  await expect(drawer.locator('.attack-panel')).toBeVisible();

  // another mode: the drawer closes; the brush is put down by Escape and by leaving the mode
  await dmMode(page, 'Terep');
  await expect(drawer).toBeHidden();
  const map = page.locator('svg.map');
  await command(page, 'Fal');
  await expect(map).toHaveClass(/painting/);
  await page.keyboard.press('Escape');
  await expect(map).not.toHaveClass(/painting/);
  await command(page, 'Fal');
  await dmMode(page, 'Játék');
  await expect(map).not.toHaveClass(/painting/);
});

test('the minimap moves the big map, and its frame follows the zoom', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const view = page.locator('svg.map > g');
  const frame = page.locator('.minimap-frame');
  const whole = Number(await frame.getAttribute('width'));
  await page.locator('svg.map').hover();
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await expect.poll(async () => Number(await frame.getAttribute('width'))).toBeLessThan(whole * 0.7);
  const before = await view.getAttribute('transform');
  await page.locator('.minimap-marks').click({ position: { x: 40, y: 100 } });
  await expect(view).not.toHaveAttribute('transform', before!);
  // what was clicked is in the middle of the frame now
  const mid = await frame.boundingBox();
  const mini = (await page.locator('.minimap-marks').boundingBox())!;
  expect(Math.abs(mid!.x + mid!.width / 2 - (mini.x + 40))).toBeLessThan(3);
  expect(Math.abs(mid!.y + mid!.height / 2 - (mini.y + 100))).toBeLessThan(3);
});

test('zooming moves the ready drawing of the ground and draws none of its cells again; standing still close by gives a sharp one', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  const sheets = page.locator('.map-cells').first().locator('svg');
  await expect(sheets).toHaveCount(1);
  // every change of a drawing (a node or its outline) on the first sheet is counted; its place (style) may change
  await sheets.first().evaluate((svg) => {
    const w = window as unknown as { redrawn: number };
    w.redrawn = 0;
    new MutationObserver((list) => (w.redrawn += list.filter((m) => m.target !== svg || m.attributeName !== 'style').length)).observe(svg, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  });
  const place = await sheets.first().getAttribute('style');
  await page.locator('svg.map').hover();
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100);
  await expect(sheets).toHaveCount(2);
  expect(await sheets.first().getAttribute('style')).not.toBe(place);
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 100);
  await expect(sheets).toHaveCount(1);
  expect(await page.evaluate(() => (window as unknown as { redrawn: number }).redrawn)).toBe(0);
});

test('opening the table and a new line of the log leave the player’s column where it was; the home page shows the adventure’s name', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  const name = page.locator('li.init-row', { hasText: ADVENTURE }).locator('b');
  expect((await name.boundingBox())!.width).toBeGreaterThan(100);
  await page.evaluate(() => localStorage.clear());
  await login(page, 'Jaina_P', env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await expect(page.locator('.log-line').first()).toBeAttached();
  expect(await page.locator('.sidebar').evaluate((e) => e.scrollTop)).toBe(0);
  const log = page.locator('.log');
  expect(await log.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop)).toBeLessThan(2);
});
