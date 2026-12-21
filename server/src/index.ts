import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { existsSync, mkdirSync, rmSync, watch, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  defaultRulesetId,
  PACK_KINDS,
  PACK_LIMITS,
  getRuleset,
  hasRuleset,
  listRulesets,
  modules,
  isMundane,
  type PackKind,
  type ClientMsg,
  type ServerMsg,
  type WorldModule,
  withHistory,
  mergeSheet,
  lockProgress,
  keepChoices,
  lockSpells,
  summonChoices,
  isSpirit,
  spiritVariants,
  summonMaxCount,
} from '@rpg/shared';
import { fxForView, type MapFx } from './fx';
import { Store } from './store';
import { Accounts, AuthError } from './accounts';
import { AtlasError, DEFAULT_WORLD, atlasMapView, type AtlasStore } from './atlas';
import { Worlds } from './worlds';
import { ROLES, Roles, setRole, type Role } from './roles';
import { ensureAdmin } from './admin';
import { generatePassword } from './passwords';
import { buildInfo } from './buildinfo';
import { CatalogError, WorldCatalog, type EditableKind } from './worldcatalog';
import { SqliteBook } from './characters';
import {
  type Actor,
  type Room,
  UserError,
  actorFor,
  addLog,
  addMap,
  addPlayer,
  canSeeMapImage,
  canSeeAtlasImage,
  mapFileOf,
  worldOf,
  attackOptionsForActor,
  monsterOf,
  atlasImageFile,
  setAtlas,
  attachedIds,
  catalogOf,
  newId,
  refreshCharacterTokens,
  removeCharacterFromRoom,
  setCharacterBook,
  createRoom,
  engineFor,
  getCatalog,
  handleMessage,
  isBanned,
  kickPlayer,
  leaveRoom,
  newCode,
  unbanPlayer,
  roomUsesAtlasMap,
  setCatalog,
  setMapImage,
  usedMapFiles,
  familiarFormsOf,
  formOf,
  wildFormList,
} from './rooms';
import { buildView } from './roomView';
import { loadCatalog } from './catalog';
import { lexiconStatus } from './import/tools';
import { loadModuleEngines } from './modules';
import { ADVENTURE_FILE_LIMITS, AdventureFileError, exportAdventure, importAdventure, mergeAdventure, readAdventureFile } from './adventure-io';
import { MAX_PACKS, PackError, exportPack, packImages, installPack, listPacks, loadPacks, readPack, removePack, updatePack } from './packs';
import { ICON_LIMITS, IconPackError, iconPacksDir, installIconPack, listIconPacks, removeIconPack } from './iconpacks';
import { THEME_ZIP_BYTES, ThemePackError, installThemePack, listThemePacks, removeThemePack, themeAssetsDir } from './themepacks';
import { WorldBooksError, loadWorldBooks, saveWorldBooks, saveWorldSubclasses } from './worldbooks';
import { backupData, backupDue } from './backup';
import { openDb } from './db';
import { deletePortrait, readPortrait, savePortrait } from './portraits';
import { Tickets } from './tickets';
import { RateLimiter, limit, securityHeaders } from './ratelimit';
import { MAX_IMAGE_BYTES, MIME_BY_EXT, catalogImagesDir, detectImage, imageProblem, isSafeImageName, pruneUploads, uploadsDir } from './images';

await loadModuleEngines(); // the rule engines the module folders ship (the built-in 5e one registered itself)
const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = process.env.CLIENT_DIST ?? path.resolve(__dirname, '../../client/dist');

const packReport = loadPacks(DATA_DIR); // the worlds and lexicons installed from zip files (before the catalog is read)
loadWorldBooks(DATA_DIR); // the books the editors put together for a world
if (packReport.loaded.length) console.log(`Csomagok: ${packReport.loaded.join(', ')}`);
const store = new Store(DATA_DIR);
// The rules catalog = what the importer wrote + what world editors changed on top of it (see worldcatalog.ts).
const worldCatalog = new WorldCatalog(DATA_DIR);
/** The catalog pictures something still uses: the editors' own entries and the entries of the installed lexicon packs. */
// (the imported books' pictures too: the importers put the 5e.tools tokens into the same folder)
const usedCatalogPictures = (): Set<string> =>
  new Set([
    ...worldCatalog.usedImages(),
    ...packImages(DATA_DIR),
    ...[...importedCatalog.monsters, ...importedCatalog.items, ...importedCatalog.spells].map((e) => e.image).filter((f): f is string => !!f),
  ]);
let importedCatalog = loadCatalog(DATA_DIR);
const rebuildCatalog = () => setCatalog(worldCatalog.apply(importedCatalog));
rebuildCatalog();

// Reload the rules catalog when the importer writes a new file into DATA_DIR/catalog.
const catalogDir = path.join(DATA_DIR, 'catalog');
mkdirSync(catalogDir, { recursive: true });
let reloadTimer: NodeJS.Timeout | undefined;
watch(catalogDir, () => {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    importedCatalog = loadCatalog(DATA_DIR);
    rebuildCatalog();
  }, 400);
});
const app = express();
// Behind a reverse proxy (Caddy, Traefik, Cloudflare ...) the client IP comes in X-Forwarded-For: say how many proxies to trust
// (TRUST_PROXY=1), or leave it unset when the app faces the network itself. Without it every user behind a proxy would share one IP.
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
app.disable('x-powered-by');
app.use(securityHeaders());

// rate limits: a loose one for everything under /api, tight ones where abuse is cheap and expensive for us
const apiLimit = limit(new RateLimiter(240, 12)); // a burst of 240 (many pictures load at once), then 12 a second
// new accounts: SIGNUP_BURST (default 10) at once, then as many an hour for one IP: a group of friends at one home network can all sign up on
// one evening, a script that makes accounts cannot. The demo seed makes six accounts in a row on a fresh server (and an end-to-end test many
// more): start the server with a bigger SIGNUP_BURST for those. Behind a reverse proxy set TRUST_PROXY, or everybody is one address.
const SIGNUP_BURST = Math.max(1, Number(process.env.SIGNUP_BURST ?? 10) || 10);
const minutes = (sec: number): string => (sec < 90 ? 'egy-két perc' : `kb. ${Math.ceil(sec / 60)} perc`);
const signupLimit = limit(new RateLimiter(SIGNUP_BURST, SIGNUP_BURST / 3600), undefined, (wait, req) => {
  // the log says which address the server saw: behind a proxy without TRUST_PROXY that is the proxy's, the same for every player
  console.warn(`[limit] új fiók korlátozva: ${req.ip ?? '?'} (TRUST_PROXY=${process.env.TRUST_PROXY || 'nincs'}, óránként ${SIGNUP_BURST})`);
  return `Erről a hálózati címről túl sok új fiók készült az elmúlt órában (óránként legfeljebb ${SIGNUP_BURST}). Próbáld újra ${minutes(wait)} múlva, vagy kérd meg az admint, hogy hozza létre a fiókodat.`;
});
const lookupLimit = limit(new RateLimiter(20, 20 / 60)); // room code lookups and joins: guessing a code must be slow
const roomLimiter = new RateLimiter(10, 10 / 3600); // new adventures per user
const MAX_ACCOUNTS = Number(process.env.MAX_ACCOUNTS ?? 1000);
const MAX_ROOMS_PER_USER = 25;
app.use('/api', apiLimit);
app.use(express.json({ limit: '96kb' })); // a 150 x 150 terrain is ~23 KB of text rows

// ---------- accounts ----------

