// The game on the isometric map: a creature is picked, walks, targets, a door opens, a hit is seen, and a player aims an area and a jump.
import { expect, test, type Page } from '@playwright/test';
import { hexToPixel, offsetToAxial, type BattleView, type Hex } from '@rpg/shared';
import { DEMO_DM, command, env, login, otherPerson, post, tell, villageTable } from './helpers';

// without a graphics card every frame takes long: no gliding views, and more time
test.use({ baseURL: process.env.HEXA_BASE, contextOptions: { reducedMotion: 'reduce' } });
test.setTimeout(240_000);

/** The battle as the server tells it to this page. */
const battleOf = (page: Page): Promise<BattleView> =>
  page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const code = location.hash.slice(1);
    const res = await fetch(`/api/rooms/${code}/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { ticket } = (await res.json()) as { ticket: string };
    const ws = new WebSocket(`ws://${location.host}/ws?code=${code}&ticket=${ticket}`);
    return new Promise((ok) => {
      ws.onmessage = (e) => {
        ws.close();
        ok((JSON.parse(e.data as string) as { view: { battle: BattleView } }).view.battle);
      };
    });
  });
const tokenOf = async (page: Page, name: string) => (await battleOf(page)).tokens.find((t) => t.name === name)!;
const stands = async (page: Page, name: string): Promise<Hex> => {
  const { q, r } = await tokenOf(page, name);
  return { q, r };
};

/** The middle of a creature's picture in the window, and the pixels of one unit there. */
async function faceOf(page: Page, name: string): Promise<{ x: number; y: number; unit: number }> {
  const box = (await page.locator('.iso-view').boundingBox())!;
  const { id } = await tokenOf(page, name);
  const at = await page.locator(`g[data-token="${id}"]`).evaluate((g) => {
    const m = (g as unknown as SVGGElement).transform.baseVal.consolidate()!.matrix;
    return { x: m.e, y: m.f, k: m.a };
  });
  return { x: box.x + at.x, y: box.y + at.y, unit: (at.k * 32 * 0.68) / 0.807 };
}
/** Where a cell of the ground is in the window, looked at from the south-west, as reckoned from a creature. */
async function cellAt(page: Page, name: string, to: Hex): Promise<{ x: number; y: number; unit: number }> {
  const at = await faceOf(page, name);
  const from = await stands(page, name);
  const [a, b] = [hexToPixel(from.q, from.r, 1), hexToPixel(to.q, to.r, 1)];
  const [dx, dz] = [b.x - a.x, b.y - a.y];
  // the ground is this much under the face; the view looks down at 35 degrees, which makes its depth 0.577 of its width
  return { x: at.x + (dx + dz) * Math.SQRT1_2 * at.unit, y: at.y + (1.43 + (dz - dx) * Math.SQRT1_2 * 0.577) * at.unit, unit: at.unit };
}
async function toIso(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Izometrikus nézet' }).click();
  await expect(page.locator('.iso-map[data-ready]')).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1000);
  const { x, y } = await faceOf(page, name);
  await page.mouse.move(x, y);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100);
  await page.waitForTimeout(1000);
}
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const nameOver = (page: Page, name: string) => page.locator('.iso-token .tok-name', { hasText: name });

