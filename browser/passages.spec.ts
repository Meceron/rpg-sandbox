// Passages between scenes: made on the map of one scene with a cell picked on the other's, used by the DM when a hero stands on one.
import { expect, test, type Page } from '@playwright/test';
import { command, dmMode, env, login, otherPerson, tell } from './helpers';
import { ADMIN, ADMIN_PASSWORD } from './global-setup';

test.use({ baseURL: process.env.HEXA_BASE });
test.setTimeout(120_000);

const newScene = async (page: Page, name: string, biome: RegExp) => {
  await page.getByRole('button', { name: '+ Új jelenet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Új jelenet' });
  await dialog.getByLabel('A jelenet neve').fill(name);
  const select = dialog.locator('.place-details select').first();
  const option = (await select.locator('option').allTextContents()).find((t) => biome.test(t))!;
  await select.selectOption({ label: option.trim() });
  await dialog.getByLabel('Méret').selectOption('small');
  await dialog.getByRole('button', { name: 'Létrehozás és építés' }).click();
  await expect(page.locator('.builder-note')).toContainText('A pálya kész', { timeout: 45_000 });
};
const post = (page: Page, path: string, body: object = {}) =>
  page.evaluate(
    async ([to, json]) => {
      const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
      const res = await fetch(to, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: json });
      return (await res.json()) as { code: string };
    },
    [path, JSON.stringify(body)] as const,
  );
interface Seen {
  players: { id: string }[];
  battle: { passages: { q: number; r: number; to?: string }[]; tokens: { name: string; q: number; r: number }[] };
}
const table = (page: Page) =>
  page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const code = location.hash.slice(1);
    const res = await fetch(`/api/rooms/${code}/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { ticket } = (await res.json()) as { ticket: string };
    const ws = new WebSocket(`ws://${location.host}/ws?code=${code}&ticket=${ticket}`);
    const view = await new Promise<unknown>((ok) => (ws.onmessage = (e) => ok((JSON.parse(e.data as string) as { view: unknown }).view)));
    ws.close();
    return view;
  }) as Promise<Seen>;