const accounts = new Accounts(DATA_DIR);
const roles = new Roles(DATA_DIR);
accounts.rolesOf = (username) => roles.rolesOf(username);
await ensureAdmin(accounts, DATA_DIR); // ADMIN_USERNAME / ADMIN_PASSWORD: the main administrator of a fresh install
const bearerToken = (req: express.Request): string => (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');

const authFail = (res: express.Response, e: unknown) => {
  if (e instanceof AuthError) return res.status(e.status).json({ error: e.message });
  console.error('auth error', e);
  return res.status(500).json({ error: 'Szerverhiba.' });
};

app.post('/api/auth/register', signupLimit, async (req, res) => {
  try {
    if (accounts.userCount() >= MAX_ACCOUNTS) throw new AuthError('A regisztráció most le van zárva (betelt a fiókok száma).', 403);
    res.json(await accounts.register(req.body?.username, req.body?.password));
  } catch (e) {
    authFail(res, e);
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    res.json(await accounts.login(req.body?.username, req.body?.password, req.ip ?? ''));
  } catch (e) {
    authFail(res, e);
  }
});

app.post('/api/auth/logout', (req, res) => {
  accounts.logout(bearerToken(req));
  res.json({ ok: true });
});

// the person's own e-mail address (information for now: nothing is sent; the Google sign-in will bring a verified one)
app.get('/api/auth/profile', (req, res) => {
  const user = accounts.authenticate(bearerToken(req));
  if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  res.json({ email: accounts.emailOf(user.id) });
});

app.put('/api/auth/email', (req, res) => {
  try {
    const user = accounts.authenticate(bearerToken(req));
    if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
    res.json({ email: accounts.setEmail(user.id, req.body?.email) });
  } catch (e) {
    authFail(res, e);
  }
});

// the person deletes their own account: the password again and the name typed in; an account that runs adventures first deletes those
app.delete('/api/auth/account', async (req, res) => {
  try {
    const user = accounts.authenticate(bearerToken(req));
    if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
    if (typeof req.body?.confirm !== 'string' || req.body.confirm.trim().toLowerCase() !== user.username.toLowerCase())
      return res.status(400).json({ error: 'A megerősítéshez írd be a felhasználóneved.' });
    if (!(await accounts.verifyUserPassword(user.id, req.body?.password))) return res.status(401).json({ error: 'A jelszó hibás.' });
    const block = accountBlock(user.id, user.username, false);
    if (block) return res.status(409).json({ error: block });
    removeAccount(user.id, user.username);
    console.log(`Fiók törölve: ${user.username} (maga)`);
    res.json({ ok: true });
  } catch (e) {
    authFail(res, e);
  }
});

app.post('/api/auth/password', async (req, res) => {
  try {
    const token = bearerToken(req);
    const user = accounts.authenticate(token);
    if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
    await accounts.changePassword(user.id, req.body?.oldPassword, req.body?.newPassword, token);
    res.json({ ok: true });
  } catch (e) {
    authFail(res, e);
  }
});

// A signed, expiring key for the pictures: an <img> cannot send the Authorization header, and the session token must never sit in
// an address (history, logs, a copied link). The key opens pictures only (see imageUser) and ends with the session.
app.post('/api/auth/image-key', (req, res) => {
  const k = accounts.imageKey(bearerToken(req));
  if (!k) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  res.json(k);
});

app.get('/api/auth/me', (req, res) => {
  const user = accounts.authenticate(bearerToken(req));
  if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  res.json(user);
});

// One place decides who a caller is in a room: an account (owner = DM, member = player) or a legacy room token.
const actorOf = (room: Room, token: string): Actor | null => actorFor(room, accounts.authenticate(token)?.id ?? null);

app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: store.size() }));
// which build runs (the footer of the pages shows it): the commit and when the image was built, nothing secret
app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(buildInfo());
});

// every loaded module's manifest (the client registers them before it draws anything)
// the worlds carry the books they are made of (an editor's list included)
app.get('/api/modules', (_req, res) =>
  res.json(modules.list().map((m) => (m.kind === 'world' && modules.booksOf(m.id).length ? { ...m, lexicons: modules.booksOf(m.id) } : m))),
);
// the books (lexicons) with how many entries of each kind they hold now
app.get('/api/lexicons', (_req, res) => res.json(lexiconStatus(modules, getCatalog())));
app.get('/api/rulesets', (_req, res) => res.json(listRulesets().map((r) => ({ id: r.id, name: r.name, description: r.description }))));

/** ?world=<id>: the world (setting) whose books the catalog includes; absent or unknown = the preset's own world. */
const worldParam = (req: express.Request): string | undefined => {
  const w = typeof req.query.world === 'string' ? req.query.world : '';
  return w && modules.get('world', w) ? w : undefined;
};

// Races/classes for the character sheet; the (large) bestiary is served separately.
// ?ruleset= limits it to that rulebook's races and classes (default: the default ruleset).
app.get('/api/catalog', (req, res) => {
  const ruleset = getRuleset(typeof req.query.ruleset === 'string' ? req.query.ruleset : defaultRulesetId());
  res.json({ ...catalogOf(ruleset.id, worldParam(req)), monsters: [], items: [], spells: [] });
});
// The spells of a ruleset (for the spell book of a sheet and for casting); a separate list: it is big, and only the casters need it.
app.get('/api/spells', (req, res) => {
  const ruleset = getRuleset(typeof req.query.ruleset === 'string' ? req.query.ruleset : defaultRulesetId());
  res.json(catalogOf(ruleset.id, worldParam(req)).spells);
});
// The bestiary is DM-only (stat blocks are spoilers): the DM token is sent as a Bearer header.
app.get('/api/rooms/:code/monsters', (req, res) => {
  const room = store.get(req.params.code);
  if (!room || actorOf(room, bearerToken(req))?.role !== 'dm') return res.status(403).json({ error: 'Csak a DM láthatja a bestiaryt.' });
  res.json(catalogOf(room.rulesetId, room.worldId).monsters);
});

// The attacks a token can make (a bestiary entry's attack actions, a character's weapons): for the DM and the token's owner.
app.get('/api/rooms/:code/tokens/:id/attacks', (req, res) => {
  const room = store.get(req.params.code);
  const actor = room ? authenticate(room, bearerToken(req)) : null;
  if (!room || !actor) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  try {
    res.json(attackOptionsForActor(room, actor, req.params.id));
  } catch (e) {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    throw e;
  }
});

// A summoning spell's stat blocks (Find Familiar, Find Steed, Conjure Animals ...): what its caster may pick. Only the short line of each, for anybody in the room.
app.get('/api/rooms/:code/summon-options', (req, res) => {
  const room = store.get(req.params.code);
  if (!room || !authenticate(room, bearerToken(req))) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  const cat = catalogOf(room.rulesetId, room.worldId);
  const spell = cat.spells.find((s) => s.id === req.query.spell);
  const caster = typeof req.query.caster === 'string' ? room.battle.tokens.find((t) => t.id === req.query.caster) : undefined;
  const familiar = caster ? familiarFormsOf(room, caster) : { forms: [], only: false };
  const choices = spell ? summonChoices(spell, cat.monsters, familiar.forms, familiar.only) : [];
  res.json(
    choices.map((m) => ({
      id: m.id,
      name: m.name,
      cr: m.cr,
      size: m.size,
      type: m.type,
      hp: m.hp,
      ac: m.ac,
      scales: isSpirit(m),
      maxCount: summonMaxCount(spell!, m),
      variants: spiritVariants(m),
    })),
  );
});
// Wild Shape: the beasts a druid's token may turn into (for its owner and the DM).
app.get('/api/rooms/:code/tokens/:id/forms', (req, res) => {
  const room = store.get(req.params.code);
  const actor = room ? authenticate(room, bearerToken(req)) : null;
  const t = room?.battle.tokens.find((x) => x.id === req.params.id);
  if (!room || !actor || !t || (actor.role !== 'dm' && t.ownerId !== actor.playerId)) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  res.json(wildFormList(room, t));
});
// The stat block of a summoned creature: for the DM and the summon's owner (a bestiary entry stays a spoiler for everything else).
app.get('/api/rooms/:code/tokens/:id/statblock', (req, res) => {
  const room = store.get(req.params.code);
  const actor = room ? authenticate(room, bearerToken(req)) : null;
  if (!room || !actor) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  const t = room.battle.tokens.find((x) => x.id === req.params.id);
  // the beast a druid is in is theirs to read too (and the DM's)
  const own = !!t && t.ownerId === actor.playerId;
  const may = t?.wild ? actor.role === 'dm' || own : !!t?.monsterId && (actor.role === 'dm' || (!!t.summon && own));
  if (!t || !may) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  const m = t.wild ? formOf(room, t) : monsterOf(room, t);
  if (!m) return res.status(404).json({ error: 'A szörny nincs a katalógusban.' });
  res.json(m);
});

app.post('/api/rooms', (req, res) => {
  // Adventures belong to an account: the creator is the DM.
  const user = requireUser(req, res);
  if (!user) return;
  if (!roomLimiter.take(user.id)) return res.status(429).json({ error: 'Túl sok új kaland egy órán belül, várj egy kicsit.' });
  if (store.all().filter((r) => r.ownerUserId === user.id).length >= MAX_ROOMS_PER_USER)
    return res.status(400).json({ error: `Legfeljebb ${MAX_ROOMS_PER_USER} kalandot vezethetsz egyszerre; törölj régieket.` });
  let code = newCode();
  while (store.get(code)) code = newCode();
  const rulesetId = String(req.body?.rulesetId ?? defaultRulesetId());
  const worldId = typeof req.body?.worldId === 'string' && req.body.worldId ? req.body.worldId : undefined;
  if (worldId && !modules.worldsFor(getRuleset(rulesetId).rulesModule).some((w) => w.id === worldId))
    return res.status(400).json({ error: 'Ezzel a szabálykönyvvel ez a világ nem játszható.' });
  const room = createRoom(code, String(req.body?.name ?? ''), rulesetId, user.id, worldId);
  store.put(room);
  res.json({ code: room.code });
});

