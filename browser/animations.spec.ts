import { expect, test, type Page } from '@playwright/test';
import { ADVENTURE, DEMO_DM, env, login, mapToken, openAdventure, otherPerson, party, tell } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

const HERO = 'Lyra Napfény';

/** How many animations run on the inner group of the hero's token. */
const running = (page: Page) =>
  mapToken(page, HERO)
    .locator(':scope > g')
    .evaluate((g) => g.getAnimations().length);

/** Click the reachable cell farthest from the hero, so the walk takes several steps. */
async function walkFar(page: Page): Promise<void> {
  const from = (await mapToken(page, HERO).locator('image.face').boundingBox())!; // (the demo heroes have pictures: no disc of their own)
  const cells = await page.locator('polygon.hex.reach').evaluateAll((list) =>
    list.map((p) => {
      const b = p.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }),
  );
  const far = (c: { x: number; y: number }) => Math.hypot(c.x - from.x - from.width / 2, c.y - from.y - from.height / 2);
  const to = cells.sort((a, b) => far(b) - far(a))[0];
  await page.mouse.click(to.x, to.y);
}

test('a move is walked, a hit raises its number for everyone, and the ✨ button switches both off', async ({ browser }) => {
  const dm = await otherPerson(browser);
  const jaina = await otherPerson(browser);
  try {
    await login(dm, DEMO_DM, env().demoPassword);
    await openAdventure(dm, ADVENTURE);
    await login(jaina, 'Jaina_P', env().demoPassword);
    await openAdventure(jaina, ADVENTURE);
    await party(dm, HERO).click();
    await expect(dm.locator('polygon.hex.reach').first()).toBeAttached();

    await walkFar(dm);
    await expect.poll(() => running(dm), { intervals: [30] }).toBeGreaterThan(0);
    await expect.poll(() => running(jaina), { intervals: [30] }).toBeGreaterThan(0);
    await expect.poll(() => running(dm)).toBe(0);

    await dm.locator('.hp-row + .btn-row button.dmg', { hasText: '-5' }).click();
    // both pages at once: the number is gone again in a second and a half
    await Promise.all([dm, jaina].map((page) => expect(page.locator('text.fx-num.damage')).toHaveText('−5')));
    await expect(dm.locator('text.fx-num')).toHaveCount(0);

    await dm.locator('.anim-toggle').click();
    await expect(dm.locator('.anim-toggle')).toHaveAttribute('aria-pressed', 'false');
    await walkFar(dm);
    await dm.locator('.hp-row + .btn-row button.heal', { hasText: '+5' }).click();
    await expect(jaina.locator('text.fx-num.heal')).toHaveText('+5');
    await expect(dm.locator('text.fx-num')).toHaveCount(0);
    expect(await running(dm)).toBe(0);
  } finally {
    await dm.context().close();
    await jaina.context().close();
  }
});

test('an arrow flies and says when it missed; a melee blow jumps at its target and a critical one is marked', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);

  // the first test walked the hero off, maybe behind a wall (total cover: no shot): back to open floor, four cells from Grommak
  await tell(page, (ids) => [
    { type: 'moveToken', id: ids['Lyra Napfény'], q: 0, r: 2 },
    {
      type: 'attack',
      attackerId: ids['Lyra Napfény'],
      targetId: ids['Grommak Vasököl'],
      custom: { bonus: 0, damage: '1d6', rangeFt: 600 },
      d20: [1],
      dmg: [[3]],
    },
  ]);
  await expect(page.locator('.fx-shot.arrow')).toBeAttached();
  await expect(page.locator('text.fx-num.miss')).toHaveText('Mellé');
  await expect(page.locator('.fx-shot')).toHaveCount(0); // the arrow is gone when it has arrived

  await tell(page, (ids) => [
    {
      type: 'attack',
      attackerId: ids['Vex Zsebes'],
      targetId: ids['Grommak Vasököl'],
      custom: { bonus: 0, damage: '1d6', rangeFt: 600 },
      d20: [20],
      dmg: [[3, 3]],
    },
  ]);
  await expect(page.locator('text.fx-num.damage.crit')).toBeAttached();
});

test('an area goes off over its cells, and the zone it leaves stays until it is ended', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  // aimed two cells from the hero, so it is on the map whatever the scene looks like
  const aim = await page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const code = location.hash.slice(1);
    const res = await fetch(`/api/rooms/${code}/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { ticket } = (await res.json()) as { ticket: string };
    const ws = new WebSocket(`ws://${location.host}/ws?code=${code}&ticket=${ticket}`);
    const tokens = await new Promise<{ name: string; q: number; r: number }[]>(
      (ok) => (ws.onmessage = (e) => ok(JSON.parse(e.data as string).view.battle.tokens)),
    );
    ws.close();
    const hero = tokens.find((t) => t.name === 'Lyra Napfény')!;
    return { q: hero.q + 2, r: hero.r };
  });
  await tell(page, (ids) => [{ type: 'cast', casterId: ids['Lyra Napfény'], spellId: 'wow-moonbeam', slot: 2, aim, free: true }]);
  await expect(page.locator('.fx-burst polygon').first()).toBeAttached();
  await expect(page.locator('.zone-group polygon.hex.zone').first()).toBeAttached();
  await expect(page.locator('.fx-burst')).toHaveCount(0); // the burst is over, the zone stays
  await expect(page.locator('.zone-group')).toHaveCount(1);

  await tell(page, (ids) => [{ type: 'updateToken', id: ids['Lyra Napfény'], patch: { conditions: [] } }]);
  await expect(page.locator('.zone-group.leaving')).toBeAttached();
  await expect(page.locator('.zone-group')).toHaveCount(0);
});
