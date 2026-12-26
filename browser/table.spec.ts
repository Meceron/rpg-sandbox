import { expect, test } from '@playwright/test';
import { ADVENTURE, DEMO_DM, command, dmMode, env, login, clickToken, mapToken, openAdventure, otherPerson, party } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('the DM opens the demo adventure: the map, the party, the DM tools; selecting a hero shows its class features', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await page.getByRole('button', { name: 'Menü' }).click();
  await expect(page.getByRole('button', { name: /Meghívó link/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Meghívó link/ })).toHaveCount(0);
  await dmMode(page, 'Terep');
  await expect(page.getByRole('region', { name: 'Parancsok' }).getByRole('button', { name: 'Nehéz terep' })).toBeVisible();
  await dmMode(page, 'Játék');
  for (const hero of ['Lyra Napfény', 'Grommak Vasököl', 'Selene Hajnalfény', 'Vex Zsebes']) await expect(party(page, hero)).toBeVisible();

  // the rogue: Sneak Attack is listed (automatic), the short rest is offered
  await party(page, 'Vex Zsebes').click();
  await command(page, 'Képesség');
  const panel = page.locator('section.feature-panel');
  await expect(panel.getByRole('heading', { name: '⚔ Képességek' })).toBeVisible();
  // the automatic features sit in one collapsed group: opening it shows them
  await expect(panel.getByText('Sneak Attack')).toBeHidden();
  await panel.getByText('Automatikus képességek').click();
  await expect(panel.getByText('Sneak Attack')).toBeVisible();
  // the two rests share a box of their own (the rogue casts nothing, the long rest is there too)
  await command(page, 'Pihenő');
  const rests = page.locator('section.rest-panel');
  await expect(rests.getByRole('button', { name: /Hosszú pihenő/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: /Pihenek/ })).toHaveCount(0);
  // a short rest goes through to the server and into the log
  await rests.getByRole('button', { name: /Pihenek/ }).click();
  await expect(page.locator('.log-feed').getByText(/Vex Zsebes rövid pihenőt tart/)).toBeVisible();
});

test('the DM’s grid, background picture and generator are one box with one size field', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await dmMode(page, 'Terep');
  await command(page, 'Pálya, háttér');
  const box = page.locator('section.panel', { has: page.getByRole('heading', { name: 'Pálya és háttér' }) });
  await expect(box).toHaveCount(1);
  // the three parts sit in it, in this order
  const parts = box.getByRole('heading', { level: 4 });
  await expect(parts).toHaveText(['Pálya mérete', 'Háttérkép', 'Háttér generálása']);
  // no box of its own for the picture any more
  await expect(page.getByRole('heading', { name: 'Háttérkép (harci pálya)' })).toHaveCount(0);
  // the size is asked once: the generator has no columns / rows fields, and "Alkalmaz" waits for a change
  await expect(box.getByText('Sorok', { exact: true })).toHaveCount(0);
  await expect(box.getByText('Oszlopok', { exact: true })).toHaveCount(0);
  await expect(box.getByRole('button', { name: 'Alkalmaz' })).toBeDisabled();
  await expect(box.getByText(/most: \d+ × \d+/)).toBeVisible();
  // the picture starts from the grid's rows (the button says so), the generator offers both flows
  await expect(box.getByText(/a pálya a fenti sorszámmal/i)).toBeVisible();
  await expect(box.getByRole('button', { name: /Háttér a festett terepből/ })).toBeVisible();
  await expect(box.getByRole('button', { name: /Új terep \+ háttér/ })).toBeVisible();
});