// ---------- account characters ----------

const characterBook = new SqliteBook(DATA_DIR);
setCharacterBook(characterBook);

const requireUser = (req: express.Request, res: express.Response) => {
  const user = accounts.authenticate(bearerToken(req));
  if (!user) res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  return user;
};

/** A character changed (sheet edit, loot): refresh its tokens in every adventure it is part of and tell the tables. */
function propagateCharacter(characterId: string, exceptRoom?: Room): void {
  const c = characterBook.get(characterId);
  if (!c) return;
  for (const r of store.all()) {
    if (r === exceptRoom || !attachedIds(r).has(characterId)) continue;
    refreshCharacterTokens(r, c);
    store.touch(r);
    broadcast(r);
  }
}

app.get('/api/characters', (req, res) => {
  const user = requireUser(req, res);
  if (user) res.json(characterBook.byOwner(user.id));
});

app.post('/api/characters', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (characterBook.byOwner(user.id).length >= 30) return res.status(400).json({ error: 'Legfeljebb 30 karaktered lehet.' });
  const rulesetId = hasRuleset(String(req.body?.rulesetId)) ? String(req.body.rulesetId) : defaultRulesetId();
  // the world the character is made in (its books): one the rule system can be played in
  const wanted = String(req.body?.worldId ?? '');
  const worldId = wanted && modules.worldsFor(getRuleset(rulesetId).rulesModule).some((w) => w.id === wanted) ? wanted : undefined;
  const typed = engineFor({ rulesetId }).sanitizeCharacter(
    { ...req.body?.character, level: 1, xp: 0 },
    {
      // a new hero starts at the beginning
      id: newId(4),
      ownerId: user.id,
      rulesetId,
      ...(worldId ? { worldId } : {}),
    },
  );
  // the spells of the wizard keep to the class's table and the 1st level's slots, as a later save would
  const c = lockSpells({ ...typed, spells: [], spellPicks: undefined, prepared: undefined, pendingPrepared: undefined }, typed, catalogOf(rulesetId, worldId), {
    creating: true,
  });
  characterBook.put(c);
  res.json(c);
});

app.put('/api/characters/:id', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const existing = characterBook.get(req.params.id);
  if (!existing || existing.ownerId !== user.id) return res.status(404).json({ error: 'Nincs ilyen karakter.' });
  const catalog = catalogOf(existing.rulesetId, existing.worldId);
  const typed = engineFor(existing).sanitizeCharacter(keepChoices(existing, mergeSheet(req.body?.base, req.body?.character ?? {}, existing), catalog), {
    id: existing.id,
    ownerId: user.id,
    rulesetId: existing.rulesetId,
    ...(existing.worldId ? { worldId: existing.worldId } : {}),
    portrait: existing.portrait,
    previousFeats: existing.feats,
  });
  const saved = lockProgress(existing, typed, catalog);
  const kept = withHistory(existing, saved, { name: user.username });
  characterBook.put(kept);
  propagateCharacter(kept.id);
  res.json(kept);
});

// The character's picture: the owner uploads (the browser sends a small square image), it becomes the token's face everywhere.
const MAX_PORTRAIT_BYTES = 1024 * 1024;

app.post('/api/characters/:id/portrait', express.raw({ type: () => true, limit: MAX_PORTRAIT_BYTES }), (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const existing = characterBook.get(req.params.id);
  if (!existing || existing.ownerId !== user.id) return res.status(404).json({ error: 'Nincs ilyen karakter.' });
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'Üres fájl.' });
  const img = detectImage(body);
  if (!img) return res.status(400).json({ error: 'Csak PNG, JPG, GIF vagy WebP képet lehet feltölteni.' });
  {
    const bad = imageProblem(body, img);
    if (bad) return res.status(400).json({ error: bad });
  }
  const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
  savePortrait(DATA_DIR, file, body);
  const old = existing.portrait;
  characterBook.put({ ...existing, portrait: file });
  deletePortrait(DATA_DIR, old);
  propagateCharacter(existing.id);
  res.json({ portrait: file });
});

app.delete('/api/characters/:id/portrait', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const existing = characterBook.get(req.params.id);
  if (!existing || existing.ownerId !== user.id) return res.status(404).json({ error: 'Nincs ilyen karakter.' });
  deletePortrait(DATA_DIR, existing.portrait);
  const { portrait: _gone, ...rest } = existing;
  characterBook.put(rest);
  propagateCharacter(existing.id);
  res.json({ ok: true });
});

// Pictures are for logged-in users (the file names are random; the image key may come as ?k= because <img> cannot send headers).
app.get('/api/portraits/:file', (req, res) => {
  if (!imageUser(req)) return res.status(401).end();
  const picture = readPortrait(DATA_DIR, req.params.file);
  if (!picture) return res.status(404).end();
  res.setHeader('Content-Type', picture.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400'); // the file name changes with every new picture
  res.send(picture.data);
});

app.delete('/api/characters/:id', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const existing = characterBook.get(req.params.id);
  if (!existing || existing.ownerId !== user.id) return res.status(404).json({ error: 'Nincs ilyen karakter.' });
  characterBook.remove(existing.id); // (the book takes the picture with it)
  for (const r of store.all()) {
    if (removeCharacterFromRoom(r, existing.id)) {
      store.touch(r);
      broadcast(r);
    }
  }
  res.json({ ok: true });
});

// Adventures of the logged-in user: the ones they run and the ones they joined.
app.get('/api/me/rooms', (req, res) => {
  const user = accounts.authenticate(bearerToken(req));
  if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  const mine = store.all().filter((r) => r.ownerUserId === user.id || r.players[user.id]);
  res.json(
    mine.map((r) => ({
      code: r.code,
      name: r.name,
      rulesetId: r.rulesetId,
      role: r.ownerUserId === user.id ? 'dm' : 'player',
      owner: r.ownerUserId ? (accounts.getUser(r.ownerUserId)?.username ?? '?') : 'vendég',
      players: Object.keys(r.players).length,
    })),
  );
});

// Delete an adventure for good: only its owner (the DM). The table, its maps and pictures go; the characters stay with their owners.
app.delete('/api/rooms/:code', (req, res) => {
  const user = accounts.authenticate(bearerToken(req));
  if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ error: 'Nincs ilyen kaland.' });
  if (room.ownerUserId !== user.id) return res.status(403).json({ error: 'Csak a kaland gazdája (a DM) törölheti.' });
  dropRoom(room);
  res.json({ ok: true });
});