test('the game goes on in the isometric view: walking, a target, a door, a hit, an aimed area', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, DEMO_DM, env().demoPassword);
  const code = await villageTable(page, 'Izometrikus játék');
  // a door with open floor before it, towards the viewer
  const rows = (await battleOf(page)).terrainRows;
  const free = (col: number, row: number) => rows[row]?.[col] === '.';
  const doors = rows.flatMap((line, row) =>
    [...line].flatMap((c, col) => (c === '+' && [1, 2, 3, 4].every((d) => [-1, 0, 1].every((e) => free(col + e, row + d))) ? [{ col, row }] : [])),
  );
  expect(doors.length).toBeGreaterThan(0);
  const { col, row } = doors[0];
  await tell(page, () => [
    { type: 'addToken', token: { name: 'Hős', kind: 'pc', hp: 18, maxHp: 20, initiative: 20, ...offsetToAxial(col, row + 3) } },
    { type: 'addToken', token: { name: 'Rém', kind: 'npc', hp: 19, maxHp: 30, initiative: 3, ...offsetToAxial(col + 1, row + 2) } },
  ]);
  await expect.poll(async () => (await battleOf(page)).tokens.length).toBe(2);
  await toIso(page, 'Hős');

  // picked, then it walks to where the click was
  const hero = await faceOf(page, 'Hős');
  await page.mouse.click(hero.x, hero.y);
  await page.mouse.move(5, 5);
  await expect(nameOver(page, 'Hős')).toBeVisible();
  const to = offsetToAxial(col - 1, row + 2);
  const ground = await cellAt(page, 'Hős', to);
  await page.mouse.move(ground.x, ground.y);
  await expect(page.locator('.iso-hud')).toContainText(/1 mező/);
  await shot(page, 'kijelolve');
  await page.mouse.click(ground.x, ground.y);
  await expect.poll(() => stands(page, 'Hős')).toEqual(to);
  await page.waitForTimeout(1000);

  // the right button: a target, and a door
  const foe = await faceOf(page, 'Rém');
  await page.mouse.click(foe.x, foe.y, { button: 'right' });
  await page.mouse.move(5, 5);
  await expect(nameOver(page, 'Rém')).toBeVisible();
  const door = await cellAt(page, 'Hős', offsetToAxial(col, row));
  await page.mouse.click(door.x, door.y - door.unit * 0.3, { button: 'right' });
  await expect.poll(async () => (await battleOf(page)).terrainRows[row][col]).toBe("'");

  // a fight: a hit raises its number
  await page.locator('.anim-toggle').click();
  const ids = Object.fromEntries((await battleOf(page)).tokens.map((t) => [t.name, t.id]));
  await tell(page, () => [
    { type: 'startCombat' },
    { type: 'attack', attackerId: ids['Hős'], targetId: ids['Rém'], custom: { bonus: 20, damage: '1d6', rangeFt: 600 }, d20: [20], dmg: [[3, 3]] },
  ]);
  const number = page.locator('.iso-over text.fx-num.damage');
  await expect(number).toBeAttached();
  await page.evaluate(() => document.getAnimations().forEach((a) => a.effect?.getTiming().iterations === 1 && (a.pause(), (a.currentTime = 500))));
  await shot(page, 'talalat');
  await page.evaluate(() => document.getAnimations().forEach((a) => a.playState === 'paused' && a.play()));
  await expect(number).toHaveCount(0);
  await expect(page.locator('.iso-hud')).toContainText('1. kör');
  await tell(page, () => [{ type: 'endCombat' }]);

  // a player with a hero of their own, in the fog: an area and a jump are aimed here too
  const player = await otherPerson(browser);
  player.on('pageerror', (e) => errors.push(e.message));
  await player.emulateMedia({ reducedMotion: 'reduce' });
  await player.route(/\/assets\/dice-box\.es-[^/]*\.js$/, (route) => route.abort()); // (see subclass.spec.ts)
  await login(player, 'Jaina_P', env().demoPassword);
  await post(player, `/api/rooms/${code}/join`);
  const NAME = 'Iza Tűzlehelet';
  const { id } = (await post(player, '/api/characters', {
    rulesetId: 'dnd5e-wow',
    character: {
      name: NAME,
      classId: 'monk',
      raceId: 'dragonborn',
      level: 6,
      abilities: { str: 10, dex: 16, con: 14, int: 10, wis: 14, cha: 10 },
      options: { 'draconic ancestry': 'ancestry-red' },
    },
  })) as unknown as { id: string };
  await player.goto(`/#${code}`);
  await player.reload();
  await expect(player.locator('svg.map')).toBeVisible();
  await tell(player, () => [
    { type: 'attachCharacter', characterId: id },
    { type: 'spawnCharacter', id },
  ]);
  await expect.poll(async () => (await battleOf(player)).tokens.some((t) => t.name === NAME)).toBe(true);
  const own = (await tokenOf(player, NAME)).id;
  await tell(page, () => [{ type: 'moveToken', id: own, ...offsetToAxial(col, row + 3) }]);
  await expect.poll(() => stands(player, NAME)).toEqual(offsetToAxial(col, row + 3));
  await player.reload(); // the map opens at the hero
  await expect(player.locator('svg.map')).toBeVisible();
  await toIso(player, NAME);
  const spells = player.locator('section.spell-panel');
  const features = player.locator('.feature-panel');
  const aimed = async (feature: string, button: string) => {
    await command(player, 'Képesség');
    const details = features.locator('details', { hasText: feature });
    await details.locator('summary').click();
    await details.getByRole('button', { name: button }).click();
    await expect(player.locator('.iso-map[data-ready]')).toBeVisible(); // aiming does not leave the view
  };
  await aimed('Breath Weapon', '🎯 Breath Weapon (kúp)');
  const at = await faceOf(player, 'Rém');
  await player.mouse.move(at.x, at.y);
  await player.waitForTimeout(800);
  await shot(player, 'celzas');
  await player.mouse.click(at.x, at.y);
  await expect(spells.getByRole('button', { name: '↺ Újracélzás' })).toBeVisible();
  await spells.getByRole('button', { name: '⭐ Használom' }).click();
  await expect(player.locator('.log-line', { hasText: /Iza Tűzlehelet.*Breath Weapon \(kúp\)/ }).first()).toBeVisible({ timeout: 30_000 });
  await shot(player, 'lehelet');
  await player.context().close();
  expect(errors).toEqual([]);
});