test('two scenes are joined, a hero steps on the passage, the DM sends the party over and back', async ({ page, browser }) => {
  page.on('dialog', (d) => void d.accept());
  await login(page, ADMIN, ADMIN_PASSWORD);
  const { code } = await post(page, '/api/rooms', { name: 'Átjáró-próba', rulesetId: 'dnd5e-wow' });
  await page.goto(`/#${code}`);
  await page.reload();
  await dmMode(page, 'Jelenetek');
  await expect(page.getByRole('button', { name: 'Új átjáró' })).toBeDisabled(); // the table is no scene's map yet
  await command(page, 'Kaland');
  await newScene(page, 'Sötét barlang', /barlang/i);
  await page.getByRole('button', { name: 'Kész, vissza a kalandhoz' }).click();
  await newScene(page, 'Erdei tisztás', /erdő|rét/i);

  // on the map of the forest: click where it is, then pick where it leads
  await dmMode(page, 'Jelenet');
  await command(page, 'Új átjáró');
  await expect(page.locator('.stage-hint')).toContainText('ahol az átjáró van');
  const map = (await page.locator('svg.map').boundingBox())!;
  const dialog = page.getByRole('dialog', { name: 'Új átjáró' });
  await page.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
  await expect(dialog).toBeVisible();
  await dialog.getByPlaceholder('Barlangbejárat').fill('Sötét nyílás');
  await expect(dialog.getByRole('button', { name: 'Átjáró létrehozása' })).toBeDisabled();
  await dialog.getByLabel('Hová vezet').selectOption({ label: 'Sötét barlang' });
  const far = dialog.getByRole('group', { name: 'Hely a túloldalon' });
  await expect(far.locator('image')).toHaveCount(1);
  // a wall is refused, so look for a free cell around the middle
  await far.scrollIntoViewIfNeeded();
  const box = (await far.boundingBox())!;
  const create = dialog.getByRole('button', { name: 'Átjáró létrehozása' });
  for (let i = 0; i < 40 && (await create.isDisabled()); i++)
    await page.mouse.click(box.x + box.width * (0.25 + 0.1 * (i % 6)), box.y + box.height * (0.3 + 0.08 * Math.floor(i / 6)));
  await expect(create).toBeEnabled();
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('ablak.png') });
  await create.click();
  await expect(page.locator('.passage-mark .passage-name')).toHaveCount(1);
  await expect(page.locator('.passage-mark .passage-name')).toContainText('Sötét nyílás');
  await page.screenshot({ path: test.info().outputPath('epites.png') });
  await page.getByRole('button', { name: 'Kész, vissza a kalandhoz' }).click();

  // both scenes show it in the adventure's window
  await expect(page.locator('.passage-row')).toContainText('Sötét nyílás → Sötét barlang');
  await page.screenshot({ path: test.info().outputPath('kaland.png') });
  await page.locator('.modal .char-item', { hasText: 'Sötét barlang' }).click();
  await expect(page.locator('.passage-row')).toContainText('Sötét nyílás → Erdei tisztás');
  await page.locator('.modal .char-item', { hasText: 'Erdei tisztás' }).click();
  await page.getByRole('button', { name: 'Jelenet indítása' }).click();
  await page.getByRole('button', { name: '✕ Bezár' }).click();

  const player = await otherPerson(browser);
  await login(player, 'Jaina_P', env().demoPassword);
  await post(player, `/api/rooms/${code}/join`);
  const start = await table(page);
  const [at] = start.battle.passages;
  await tell(page, () => [
    { type: 'addToken', token: { name: 'Jaina', kind: 'pc', ownerId: start.players[0].id, q: at.q + 1, r: at.r } },
    { type: 'addToken', token: { name: 'Thrall', kind: 'pc', q: at.q + 2, r: at.r } },
    { type: 'addToken', token: { name: 'Farkas', kind: 'npc', hp: 4, maxHp: 11, q: at.q + 4, r: at.r } },
  ]);
  await player.goto(`/#${code}`);
  await player.reload();
  await expect(player.locator('.passage-mark .passage-name')).toHaveCount(1);
  const go = page.getByRole('button', { name: /Átlépés: Sötét barlang/ });
  await expect(go).toHaveCount(0);
  await tell(page, (ids) => [{ type: 'moveToken', id: ids.Jaina, q: at.q, r: at.r }]);
  await expect(go).toBeVisible();
  await expect(player.locator('.passage-note')).toContainText('Az átlépést a DM indítja');
  await page.screenshot({ path: test.info().outputPath('dm-gomb.png') });
  await player.screenshot({ path: test.info().outputPath('jatekos.png') });
  await go.click();

  await expect(player.locator('.pl-log')).toContainText('A csapat átment: Sötét nyílás → Sötét barlang');
  await expect(go).toHaveCount(0);
  const cave = await table(page);
  expect(cave.battle.tokens.map((t) => t.name).sort()).toEqual(['Jaina', 'Thrall']);
  expect(cave.battle.passages[0].to).toBe('Erdei tisztás');
  await page.waitForTimeout(800);
  await page.screenshot({ path: test.info().outputPath('dm-barlang.png') });
  await player.screenshot({ path: test.info().outputPath('jatekos-barlang.png') });

  // back from the panel, without anybody standing on it: the wolf is where it was
  await dmMode(page, 'Jelenetek');
  await command(page, 'Átjárók');
  await page.locator('.passage-row').getByRole('button', { name: 'Átlépés' }).click();
  await expect(player.locator('.pl-log')).toContainText('→ Erdei tisztás');
  const back = await table(page);
  expect(back.battle.tokens.find((t) => t.name === 'Farkas')).toMatchObject({ q: at.q + 4, r: at.r });
  await player.context().close();
});