// Taking an adventure along (see adventure-io.ts): the DM downloads it as a .zip, anybody logged in can import such a file as a NEW
// adventure they run (also on another server).
app.get('/api/rooms/:code/export', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ error: 'Nincs ilyen kaland.' });
  if (room.ownerUserId !== user.id) return res.status(403).json({ error: 'Csak a kaland gazdája (a DM) viheti ki.' });
  try {
    const zip = exportAdventure(room, DATA_DIR);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="kaland-${room.code}.zip"`);
    res.send(zip);
  } catch (e) {
    if (e instanceof AdventureFileError) return res.status(e.status).json({ error: e.message });
    console.error('export failed', e);
    res.status(500).json({ error: 'A kivitel nem sikerült.' });
  }
});

let importBusy = false; // reading a file is synchronous work: one at a time
app.post('/api/rooms/import', express.raw({ type: () => true, limit: ADVENTURE_FILE_LIMITS.zipBytes }), (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  if (!roomLimiter.take(user.id)) return res.status(429).json({ error: 'Túl sok új kaland egy órán belül, várj egy kicsit.' });
  if (store.all().filter((r) => r.ownerUserId === user.id).length >= MAX_ROOMS_PER_USER)
    return res.status(400).json({ error: `Legfeljebb ${MAX_ROOMS_PER_USER} kalandot vezethetsz egyszerre; törölj régieket.` });
  if (importBusy) return res.status(429).json({ error: 'Egy másik kaland átvétele még tart, próbáld újra egy perc múlva.' });
  importBusy = true;
  let code = newCode();
  while (store.get(code)) code = newCode();
  try {
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || !body.length) throw new AdventureFileError('Üres fájl.');
    const { room, notes } = importAdventure(readAdventureFile(body), code, user.id, DATA_DIR);
    store.put(room);
    console.log(`Kaland átvéve: ${room.code} (${user.username})`);
    res.json({ code: room.code, name: room.name, notes });
  } catch (e) {
    rmSync(path.join(DATA_DIR, 'uploads', code), { recursive: true, force: true });
    if (e instanceof AdventureFileError) return res.status(e.status).json({ error: e.message });
    console.error('import failed', e);
    res.status(500).json({ error: 'Az átvétel nem sikerült.' });
  } finally {
    importBusy = false;
  }
});

// A player leaves an adventure (the invite key lets them back in); the DM cannot, they delete it.
app.post('/api/rooms/:code/leave', (req, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ error: 'Nincs ilyen kaland.' });
  try {
    leaveRoom(room, user.id);
  } catch (e) {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    throw e;
  }
  store.touch(room);
  for (const c of [...(conns.get(room.code) ?? [])]) {
    if (c.actor.playerId !== user.id) continue;
    send(c.ws, { type: 'error', message: 'Kiléptél a kalandból.' });
    c.ws.close(4002, 'left');
  }
  broadcast(room);
  res.json({ ok: true });
});

// Add an adventure file to an adventure that exists (the DM): the scenes, maps and journal are appended, nothing is replaced.
app.post('/api/rooms/:code/import', express.raw({ type: () => true, limit: ADVENTURE_FILE_LIMITS.zipBytes }), (req, res) => {
  const room = dmRoom(req, res);
  if (!room) return;
  if (importBusy) return res.status(429).json({ error: 'Egy másik kaland átvétele még tart, próbáld újra egy perc múlva.' });
  importBusy = true;
  let tempCode = newCode();
  while (store.get(tempCode)) tempCode = newCode();
  try {
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || !body.length) throw new AdventureFileError('Üres fájl.');
    const result = mergeAdventure(room, readAdventureFile(body), DATA_DIR, tempCode);
    addLog(
      room,
      `📥 Beolvasztva egy kaland-fájlból: ${result.added.scenes} jelenet, ${result.added.maps} térkép, ${result.added.journal} naplóbejegyzés.`,
      true,
    );
    store.touch(room);
    broadcast(room);
    res.json(result);
  } catch (e) {
    rmSync(path.join(DATA_DIR, 'uploads', tempCode), { recursive: true, force: true });
    if (e instanceof AdventureFileError) return res.status(e.status).json({ error: e.message });
    console.error('merge failed', e);
    res.status(500).json({ error: 'A beolvasztás nem sikerült.' });
  } finally {
    importBusy = false;
  }
});

// The DM removes a player (they cannot come back with the invite key) or lets a removed one back.
const dmRoom = (req: express.Request, res: express.Response) => {
  const user = requireUser(req, res);
  if (!user) return null;
  const room = store.get(req.params.code);
  if (!room) return void res.status(404).json({ error: 'Nincs ilyen kaland.' });
  if (room.ownerUserId !== user.id) return void res.status(403).json({ error: 'Ezt csak a kaland gazdája (a DM) teheti.' });
  return room;
};

app.post('/api/rooms/:code/kick', (req, res) => {
  const room = dmRoom(req, res);
  if (!room) return;
  const target = String(req.body?.userId ?? '');
  try {
    kickPlayer(room, target);
  } catch (e) {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    throw e;
  }
  store.touch(room);
  for (const c of [...(conns.get(room.code) ?? [])]) {
    if (c.actor.playerId !== target) continue;
    send(c.ws, { type: 'error', message: 'A DM eltávolított a kalandból.' });
    c.ws.close(4003, 'kicked');
  }
  broadcast(room);
  res.json({ ok: true });
});

app.post('/api/rooms/:code/unban', (req, res) => {
  const room = dmRoom(req, res);
  if (!room) return;
  try {
    unbanPlayer(room, String(req.body?.userId ?? ''));
  } catch (e) {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    throw e;
  }
  store.touch(room);
  broadcast(room);
  res.json({ ok: true });
});

// A legacy room (made before accounts) is taken over by whoever proves they hold its secret DM token.
app.post('/api/rooms/:code/claim', (req, res) => {
  const user = accounts.authenticate(bearerToken(req));
  const room = store.get(req.params.code);
  if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  if (!room) return res.status(404).json({ error: 'Nincs ilyen szoba.' });
  if (room.ownerUserId) return res.status(409).json({ error: 'Ennek a kalandnak már van gazdája.' });
  if (!room.dmToken || !req.body?.dmToken || req.body.dmToken !== room.dmToken) return res.status(403).json({ error: 'Hibás DM kulcs.' });
  room.ownerUserId = user.id;
  store.touch(room);
  res.json({ ok: true });
});

// A one-time ticket for opening the room's WebSocket (the token itself must not travel in a URL).
const tickets = new Tickets();
app.post('/api/rooms/:code/ws-ticket', (req, res) => {
  const user = accounts.authenticate(bearerToken(req));
  if (!user) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  const room = store.get(req.params.code);
  if (!room || !actorFor(room, user.id)) return res.status(403).json({ error: 'Nincs jogosultságod ehhez a kalandhoz.' });
  res.json({ ticket: tickets.issue(user.id, room.code) });
});

app.get('/api/rooms/:code', lookupLimit, (req, res) => {
  if (!requireUser(req, res)) return;
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ error: 'Nincs ilyen szoba.' });
  res.json({
    code: room.code,
    name: room.name,
    rulesetId: room.rulesetId,
    owner: room.ownerUserId ? (accounts.getUser(room.ownerUserId)?.username ?? null) : null,
  });
});

app.post('/api/rooms/:code/join', lookupLimit, (req, res) => {
  const room = store.get(req.params.code);
  if (!room) return res.status(404).json({ error: 'Nincs ilyen szoba.' });
  // The invite key admits the logged-in user as a player (the owner is the DM and needs no joining).
  const user = requireUser(req, res);
  if (!user) return;
  if (room.ownerUserId === user.id) return res.json({ role: 'dm' });
  if (isBanned(room, user.id)) return res.status(403).json({ error: 'A DM eltávolított ebből a kalandból, ezért nem csatlakozhatsz újra.' });
  if (!room.players[user.id] && Object.keys(room.players).length >= 12) return res.status(400).json({ error: 'A kaland megtelt.' });
  const fresh = !room.players[user.id];
  addPlayer(room, user.username, user.id);
  if (fresh) {
    store.touch(room);
    broadcast(room);
  }
  res.json({ role: 'player', playerId: user.id });
});

// ---------- world map images ----------

/** The session token, from the Authorization header only: it is never accepted in an address. */
const tokenOf = (req: express.Request): string => bearerToken(req);

/** Who asks for a picture: the session (a header, for fetch) or an image key (?k=, for <img>); the key opens nothing but pictures. */
function imageUser(req: express.Request) {
  return accounts.authenticate(bearerToken(req)) ?? accounts.authenticateImageKey(req.query.k);
}

// Upload (DM only): the body is the raw image. ?name= names a new map, ?mapId= replaces the image of an existing one.
app.post('/api/rooms/:code/maps', express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }), (req, res) => {
  const room = store.get(req.params.code);
  if (!room || actorOf(room, tokenOf(req))?.role !== 'dm') return res.status(403).json({ error: 'Csak a DM tölthet fel térképet.' });
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'Üres fájl.' });
  const img = detectImage(body);
  if (!img) return res.status(400).json({ error: 'Csak PNG, JPG, GIF vagy WebP képet lehet feltölteni.' });
  {
    const bad = imageProblem(body, img);
    if (bad) return res.status(400).json({ error: bad });
  }
  try {
    const dir = uploadsDir(DATA_DIR, room.code);
    const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
    writeFileSync(path.join(dir, file), body);
    const mapId = typeof req.query.mapId === 'string' ? req.query.mapId : '';
    let map;
    if (mapId) {
      setMapImage(room, mapId, file);
      map = room.world.maps.find((m) => m.id === mapId);
    } else {
      map = addMap(room, typeof req.query.name === 'string' ? req.query.name : '', file);
    }
    pruneUploads(dir, usedMapFiles(room)); // the replaced image is no longer referenced
    store.touch(room);
    broadcast(room);
    res.json({ id: map?.id, file });
  } catch (e) {
    pruneUploads(uploadsDir(DATA_DIR, room.code), usedMapFiles(room)); // do not keep a file that ended up unreferenced
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    console.error('upload failed', e);
    res.status(500).json({ error: 'A feltöltés nem sikerült.' });
  }
});

// Image download: <img> tags cannot send headers, so the image key may come as ?k=. Players only get shared maps.
app.get('/api/rooms/:code/maps/:mapId/image', (req, res) => {
  const room = store.get(req.params.code);
  const actor = room ? actorFor(room, imageUser(req)?.id ?? null) : null;
  const map = room?.world.maps.find((m) => m.id === req.params.mapId);
  const file = map && room ? mapFileOf(room, map) : null;
  if (!room || !actor || !map || !file || !canSeeMapImage(room, map, actor.role)) return res.status(404).end();
  if (!isSafeImageName(file)) return res.status(404).end();
  if (map.atlasId) return sendAtlasImage(res, worlds.atlas(worldOf(room)), file); // an imported map: its picture lives in the atlas
  res.setHeader('Content-Type', MIME_BY_EXT[file.split('.')[1]] ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400'); // the file name changes when the image is replaced (?v=)
  res.sendFile(path.join(uploadsDir(DATA_DIR, room.code), file));
});

// An atlas map's picture inside an adventure: the DM sees any, players only where the party is or has been.
app.get('/api/rooms/:code/atlas/:mapId/image', (req, res) => {
  const room = store.get(req.params.code);
  const actor = room ? actorFor(room, imageUser(req)?.id ?? null) : null;
  if (!room || !actor || !canSeeAtlasImage(room, req.params.mapId, actor.role)) return res.status(404).end();
  sendAtlasImage(res, worlds.atlas(worldOf(room)), atlasImageFile(room, req.params.mapId));
});

// Item catalog for the pickers. The DM gets everything; players only the mundane gear, so magic items stay a reward.
app.get('/api/rooms/:code/items', (req, res) => {
  const room = store.get(req.params.code);
  const actor = room ? authenticate(room, tokenOf(req)) : null;
  if (!room || !actor) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  const items = catalogOf(room.rulesetId, room.worldId).items;
  res.json(actor.role === 'dm' ? items : items.filter(isMundane));
});

// Items for the account's character sheets (outside any adventure): the mundane gear of a ruleset, for logged-in users.
app.get('/api/items', (req, res) => {
  if (!accounts.authenticate(bearerToken(req))) return res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
  const ruleset = getRuleset(typeof req.query.ruleset === 'string' ? req.query.ruleset : defaultRulesetId());
  res.json(catalogOf(ruleset.id, worldParam(req)).items.filter(isMundane));
});

// ---------- the atlas (global world, edited by world editors) ----------

const worlds = new Worlds(DATA_DIR);
setAtlas((worldId) => worlds.atlas(worldId).maps);

/** The world an atlas request is about: ?world=<module id> (default: the default world); null = no such world. */
function worldOfRequest(req: express.Request): AtlasStore | null {
  const id = typeof req.query.world === 'string' && req.query.world ? req.query.world : DEFAULT_WORLD;
  return worlds.has(id) ? worlds.atlas(id) : null;
}

/** The logged-in world editor, or a 401/403 answer. `image`: a picture route, where an image key (?k=) is enough. */
function requireEditor(req: express.Request, res: express.Response, image = false) {
  const user = image ? imageUser(req) : accounts.authenticate(tokenOf(req));
  if (!user) {
    res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
    return null;
  }
  if (!user.roles.includes('worldEditor')) {
    res.status(403).json({ error: 'Ehhez világszerkesztő jog kell.' });
    return null;
  }
  return user;
}

/** The logged-in admin, or a 401/403 answer. */
function requireAdmin(req: express.Request, res: express.Response) {
  const user = accounts.authenticate(tokenOf(req));
  if (!user) {
    res.status(401).json({ error: 'Nem vagy bejelentkezve.' });
    return null;
  }
  if (!user.roles.includes('admin')) {
    res.status(403).json({ error: 'Ehhez admin jog kell.' });
    return null;
  }
  return user;
}

/** Run an atlas edit: AtlasErrors become their HTTP status, everything else a 500. */
function atlasCall(res: express.Response, fn: () => unknown): void {
  try {
    res.json(fn());
  } catch (e) {
    if (e instanceof AtlasError) res.status(e.status).json({ error: e.message });
    else {
      console.error('atlas error', e);
      res.status(500).json({ error: 'Szerverhiba.' });
    }
  }
}

// every atlas route works on one world: ?world=<id> (default: azeroth)
/** The atlas of the requested world for an editor call, or the answer that says why not (nothing is returned then). */
function editorAtlas(req: express.Request, res: express.Response, image = false): AtlasStore | null {
  if (!requireEditor(req, res, image)) return null;
  const atlas = worldOfRequest(req);
  if (!atlas) res.status(404).json({ error: 'Nincs ilyen világ.' });
  return atlas;
}

app.get('/api/atlas', (req, res) => {
  const atlas = editorAtlas(req, res);
  if (atlas) res.json({ maps: atlas.views() });
});

app.post('/api/atlas/maps', (req, res) => {
  const atlas = editorAtlas(req, res);
  if (atlas) atlasCall(res, () => atlasMapView(atlas.create(req.body ?? {})));
});

app.put('/api/atlas/maps/:id', (req, res) => {
  const atlas = editorAtlas(req, res);
  if (atlas) atlasCall(res, () => atlasMapView(atlas.update(req.params.id, req.body ?? {})));
});

app.delete('/api/atlas/maps/:id', (req, res) => {
  const atlas = editorAtlas(req, res);
  if (!atlas) return;
  atlasCall(res, () => {
    const removed = atlas.remove(req.params.id);
    pruneUploads(atlas.imageDir, atlas.usedFiles());
    return { ok: true, id: removed.id };
  });
});

app.post('/api/atlas/maps/:id/pins', (req, res) => {
  const atlas = editorAtlas(req, res);
  if (atlas) atlasCall(res, () => atlas.addPin(req.params.id, req.body ?? {}));
});

app.put('/api/atlas/maps/:id/pins/:pinId', (req, res) => {
  const atlas = editorAtlas(req, res);
  if (atlas) atlasCall(res, () => atlas.updatePin(req.params.id, req.params.pinId, req.body ?? {}));
});

app.delete('/api/atlas/maps/:id/pins/:pinId', (req, res) => {
  const atlas = editorAtlas(req, res);
  if (atlas) atlasCall(res, () => (atlas.deletePin(req.params.id, req.params.pinId), { ok: true }));
});

// Image upload: the raw body is the picture (checked by its magic bytes, like the adventure maps).
app.post('/api/atlas/maps/:id/image', express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }), (req, res) => {
  const atlas = editorAtlas(req, res);
  if (!atlas) return;
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'Üres fájl.' });
  const img = detectImage(body);
  if (!img) return res.status(400).json({ error: 'Csak PNG, JPG, GIF vagy WebP képet lehet feltölteni.' });
  {
    const bad = imageProblem(body, img);
    if (bad) return res.status(400).json({ error: bad });
  }
  if (!atlas.get(req.params.id)) return res.status(404).json({ error: 'Nincs ilyen térkép.' });
  const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
  writeFileSync(path.join(atlas.imageDir, file), body);
  atlasCall(res, () => {
    atlas.setImage(req.params.id, file);
    pruneUploads(atlas.imageDir, atlas.usedFiles());
    return { id: req.params.id, file };
  });
});

app.get('/api/atlas/maps/:id/image', (req, res) => {
  const atlas = editorAtlas(req, res, true);
  if (atlas) sendAtlasImage(res, atlas, atlas.get(req.params.id)?.file);
});

function sendAtlasImage(res: express.Response, atlas: AtlasStore, file: string | null | undefined): void {
  if (!file || !isSafeImageName(file)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', MIME_BY_EXT[file.split('.')[1]] ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400'); // the file name changes when the image is replaced (?v=)
  res.sendFile(path.join(atlas.imageDir, file));
}

// ---------- data packs: worlds and lexicons from .zip files (world editors) ----------

// ---------- the admin: roles, accounts, backup ----------

/** What the admin screen shows: every account with its roles and how many adventures it runs. */
const adminView = () => ({
  users: accounts.listUsers().map((u) => ({
    ...u,
    roles: roles.granted(u.username),
    adventures: store.all().filter((r) => r.ownerUserId === u.id).length,
    characters: characterBook.byOwner(u.id).length,
  })),
  roles: ROLES,
});
const listAdmins = () => accounts.listUsers().filter((u) => roles.granted(u.username).includes('admin'));

app.get('/api/admin/users', (req, res) => {
  if (!requireAdmin(req, res)) return;
  res.json(adminView());
});

// the admin makes an account for somebody (no sign-up form, no limit of the form): a name, a password (or a generated one, shown once), an
// optional e-mail address and the roles to start with. Everything is checked before anything is made.
app.post('/api/admin/users', async (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  try {
    if (accounts.userCount() >= MAX_ACCOUNTS) throw new AuthError('A fiókok száma elérte a határt (MAX_ACCOUNTS).', 403);
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown; email?: unknown; roles?: unknown };
    const wanted = Array.isArray(body.roles) ? body.roles : [];
    if (wanted.some((r) => typeof r !== 'string' || !ROLES.includes(r as Role))) throw new AuthError('Ismeretlen szerep.');
    const generated = body.password === undefined || body.password === null || body.password === '';
    const password = generated ? generatePassword() : body.password;
    const user = await accounts.createUser(body.username as string, password as string, { email: body.email });
    for (const r of new Set(wanted as Role[])) setRole(DATA_DIR, user.username, r, true);
    console.log(`Fiók létrehozva: ${user.username} (${admin.username})`);
    res.json({ ...adminView(), created: { username: user.username, ...(generated ? { password } : {}) } });
  } catch (e) {
    authFail(res, e);
  }
});

app.put('/api/admin/roles', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const { username, role, on } = (req.body ?? {}) as { username?: unknown; role?: unknown; on?: unknown };
  if (typeof username !== 'string' || !accounts.hasUser(username)) return res.status(404).json({ error: 'Nincs ilyen felhasználó.' });
  if (typeof role !== 'string' || !ROLES.includes(role as Role)) return res.status(400).json({ error: 'Ismeretlen szerep.' });
  if (typeof on !== 'boolean') return res.status(400).json({ error: 'Add meg, hogy adod vagy veszed a szerepet (on).' });
  if (!on && role === 'admin' && listAdmins().length <= 1 && roles.granted(username).includes('admin'))
    return res.status(409).json({ error: 'Az utolsó admint nem veheted le: utána senki nem adhatna szerepet.' });
  setRole(DATA_DIR, username, role as Role, on);
  console.log(`Szerep: ${username} ${on ? '+' : '-'}${role} (${admin.username})`);
  res.json(adminView());
});

/** Tell the open connections of an account to go (its account is gone, or its password was reset). */
function dropConnections(userId: string, message: string): void {
  for (const set of conns.values())
    for (const c of [...set]) {
      if (c.actor.playerId !== userId) continue;
      send(c.ws, { type: 'error', message });
      c.ws.close(4003, 'account');
    }
}

/** Delete an adventure for good: the DM's delete route and the removal of an account use it. */
function dropRoom(room: Room): void {
  store.delete(room.code);
  rmSync(path.join(DATA_DIR, 'uploads', room.code), { recursive: true, force: true });
  // whoever is still in the room is told and let go
  for (const c of conns.get(room.code) ?? []) {
    send(c.ws, { type: 'error', message: 'Ezt a kalandot törölték.' });
    c.ws.close(4001, 'deleted');
  }
  conns.delete(room.code);
}

/** Why this account may not be removed now (null = it may): the last admin stays, and an account that runs adventures keeps them unless told to take them along. */
function accountBlock(userId: string, username: string, withAdventures: boolean): string | null {
  if (roles.granted(username).includes('admin') && listAdmins().length <= 1)
    return 'Az utolsó admin fiókot nem lehet törölni: előbb adj admin szerepet másnak.';
  const owned = store.all().filter((r) => r.ownerUserId === userId).length;
  if (owned && !withAdventures) return `A fiók még ${owned} kaland DM-je: előbb töröld ezeket a kalandokat.`;
  return null;
}

/**
 * Remove an account for good, and what belongs to it: the adventures it runs (only when asked: see accountBlock), its seat in the adventures
 * it plays in, its characters, its roles and its sessions.
 */
function removeAccount(userId: string, username: string): void {
  for (const room of store.all().filter((r) => r.ownerUserId === userId)) dropRoom(room);
  for (const room of store.all()) {
    if (!room.players[userId]) continue;
    try {
      leaveRoom(room, userId);
    } catch {
      /* not a member after all */
    }
    store.touch(room);
    broadcast(room);
  }
  for (const c of characterBook.byOwner(userId)) characterBook.remove(c.id);
  for (const r of roles.granted(username)) setRole(DATA_DIR, username, r, false);
  dropConnections(userId, 'A fiókot törölték.');
  accounts.deleteUser(userId);
}

// the admin sets a new (generated) password for somebody who lost theirs: it is shown once, every session of the account ends
app.post('/api/admin/users/:username/password', async (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const id = accounts.userIdOf(req.params.username);
  if (!id) return res.status(404).json({ error: 'Nincs ilyen felhasználó.' });
  const password = generatePassword();
  try {
    await accounts.adminSetPassword(id, password);
  } catch (e) {
    return authFail(res, e);
  }
  dropConnections(id, 'A jelszavadat az admin visszaállította: lépj be újra.');
  console.log(`Jelszó visszaállítva: ${req.params.username} (${admin.username})`);
  res.json({ password });
});

// the admin removes an account (and, when asked, the adventures it runs)
app.delete('/api/admin/users/:username', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const id = accounts.userIdOf(req.params.username);
  const user = id ? accounts.getUser(id) : null;
  if (!id || !user) return res.status(404).json({ error: 'Nincs ilyen felhasználó.' });
  const block = accountBlock(id, user.username, req.body?.withAdventures === true);
  if (block) return res.status(409).json({ error: block });
  removeAccount(id, user.username);
  console.log(`Fiók törölve: ${user.username} (${admin.username})`);
  res.json(adminView());
});

// a snapshot of the database (accounts, characters, adventures, atlases, roles ...): the admin keeps it OFF the server. The pictures are
// not in it (they come back from the zip packs and the uploads); a restore is copying the file over data/rpg.db with the server stopped.
app.get('/api/admin/backup', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const file = path.join(tmpdir(), `hexarpg-backup-${randomBytes(6).toString('hex')}.sqlite`);
  try {
    flushAll();
    openDb(DATA_DIR).exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const when = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
    console.log(`Adatbázis-mentés letöltve (${admin.username})`);
    res.download(file, `hexarpg-${when}.sqlite`, () => rmSync(file, { force: true }));
  } catch (e) {
    rmSync(file, { force: true });
    console.error('backup download failed', e);
    res.status(500).json({ error: 'A mentés nem sikerült.' });
  }
});

const packLimit = limit(new RateLimiter(12, 12 / 600)); // installing unpacks up to 200 MB: a few at a time (counted only for editors; a several-file upload goes one by one)
let packBusy = false; // one install at a time (reading a pack is synchronous work)
const editorOnly: express.RequestHandler = (req, res, next) => {
  if (requireEditor(req, res)) next();
};
const reloadCatalog = () => {
  importedCatalog = loadCatalog(DATA_DIR);
  rebuildCatalog();
  pruneUploads(catalogImagesDir(DATA_DIR), usedCatalogPictures()); // the pictures of a removed or replaced lexicon go
};
function packCall(res: express.Response, fn: () => unknown): void {
  try {
    res.json(fn());
  } catch (e) {
    if (e instanceof PackError) res.status(e.status).json({ error: e.message });
    else {
      console.error('pack error', e);
      res.status(500).json({ error: 'Szerverhiba.' });
    }
  }
}
const packKind = (v: string): PackKind | null => (PACK_KINDS.includes(v as PackKind) ? (v as PackKind) : null);

// the world editor's 📚 Szabályok tab: which books each world is made of
const worldBooksView = () => ({
  worlds: modules.list('world').map((w) => ({
    id: w.id,
    name: w.name,
    rules: (w as WorldModule).rules ?? [],
    books: modules.booksOf(w.id),
    custom: modules.hasOwnBooks(w.id),
    subclasses: modules.subclassesAllowed(w.id),
  })),
  lexicons: lexiconStatus(modules, getCatalog()).map(({ id, name, source, provides, rules, counts }) => ({ id, name, source, provides, rules, counts })),
});
app.get('/api/world-books', editorOnly, (_req, res) => res.json(worldBooksView()));
app.put('/api/world-books/:worldId', editorOnly, (req, res) => {
  try {
    saveWorldBooks(DATA_DIR, req.params.worldId, req.body?.books);
    console.log(`Világ-könyvek: ${req.params.worldId} (${requireUser(req, res)?.username ?? '?'})`);
    res.json(worldBooksView());
  } catch (e) {
    if (e instanceof WorldBooksError) return res.status(400).json({ error: e.message });
    console.error('world books error', e);
    res.status(500).json({ error: 'Szerverhiba.' });
  }
});

app.put('/api/world-books/:worldId/subclasses', editorOnly, (req, res) => {
  try {
    saveWorldSubclasses(DATA_DIR, req.params.worldId, req.body?.allowed !== false);
    console.log(`Világ-alosztályok: ${req.params.worldId} (${requireUser(req, res)?.username ?? '?'})`);
    res.json(worldBooksView());
  } catch (e) {
    if (e instanceof WorldBooksError) return res.status(400).json({ error: e.message });
    console.error('world subclasses error', e);
    res.status(500).json({ error: 'Szerverhiba.' });
  }
});

// theme picture packs (the pictures of a theme from a zip)
const themeCall = (res: express.Response, fn: () => unknown) => {
  try {
    res.json(fn());
  } catch (e) {
    if (e instanceof ThemePackError) return res.status(400).json({ error: e.message });
    console.error('theme pack error', e);
    res.status(500).json({ error: 'Szerverhiba.' });
  }
};
app.get('/api/theme-packs', editorOnly, (_req, res) => themeCall(res, () => listThemePacks(DATA_DIR)));
app.post('/api/theme-packs', editorOnly, express.raw({ type: () => true, limit: THEME_ZIP_BYTES }), (req, res) =>
  themeCall(res, () => installThemePack(DATA_DIR, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0))),
);
app.delete('/api/theme-packs/:theme', editorOnly, (req, res) =>
  themeCall(res, () => {
    removeThemePack(DATA_DIR, req.params.theme);
    return listThemePacks(DATA_DIR);
  }),
);

app.get('/api/packs', editorOnly, (_req, res) => res.json({ packs: listPacks(DATA_DIR), limits: PACK_LIMITS, max: MAX_PACKS }));

/** What an update needs to know of the server: a world's atlas, whether a room stands on one of its maps. */
const packUpdateHooks = (by: string) => ({
  atlasOf: (id: string) => worlds.atlas(id),
  mapInUse: (worldId: string, mapId: string) => store.all().some((r) => worldOf(r) === worldId && roomUsesAtlasMap(r, mapId)),
  by,
});

// the raw body is the zip file (?replace=1: update a pack installed before)
app.post('/api/packs', editorOnly, packLimit, express.raw({ type: () => true, limit: PACK_LIMITS.zipBytes }), (req, res) => {
  const user = requireEditor(req, res);
  if (!user) return;
  if (packBusy) return res.status(429).json({ error: 'Egy másik csomag telepítése még tart, próbáld újra egy perc múlva.' });
  packBusy = true;
  packCall(res, () => {
    try {
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || !body.length) throw new PackError('Üres fájl.');
      const pack = readPack(body);
      // ?replace=1 (the tab's several-file upload): a pack installed before is updated instead (the same as its ⬆ Frissítés)
      const m = pack.manifest;
      if (req.query.replace === '1' && modules.get(m.kind, m.id) && modules.isPack(m.kind, m.id)) {
        const info = updatePack(DATA_DIR, pack, packUpdateHooks(user.username));
        if (info.kind === 'lexicon') reloadCatalog();
        console.log(`Csomag frissítve: ${info.kind}:${info.id} (${user.username})`);
        return { ...info, updated: true };
      }
      const info = installPack(DATA_DIR, pack, user.username);
      if (info.kind === 'lexicon') reloadCatalog();
      console.log(`Csomag telepítve: ${info.kind}:${info.id} (${user.username})`);
      return info;
    } finally {
      packBusy = false;
    }
  });
});

// a newer version of an installed pack: the body is the zip, its pack.json must name the same kind and id
app.put('/api/packs/:kind/:id', editorOnly, packLimit, express.raw({ type: () => true, limit: PACK_LIMITS.zipBytes }), (req, res) => {
  const user = requireEditor(req, res);
  if (!user) return;
  const kind = packKind(req.params.kind);
  if (!kind) return res.status(404).json({ error: 'Nincs ilyen csomagfajta.' });
  if (packBusy) return res.status(429).json({ error: 'Egy másik csomag telepítése még tart, próbáld újra egy perc múlva.' });
  packBusy = true;
  packCall(res, () => {
    try {
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || !body.length) throw new PackError('Üres fájl.');
      const pack = readPack(body);
      if (pack.manifest.kind !== kind || pack.manifest.id !== req.params.id)
        throw new PackError(`Ez a csomag a(z) ${pack.manifest.kind}:${pack.manifest.id}-hez tartozik, nem ehhez: ${kind}:${req.params.id}.`, 409);
      const info = updatePack(DATA_DIR, pack, packUpdateHooks(user.username));
      if (info.kind === 'lexicon') reloadCatalog();
      console.log(`Csomag frissítve: ${info.kind}:${info.id} (${user.username})`);
      return info;
    } finally {
      packBusy = false;
    }
  });
});

app.delete('/api/packs/:kind/:id', editorOnly, (req, res) => {
  const kind = packKind(req.params.kind);
  if (!kind) return res.status(404).json({ error: 'Nincs ilyen csomagfajta.' });
  packCall(res, () => {
    removePack(DATA_DIR, kind, req.params.id, (worldId) => store.all().some((r) => worldOf(r) === worldId));
    if (kind === 'world') worlds.forget(req.params.id);
    else reloadCatalog();
    return { ok: true };
  });
});

app.get('/api/packs/:kind/:id/export', editorOnly, (req, res) => {
  const kind = packKind(req.params.kind);
  if (!kind) return res.status(404).json({ error: 'Nincs ilyen csomagfajta.' });
  try {
    const zip = exportPack(DATA_DIR, kind, req.params.id, (id) => worlds.atlas(id));
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.id.replace(/[^a-z0-9-]/g, '')}.zip"`);
    res.send(zip);
  } catch (e) {
    if (e instanceof PackError) res.status(e.status).json({ error: e.message });
    else {
      console.error('pack export error', e);
      res.status(500).json({ error: 'Szerverhiba.' });
    }
  }
});