test('a player sees the same table without the DM’s tools, and only their own hero’s features', async ({ browser }) => {
  const jaina = await otherPerson(browser);
  const thrall = await otherPerson(browser);
  try {
    await login(jaina, 'Jaina_P', env().demoPassword);
    await expect(jaina.locator('li.init-row', { hasText: ADVENTURE })).toBeVisible();
    await openAdventure(jaina, ADVENTURE);
    await expect(mapToken(jaina, 'Lyra Napfény')).toBeVisible();
    // her own hero has a frame of its own, the party list holds the others
    await expect(jaina.getByRole('region', { name: 'Saját karakter' }).getByRole('heading', { name: 'Lyra Napfény' })).toBeVisible();
    await expect(party(jaina, 'Grommak Vasököl')).toBeVisible();
    await expect(party(jaina, 'Lyra')).toHaveCount(0);
    await expect(jaina.locator('.dm-console')).toHaveCount(0);
    await expect(jaina.getByRole('heading', { name: 'Pálya és háttér' })).toHaveCount(0);
    await expect(jaina.getByRole('button', { name: /Bestiary/ })).toHaveCount(0);

    // #10: her hero is selected by itself, the action bar is hers; the dice button stands with the others
    const bar = jaina.locator('.action-bar');
    await expect(bar).toHaveAttribute('aria-label', 'Lyra Napfény akciósávja');
    await expect(jaina.getByRole('region', { name: 'Parancsok' }).getByRole('button', { name: 'Kockák' })).toBeVisible();
    await expect(bar.locator('.action-owner')).toHaveText('Lyra Napfény');
    // its height: 50–75 px, set on its top edge (here by the keyboard)
    const sizer = bar.getByRole('separator', { name: 'Az akciósáv magassága' });
    await sizer.focus();
    for (let i = 0; i < 4; i++) await jaina.keyboard.press('ArrowUp');
    await expect(sizer).toHaveAttribute('aria-valuenow', '75');
    expect(Math.round((await bar.locator('button.action-slot').first().boundingBox())!.height)).toBe(75);

    // her mage: Arcane Recovery is listed in her own panel
    await command(jaina, 'Képesség');
    await expect(jaina.locator('section.feature-panel').getByText('Arcane Recovery')).toBeVisible();

    // another player selecting Lyra gets no panel of hers
    await login(thrall, 'Thrall_P', env().demoPassword);
    await openAdventure(thrall, ADVENTURE);
    await clickToken(thrall, 'Lyra Napfény');
    // (the click did select her: she has the frame of the selected, so the missing features mean something)
    await expect(thrall.getByRole('region', { name: 'Kijelölt lény' }).getByRole('heading', { name: 'Lyra Napfény' })).toBeVisible();
    await expect(thrall.getByText('Arcane Recovery')).toHaveCount(0);
    // the bar stays his own hero's, whatever he selected
    await expect(thrall.locator('.action-bar')).not.toHaveAttribute('aria-label', 'Lyra Napfény akciósávja');
    // and it says so: the name of whose bar it is stands at its start (not the selected Lyra's)
    await expect(thrall.locator('.action-bar .action-owner')).not.toHaveText('Lyra Napfény');
    await expect(thrall.locator('.action-bar .action-owner')).not.toBeEmpty();
  } finally {
    await jaina.context().close();
    await thrall.context().close();
  }
});

test('a player’s number keys press the actions of the bar on the marked target; the action under the pointer is explained in the corner', async ({
  browser,
}) => {
  const jaina = await otherPerson(browser);
  try {
    await login(jaina, 'Jaina_P', env().demoPassword);
    await openAdventure(jaina, ADVENTURE);
    const bar = jaina.locator('.action-bar');
    const first = bar.locator('.action-slot').first();
    await expect(bar.getByRole('button', { name: 'Ütés (fegyvertelen)' })).toBeVisible(); // her weapons have arrived, the order is final
    await expect(first.locator('.action-key')).toHaveText('1');
    const name = (await first.getAttribute('aria-label'))!;

    await first.hover();
    const tip = jaina.getByRole('tooltip');
    await expect(tip).toContainText(name);
    await expect(tip).toContainText('a találatra');
    await jaina.mouse.move(700, 300);
    await expect(tip).toHaveCount(0);

    // no target: the key does what the click does, it is refused with the reason
    await jaina.keyboard.press('1');
    await expect(bar.getByRole('alert')).toContainText(`${name}: előbb jelölj célpontot`);
    // while typing the digits are digits
    const roll = jaina.getByPlaceholder('pl. 2d6+3');
    await roll.fill('');
    await roll.press('2');
    await expect(roll).toHaveValue('2');
    await expect(bar.getByRole('alert')).toContainText(name);

    // a click looks at somebody; their frame makes them the target, and her hero is selected again
    await clickToken(jaina, 'Vex Zsebes');
    const looked = jaina.getByRole('region', { name: 'Kijelölt lény' });
    await looked.getByRole('button', { name: 'Célpont', exact: true }).click();
    await expect(looked).toHaveCount(0);
    const target = jaina.getByRole('region', { name: 'Célpont' });
    await expect(target).toContainText('Vex Zsebes');
    await expect(target).toContainText(/\d+ láb/);
    await expect(jaina.locator('.ring-target')).toHaveCount(1);
  } finally {
    await jaina.context().close();
  }
});

