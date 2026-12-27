import { expect, type Browser, type Page } from '@playwright/test';

/** The address of the test server and what the global setup made (the demo adventure, its players, the zips). */
export const env = () => ({
  base: process.env.HEXA_BASE!,
  inviteKey: process.env.HEXA_KEY!,
  demoPassword: process.env.HEXA_DEMO_PASSWORD!,
  zips: process.env.HEXA_ZIPS!,
});

export const DEMO_DM = 'Tirion_DM';
export const ADVENTURE = 'A Defias Testvériség árnyékában';

/** A name nobody had before in this run (3-24 characters). */
export const uniqueName = (prefix: string): string => `${prefix}_${Date.now().toString(36).slice(-6)}${Math.floor(Math.random() * 90 + 10)}`;

/** A second person at the table: a page of its own browser context with the same window and language as the others (browser.newPage() would not). */
export async function otherPerson(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: process.env.HEXA_BASE, viewport: { width: 1400, height: 900 }, locale: 'hu-HU' });
  return context.newPage();
}

/** The token of a hero on the map (a player selects theirs there: only the DM has the party list). The map shows the end of a long name, so the last word finds it. */
export const mapToken = (page: Page, hero: string) => page.locator('g.token', { hasText: hero.split(' ').pop()! });

/** Click a hero's token: the map takes the click itself (the tokens do not receive pointer events), so the click goes to the middle of the token's disc. */
export const clickToken = (page: Page, hero: string) => mapToken(page, hero).locator('circle').first().click({ force: true });

/** Open one of the DM's command modes (the tabs of the console: Játék, Terep, Berendezés, Lények, Köd, Kincsek, Jelenetek). */
export const dmMode = (page: Page, mode: string) => page.getByRole('group', { name: 'DM-módok' }).getByRole('button', { name: mode, exact: true }).click();

/** Press a button of the DM's command card (it acts at once, or opens its panel in the drawer). */
export const command = (page: Page, name: string) => page.getByRole('region', { name: 'Parancsok' }).getByRole('button', { name, exact: true }).click();

/** Select a hero in the party frames (over the map at the left, the DM's). */
export const party = (page: Page, hero: string) => page.locator('.party-card', { hasText: hero });

/** Sign in through the form and wait for the home page. */
export async function login(page: Page, name: string, password: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Felhasználónév').fill(name);
  await page.getByLabel('Jelszó', { exact: true }).fill(password);
  await page.locator('form').getByRole('button', { name: 'Belépés' }).click();
  await expect(page.getByRole('heading', { name: 'Kalandok' })).toBeVisible();
}

/** Make an account through the registration form and wait for the home page. */
export async function register(page: Page, name: string, password: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Regisztráció' }).click();
  await page.getByLabel('Felhasználónév').fill(name);
  await page.getByLabel('Jelszó', { exact: true }).fill(password);
  await page.getByLabel('Jelszó újra').fill(password);
  await page.getByRole('button', { name: 'Fiók létrehozása' }).click();
  await expect(page.getByRole('heading', { name: 'Kalandok' })).toBeVisible();
}

/** An adventure in the list of the home page. */
export const adventureRow = (page: Page, name: string) => page.locator('.room-row', { hasText: name });

/** Open the menu of the account on the home page. */
export const accountMenu = (page: Page) => page.getByRole('button', { name: /fiókja$/ }).click();

/** Pick an adventure on the home page by its name, enter it and wait for the map. */
export async function openAdventure(page: Page, name: string): Promise<void> {
  await adventureRow(page, name).first().locator('.home-pick').click();
  await page.getByRole('button', { name: 'Belépés a kalandba' }).click();
  await expect(page.locator('svg.map')).toBeVisible();
}

/** Send messages of the table over a connection of the page's own; the builder gets the ids of the tokens by their names. */
export async function tell(page: Page, build: (ids: Record<string, string>) => object[]): Promise<void> {
  const tokens = await page.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('rpg:auth')!) as { token: string };
    const code = location.hash.slice(1);
    const res = await fetch(`/api/rooms/${code}/ws-ticket`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    const { ticket } = (await res.json()) as { ticket: string };
    const ws = new WebSocket(`ws://${location.host}/ws?code=${code}&ticket=${ticket}`);
    (window as unknown as { table: WebSocket }).table = ws;
    return new Promise<{ id: string; name: string }[]>((ok) => (ws.onmessage = (e) => ok(JSON.parse(e.data as string).view.battle.tokens)));
  });
  await page.evaluate(
    (messages) => {
      const ws = (window as unknown as { table: WebSocket }).table;
      for (const m of messages) ws.send(JSON.stringify(m));
      setTimeout(() => ws.close(), 500);
    },
    build(Object.fromEntries(tokens.map((t) => [t.name, t.id]))),
  );
}