// ---------- items and bestiary, edited by world editors ----------

const KIND_NAME: Record<EditableKind, string> = { items: 'tárgy', monsters: 'szörny', spells: 'varázslat' };

/** Editor call on the catalog: errors keep their status; afterwards every adventure uses the new catalog. */
function catalogCall(res: express.Response, fn: () => unknown): void {
  try {
    res.json(fn());
  } catch (e) {
    if (e instanceof CatalogError) res.status(e.status).json({ error: e.message });
    else {
      console.error('catalog error', e);
      res.status(500).json({ error: 'Szerverhiba.' });
    }
  }
}

for (const kind of ['items', 'monsters', 'spells'] as EditableKind[]) {
  const imported = (id: string) => importedCatalog[kind].some((e) => e.id === id);
  const current = (id: string) => getCatalog()[kind].find((e) => e.id === id);

  // everything, for every rulebook: editors work across rulesets
  app.get(`/api/world/${kind}`, (req, res) => {
    if (requireEditor(req, res)) res.json({ entries: getCatalog()[kind], edited: worldCatalog.editedIds()[kind] });
  });

  const save = (req: express.Request, res: express.Response, id: string | null) => {
    if (!requireEditor(req, res)) return;
    catalogCall(res, () => {
      const existing = id ? current(id) : undefined;
      if (id && !existing) throw new CatalogError(`Nincs ilyen ${KIND_NAME[kind]}.`, 404);
      const input = req.body?.entry ?? {};
      const saved =
        kind === 'items'
          ? worldCatalog.saveItem(input, existing as never)
          : kind === 'spells'
            ? worldCatalog.saveSpell(input, existing as never)
            : worldCatalog.saveMonster(input, existing as never);
      rebuildCatalog();
      return saved;
    });
  };
  app.post(`/api/world/${kind}`, (req, res) => save(req, res, null));
  app.put(`/api/world/${kind}/:id`, (req, res) => save(req, res, req.params.id));

  app.delete(`/api/world/${kind}/:id`, (req, res) => {
    if (!requireEditor(req, res)) return;
    catalogCall(res, () => {
      if (!current(req.params.id)) throw new CatalogError(`Nincs ilyen ${KIND_NAME[kind]}.`, 404);
      worldCatalog.remove(kind, req.params.id, new Set(importedCatalog[kind].map((e) => e.id)));
      pruneUploads(catalogImagesDir(DATA_DIR), usedCatalogPictures());
      rebuildCatalog();
      return { ok: true };
    });
  });

  // the entry's picture: upload (the raw body) and removal
  app.post(`/api/world/${kind}/:id/image`, express.raw({ type: () => true, limit: 2 * 1024 * 1024 }), (req, res) => {
    if (!requireEditor(req, res)) return;
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'Üres fájl.' });
    const img = detectImage(body);
    if (!img) return res.status(400).json({ error: 'Csak PNG, JPG, GIF vagy WebP képet lehet feltölteni.' });
    {
      const bad = imageProblem(body, img);
      if (bad) return res.status(400).json({ error: bad });
    }
    const entry = current(req.params.id);
    if (!entry) return res.status(404).json({ error: `Nincs ilyen ${KIND_NAME[kind]}.` });
    const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
    writeFileSync(path.join(catalogImagesDir(DATA_DIR), file), body);
    catalogCall(res, () => {
      worldCatalog.setImage(kind, entry, file);
      pruneUploads(catalogImagesDir(DATA_DIR), usedCatalogPictures());
      rebuildCatalog();
      return { id: entry.id, image: file };
    });
  });

  app.delete(`/api/world/${kind}/:id/image`, (req, res) => {
    if (!requireEditor(req, res)) return;
    catalogCall(res, () => {
      const entry = current(req.params.id);
      if (!entry) throw new CatalogError(`Nincs ilyen ${KIND_NAME[kind]}.`, 404);
      worldCatalog.setImage(kind, entry, null);
      pruneUploads(catalogImagesDir(DATA_DIR), usedCatalogPictures());
      rebuildCatalog();
      return { ok: true };
    });
  });

  // back to the imported original (or just gone, for an entry the editors made)
  app.post(`/api/world/${kind}/:id/reset`, (req, res) => {
    if (!requireEditor(req, res)) return;
    catalogCall(res, () => {
      if (!worldCatalog.reset(kind, req.params.id)) throw new CatalogError('Ezt nem módosították.', 409);
      pruneUploads(catalogImagesDir(DATA_DIR), usedCatalogPictures());
      rebuildCatalog();
      return { ok: true, restored: imported(req.params.id) };
    });
  });
}