test('targeting on the map: a right click and T mark a target without selecting or moving, and the mark stays with its creature', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await party(page, 'Grommak Vasököl').click();
  const select = page.locator('section.attack-panel label', { hasText: 'Célpont' }).locator('select');
  const chosen = select.locator('option:checked');
  await expect(chosen).toHaveText('– válassz –');
  const foe = (hero: string) => mapToken(page, hero).locator('circle').first();

  await foe('Selene Hajnalfény').click({ button: 'right', force: true });
  await expect(chosen).toContainText('Selene');
  await expect(page.locator('.ring-target')).toHaveCount(1);
  await expect(page.locator('section.attack-panel')).toContainText('Grommak'); // the selection is left alone

  // the same again takes it back; T over a token does what the right click does
  await foe('Selene Hajnalfény').click({ button: 'right', force: true });
  await expect(chosen).toHaveText('– válassz –');
  await foe('Lyra Napfény').hover({ force: true });
  await page.keyboard.press('t');
  await expect(chosen).toContainText('Lyra');

  // another creature of the DM has its own (none yet), and the first one keeps its mark
  await party(page, 'Vex Zsebes').click();
  await expect(chosen).toHaveText('– válassz –');
  await party(page, 'Grommak Vasököl').click();
  await expect(chosen).toContainText('Lyra');
});

test('the action bar: one click acts on the marked target, a missing or wrong target is refused with the reason, actions can be hidden and put back', async ({
  page,
}) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await party(page, 'Grommak Vasököl').click();
  const bar = page.locator('.action-bar');
  const strike = bar.getByRole('button', { name: 'Ütés (fegyvertelen)' });
  await expect(strike).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Rohanás' })).toHaveCount(0); // the turn's actions come with the fight

  // no target: nothing is thrown, the bar says what to do
  await strike.click();
  await expect(bar.getByRole('alert')).toContainText('előbb jelölj célpontot');
  // the creature itself is no target of its own attack
  await mapToken(page, 'Grommak Vasököl').locator('circle').first().click({ button: 'right', force: true });
  await strike.click();
  await expect(bar.getByRole('alert')).toContainText('magadat nem támadhatod');

  // marked: the attack is made at once
  await mapToken(page, 'Vex Zsebes').locator('circle').first().click({ button: 'right', force: true });
  await strike.click();
  await expect(
    page
      .locator('.log-feed')
      .getByText(/Grommak Vasököl → Vex Zsebes \(Ütés/)
      .first(),
  ).toBeVisible({ timeout: 30_000 });

  // hidden with a right click, put back from the list; the order is kept in the browser
  const first = bar.locator('button.action-slot').first();
  const name = (await first.getAttribute('aria-label'))!;
  await first.click({ button: 'right' });
  await expect(bar.getByRole('button', { name, exact: true })).toHaveCount(0);
  await bar.getByRole('button', { name: /1 rejtett/ }).click();
  await bar.getByRole('button', { name: `＋ ${name}` }).click();
  await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
});
