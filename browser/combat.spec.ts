import { expect, test } from '@playwright/test';
import { ADVENTURE, DEMO_DM, command, env, login, mapToken, openAdventure, otherPerson, party, tell } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('a fight on the table: the DM starts it, the mage casts Magic Missile in her turn from the spell panel, then passes the turn', async ({
  page,
  browser,
}) => {
  const jaina = await otherPerson(browser);
  try {
    await login(page, DEMO_DM, env().demoPassword);
    await openAdventure(page, ADVENTURE);
    // Lyra goes first: her initiative is set, the others roll theirs
    await tell(page, (ids) => [{ type: 'updateToken', id: ids['Lyra Napfény'], patch: { initiative: 40 } }]);
    await command(page, 'Sorrend');
    await page.getByRole('button', { name: '🎲 Dobás (hiányzóknak)' }).click();
    await page.locator('.dm-stage > .stage-fight').getByRole('button', { name: 'Harc indítása' }).click();
    // the DM's initiative panel: the round and whose turn it is
    const order = page.locator('section.panel', { has: page.getByRole('heading', { name: 'Kezdeményezés' }) });
    await expect(order.getByText('1. kör')).toBeVisible();
    await expect(order.locator('.init-row.turn')).toContainText('Lyra Napfény');
    await expect(page.locator('.turn-order .turn-face.turn')).toContainText('Lyra Napfény');

    // the player: her hero is selected by itself, the turn is hers
    await login(jaina, 'Jaina_P', env().demoPassword);
    await openAdventure(jaina, ADVENTURE);
    const endTurn = jaina.getByRole('region', { name: 'Parancsok' }).getByRole('button', { name: 'Kör vége' });
    await expect(endTurn).toBeVisible();
    await expect(jaina.locator('.turn-line')).toContainText('Te jössz!');
    await command(jaina, 'Varázslat');
    const spells = jaina.locator('section.spell-panel'); // the panel of the selected hero: Lyra's spells

    // Magic Missile on a creature in range: one target, a slot is spent, the log tells the table
    await spells
      .locator('label', { hasText: /^Varázslat/ })
      .locator('select')
      .first()
      .selectOption({ label: 'Magic Missile' });
    await spells.locator('.spell-targets label', { hasText: 'Grommak Vasököl' }).getByRole('checkbox').check();
    const firstLevel = spells.locator('.slot-lvl').first();
    const before = (await firstLevel.getAttribute('aria-label'))!;
    await spells.getByRole('button', { name: '✨ Kasztolás' }).click();
    await expect(jaina.locator('.log-line', { hasText: /Lyra Napfény.*Magic Missile/ }).first()).toBeVisible({ timeout: 30_000 });
    await expect(firstLevel).not.toHaveAttribute('aria-label', before);

    // in a small window the open panel leaves the one on turn in sight
    const size = jaina.viewportSize()!;
    await jaina.setViewportSize({ width: 1024, height: 768 });
    const right = async (sel: string) => {
      const b = (await jaina.locator(sel).boundingBox())!;
      return b.x + b.width;
    };
    await expect.poll(async () => (await jaina.locator('.drawer').boundingBox())!.x - (await right('.turn-order .turn-face.turn'))).toBeGreaterThanOrEqual(0);
    expect(await right('.turn-order')).toBeLessThanOrEqual((await jaina.locator('.drawer').boundingBox())!.x);
    await jaina.setViewportSize(size);

    // the turn passes on: her button goes, the bar marks someone else, and the DM sees the same
    await endTurn.click();
    await expect(endTurn).toHaveCount(0);
    await expect(jaina.locator('.turn-order .turn-face.turn')).not.toContainText('Lyra Napfény');
    await expect(order.locator('.init-row.turn')).not.toContainText('Lyra Napfény');
  } finally {
    await tell(page, () => [{ type: 'endCombat' }]);
    await jaina.context().close();
  }
});

test('HP, max HP and AC on the token panel: the DM types them over, a player only reads them on their own hero', async ({ page, browser }) => {
  const jaina = await otherPerson(browser);
  try {
    await login(jaina, 'Jaina_P', env().demoPassword);
    await openAdventure(jaina, ADVENTURE);
    await mapToken(jaina, 'Lyra Napfény').locator('circle').first().click({ force: true });
    await command(jaina, 'Állapot');
    const own = jaina.locator('.drawer section.panel:visible', { has: jaina.locator('h3', { hasText: 'Lyra Napfény' }) }).first();
    const hpRow = own.locator('.hp-row');
    await expect(hpRow).toBeVisible();
    await expect(hpRow.locator('input'), 'no field to type into').toHaveCount(0);
    await expect(own.getByRole('button', { name: '-5' }), 'no ± buttons').toHaveCount(0);

    await login(page, DEMO_DM, env().demoPassword);
    await openAdventure(page, ADVENTURE);
    await party(page, 'Lyra Napfény').click();
    await command(page, 'Adatlap');
    const dmPanel = page.locator('.drawer section.panel:visible', { has: page.locator('h3', { hasText: 'Lyra Napfény' }) });
    await expect(dmPanel.locator('.hp-row input')).toHaveCount(3); // HP, max HP, AC
    await expect(dmPanel.getByRole('button', { name: '-5' })).toBeVisible();
  } finally {
    await jaina.context().close();
  }
});