// Item / monster pictures: any logged-in user (the file names are random and only appear in the catalog entries one may see).
app.get('/api/catalog-images/:file', (req, res) => {
  if (!imageUser(req)) return res.status(401).end();
  const file = req.params.file;
  if (!isSafeImageName(file)) return res.status(404).end();
  res.setHeader('Content-Type', MIME_BY_EXT[file.split('.')[1]] ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.join(catalogImagesDir(DATA_DIR), file), (err) => err && !res.headersSent && res.status(404).end());
});

// icon packs (the small pictures a spell can name): list, install (the same id replaces), remove
const iconCall = (res: express.Response, fn: () => unknown) => {
  try {
    res.json(fn());
  } catch (e) {
    if (e instanceof IconPackError) return res.status(e.status).json({ error: e.message });
    console.error('icon pack error', e);
    res.status(500).json({ error: 'Szerverhiba.' });
  }
};
app.get('/api/icon-packs', editorOnly, (_req, res) => iconCall(res, () => ({ packs: listIconPacks(DATA_DIR), limits: ICON_LIMITS })));
app.post('/api/icon-packs', editorOnly, packLimit, express.raw({ type: () => true, limit: ICON_LIMITS.zipBytes }), (req, res) =>
  iconCall(res, () => installIconPack(DATA_DIR, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0))),
);
app.delete('/api/icon-packs/:id', editorOnly, (req, res) =>
  iconCall(res, () => {
    removeIconPack(DATA_DIR, req.params.id);
    return { packs: listIconPacks(DATA_DIR), limits: ICON_LIMITS };
  }),
);
// the icons themselves (public like the theme pictures: the list of packs needs a sign-in, a picture does not)
app.use(
  '/icon-packs',
  express.static(iconPacksDir(DATA_DIR), {
    index: false,
    dotfiles: 'ignore',
    redirect: false,
    maxAge: '1d',
    setHeaders: (r) => r.setHeader('X-Content-Type-Options', 'nosniff'),
  }),
);
app.use('/icon-packs', (_req, res) => res.status(404).end()); // a missing icon is a 404, not the client's page

