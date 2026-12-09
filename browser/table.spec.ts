import { expect, test } from '@playwright/test';
import { ADVENTURE, DEMO_DM, env, login, clickToken, mapToken, openAdventure, otherPerson, party } from './helpers';

test.use({ baseURL: process.env.HEXA_BASE });

test('the DM opens the demo adventure: the map, the party, the DM tools; selecting a hero shows its class features', async ({ page }) => {
  await login(page, DEMO_DM, env().demoPassword);
  await openAdventure(page, ADVENTURE);
  await expect(page.getByRole('button', { name: /Meghívó link/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Terep festése' })).toBeVisible();
  for (const hero of ['Lyra Napfény', 'Grommak Vasököl', 'Selene Hajnalfény', 'Vex Zsebes']) await expect(party(page, hero)).toBeVisible();

  // the rogue: Sneak Attack is listed (automatic), the short rest is offered
  await party(page, 'Vex Zsebes').click();
  const panel = page.locator('section.feature-panel');
  await expect(panel.getByRole('heading', { name: '⚔ Képességek' })).toBeVisible();
  await expect(panel.getByText('Sneak Attack')).toBeVisible();
  await expect(panel.getByRole('button', { name: /Pihenek/ })).toBeVisible();
  // a short rest goes through to the server and into the log
  await panel.getByRole('button', { name: /Pihenek/ }).click();
  await expect(page.getByText(/Vex Zsebes rövid pihenőt tart/)).toBeVisible();
});

test('a player sees the same table without the DM’s tools, and only their own hero’s features', async ({ browser }) => {
  const jaina = await otherPerson(browser);
  const thrall = await otherPerson(browser);
  try {
    await login(jaina, 'Jaina_P', env().demoPassword);
    await expect(jaina.locator('li.init-row', { hasText: ADVENTURE })).toBeVisible();
    await openAdventure(jaina, ADVENTURE);
    await expect(mapToken(jaina, 'Lyra Napfény')).toBeVisible();
    await expect(jaina.locator('.party-card')).toHaveCount(0); // the party list is the DM's
    await expect(jaina.getByRole('heading', { name: 'Terep festése' })).toHaveCount(0);
    await expect(jaina.getByRole('button', { name: /Bestiary/ })).toHaveCount(0);

    // her mage: Arcane Recovery is listed in her own panel
    await clickToken(jaina, 'Lyra Napfény');
    await expect(jaina.locator('section.feature-panel').getByText('Arcane Recovery')).toBeVisible();

    // another player selecting Lyra gets no panel of hers
    await login(thrall, 'Thrall_P', env().demoPassword);
    await openAdventure(thrall, ADVENTURE);
    await clickToken(thrall, 'Lyra Napfény');
    // (the click did select her: the token panel shows her, so the missing features panel means something)
    await expect(thrall.locator('section', { hasText: 'Sebesség:' }).first()).toContainText('Lyra Napfény');
    await expect(thrall.locator('section.feature-panel')).toHaveCount(0);
  } finally {
    await jaina.context().close();
    await thrall.context().close();
  }
});