// the pictures of the installed theme packs (public, as a stylesheet asks for them with no sign-in), before the client's own files
app.use('/theme-assets', express.static(themeAssetsDir(DATA_DIR), { index: false, dotfiles: 'ignore', redirect: false }));

// Static client (production build)
if (existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^\/(?!api|ws).*/, (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
}

// JSON errors (e.g. an upload above the size limit) instead of Express' HTML page.
app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err.type === 'entity.too.large')
    return res
      .status(413)
      .json({ error: `A fájl túl nagy (legfeljebb ${Math.max(1, Math.round(((err as { limit?: number }).limit ?? 8 * 1048576) / 1048576))} MB).` });
  console.error(err);
  res.status(err.status ?? 500).json({ error: 'Szerverhiba.' });
});

// Backups: a dated copy of the documents when the server starts (if the newest is a day old) and then every six hours.
// BACKUP_KEEP (default 7) dated folders stay; BACKUP_IMAGES=1 adds the pictures; BACKUP_DISABLED=1 turns it off.
/** Write every pending change to the disk (before a backup, and at shutdown). */
function flushAll(): void {
  store.flush();
  accounts.flush();
  characterBook.flush();
  for (const a of worlds.opened()) a.flush();
  worldCatalog.flush();
}

function backupNow(): void {
  if (process.env.BACKUP_DISABLED === '1' || !backupDue(DATA_DIR)) return;
  try {
    flushAll();
    const r = backupData(DATA_DIR, { keep: Number(process.env.BACKUP_KEEP ?? 7), images: process.env.BACKUP_IMAGES === '1' });
    console.log(`Biztonsági mentés: ${r.dir}`);
  } catch (e) {
    console.error('A biztonsági mentés nem sikerült:', (e as Error).message);
  }
}
setTimeout(backupNow, 15_000).unref();
setInterval(backupNow, 6 * 3600_000).unref();

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

interface Conn {
  ws: WebSocket;
  actor: Actor;
  alive: boolean;
}
const conns = new Map<string, Set<Conn>>(); // room code -> connections

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/ws') return socket.destroy();
  const room = store.get(url.searchParams.get('code') ?? '');
  const userId = room ? tickets.redeem(url.searchParams.get('ticket'), room.code) : null;
  const actor = room && userId ? actorFor(room, userId) : null;
  if (!room || !actor) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => onConnect(room, actor, ws));
});

const authenticate = actorOf;

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function onlinePlayers(code: string): Set<string> {
  const s = new Set<string>();
  for (const c of conns.get(code) ?? []) if (c.actor.playerId) s.add(c.actor.playerId);
  return s;
}

function broadcast(room: Room, fx: MapFx[] = []): void {
  const set = conns.get(room.code);
  if (!set) return;
  const online = onlinePlayers(room.code);
  for (const c of set) {
    const view = buildView(room, c.actor, online);
    send(c.ws, { type: 'state', view, ...(fx.length ? { fx: fxForView(fx, view, c.actor) } : {}) });
  }
}

function onConnect(room: Room, actor: Actor, ws: WebSocket): void {
  const conn: Conn = { ws, actor, alive: true };
  if (!conns.has(room.code)) conns.set(room.code, new Set());
  conns.get(room.code)!.add(conn);
  ws.on('pong', () => (conn.alive = true));
  const msgLimiter = new RateLimiter(40, 20); // a burst of 40 messages, then 20 a second for this connection
  ws.on('message', (data) => {
    if (!msgLimiter.take('m')) return send(ws, { type: 'error', message: 'Túl gyorsan küldesz üzeneteket.' });
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data.toString());
      if (!msg || typeof msg.type !== 'string') throw new Error('bad');
    } catch {
      return send(ws, { type: 'error', message: 'Érvénytelen üzenet.' });
    }
    try {
      const fx = handleMessage(room, actor, msg);
      if (msg.type === 'deleteMap') pruneUploads(uploadsDir(DATA_DIR, room.code), usedMapFiles(room));
      // characters are shared between adventures: keep the other tables in sync
      if (msg.type === 'saveCharacter') propagateCharacter(msg.character.id, room);
      if (msg.type === 'awardLoot') propagateCharacter(msg.characterId, room);
      if (msg.type === 'rule' && msg.action === 'switchWeapons') {
        const id = (msg.payload as { id?: unknown }).id;
        const characterId = room.battle.tokens.find((t) => t.id === id)?.characterId;
        if (characterId) propagateCharacter(characterId, room);
      }
      store.touch(room);
      broadcast(room, fx);
    } catch (e) {
      if (e instanceof UserError) send(ws, { type: 'error', message: e.message });
      else {
        console.error('handler error', e);
        send(ws, { type: 'error', message: 'Szerverhiba.' });
      }
      // Re-sync the client so its UI does not drift after a rejected action.
      send(ws, { type: 'state', view: buildView(room, actor, onlinePlayers(room.code)) });
    }
  });
  ws.on('close', () => {
    conns.get(room.code)?.delete(conn);
    broadcast(room);
  });
  broadcast(room);
}

setInterval(() => {
  for (const set of conns.values())
    for (const c of set) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
}, 30_000).unref();

for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    flushAll();
    process.exit(0);
  });

server.listen(PORT, () => console.log(`RPG server on :${PORT}  (data: ${DATA_DIR})`));
