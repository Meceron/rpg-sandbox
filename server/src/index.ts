import http from 'node:http';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, rmSync, watch, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  atlasBrief,
  defaultRulesetId,
  getRuleset,
  hasRuleset,
  listRulesets,
  modules,
  type SystemDef,
  isMundane,
  type ClientMsg,
  type ServerMsg,
  withHistory,
  mergeSheet,
  lockProgress,
  keepChoices,
  lockSpells,
  summonChoices,
  isSpirit,
  spiritVariants,
  summonMaxCount,
  FURNITURE_LIMITS,
} from '@rpg/shared';
import { fxForView, type MapFx } from './fx';
import { Store } from './store';
import { Accounts, AuthError } from './accounts';
import { DEFAULT_WORLD, type AtlasStore } from './atlas';
import { Worlds } from './worlds';
import { SceneTables } from './scenetable';
import { Workshops } from './workshop';
import { Roles, setRole } from './roles';
import { ensureAdmin } from './admin';
import { buildInfo } from './buildinfo';
import { WorldCatalog } from './worldcatalog';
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
  setPictureSource,
  attachedIds,
  getCharacterBook,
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
  setCatalog,
  setMapImage,
  homeOf,
  usedMapFiles,
  familiarFormsOf,
  formOf,
  wildFormList,
} from './rooms';
import { buildView } from './roomView';
import { heroNames, roomSummary } from './homeView';
import { loadCatalog } from './catalog';
import { lexiconStatus } from './import/tools';
import { loadModuleEngines } from './modules';
import { addFurnitureImage } from './furniture';
import { ADVENTURE_FILE_LIMITS, AdventureFileError, exportAdventure, importAdventure, mergeAdventure, readAdventureFile } from './adventure-io';
import { packImages, loadPacks } from './packs';
import { themeAssetsDir } from './themepacks';
import { loadWorldBooks } from './worldbooks';
import { RuleSystems } from './systems';
import { systemEdited } from './rules/generic';
import { backupData, backupDue } from './backup';
import { deletePortrait, readPortrait, savePortrait } from './portraits';
import { Tickets } from './tickets';
import { RateLimiter, limit, securityHeaders } from './ratelimit';
import { MAX_IMAGE_BYTES, MIME_BY_EXT, detectImage, imageProblem, isSafeImageName, pruneUploads, uploadsDir } from './images';
import { adminRoutes } from './routes/admin';
import { catalogRoutes } from './routes/catalog';
import { packsRoutes } from './routes/packs';
import { systemsRoutes } from './routes/systems';
import { atlasRoutes } from './routes/atlas';

await loadModuleEngines(); // the rule engines the module folders ship (the built-in 5e one registered itself)
const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = process.env.DATA_DIR ?? path.resolve(process.cwd(), 'data');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = process.env.CLIENT_DIST ?? path.resolve(__dirname, '../../client/dist');

const ruleSystems = new RuleSystems(DATA_DIR, (id) => ({
  adventures: store.all().filter((r) => r.rulesetId === id).length,
  characters: characterBook.withRuleset(id),
}));
ruleSystems.load(); // the rule systems made in the world editor (before the worlds that are played with them)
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
/** Read the importer's files again (a new file, an installed or removed lexicon pack) and rebuild the catalog on top of them. */
const reloadImported = () => {
  importedCatalog = loadCatalog(DATA_DIR);
  rebuildCatalog();
};
rebuildCatalog();

// Reload the rules catalog when the importer writes a new file into DATA_DIR/catalog.
const catalogDir = path.join(DATA_DIR, 'catalog');
mkdirSync(catalogDir, { recursive: true });
let reloadTimer: NodeJS.Timeout | undefined;
watch(catalogDir, () => {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(reloadImported, 400);
});
const app = express();
// Behind a reverse proxy (Caddy, Traefik, Cloudflare ...) the client IP comes in X-Forwarded-For: say how many proxies to trust
// (TRUST_PROXY=1), or leave it unset when the app faces the network itself. Without it every user behind a proxy would share one IP.
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
app.disable('x-powered-by');
app.use(securityHeaders());

// rate limits: a loose one for everything under /api, tight ones where abuse is cheap and expensive for us
// a burst of 240 (many pictures load at once), then 12 a second for one IP. The browser tests play many players from one address without a
// pause: they start the server with a bigger API_BURST.
const API_BURST = Math.max(1, Number(process.env.API_BURST ?? 240) || 240);
const apiLimit = limit(new RateLimiter(API_BURST, 12));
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
// room code lookups and joins: guessing a code must be slow (the browser tests enter an adventure more often than people do: a bigger LOOKUP_BURST)
const LOOKUP_BURST = Math.max(1, Number(process.env.LOOKUP_BURST ?? 20) || 20);
const lookupLimit = limit(new RateLimiter(LOOKUP_BURST, 20 / 60));
const roomLimiter = new RateLimiter(10, 10 / 3600); // new adventures per user
// the DM's own furniture pictures: a few uploads a minute; a map full of them loads at once for a whole table behind one address
const perMinuteLimit = (perMinute: number, error = 'Túl sok kép egyszerre, várj egy percet.') =>
  rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error },
  });
const mapUploadLimit = perMinuteLimit(60); // big pictures, and the generator's drawings
const furnitureUploadLimit = perMinuteLimit(30);
const furnitureImageLimit = perMinuteLimit(600);
const mapImageLimit = perMinuteLimit(600);
const sceneTableLimit = perMinuteLimit(60, 'Túl sok jelenetet nyitsz meg egyszerre, várj egy percet.');
const heroPictureLimit = perMinuteLimit(30);
const heroNamesLimit = perMinuteLimit(API_BURST, 'Túl sok kérés, várj egy percet.'); // asked at each opening of the home page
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
const actorOf = (room: Room, token: string): Actor | null => actorIn(room, accounts.authenticate(token));
/** The same for a known account: the table of the world editor is only for an editor (the role may have been taken away meanwhile). */
const actorIn = (room: Room, user: { id: string; roles: string[] } | null): Actor | null =>
  room.workshop && !user?.roles.includes('worldEditor') ? null : dmOnly(room, actorFor(homeOf(room), user?.id ?? null));
/** The table of a scene being built is for the DM of its adventure alone. */
const dmOnly = (room: Room, actor: Actor | null): Actor | null => (room.scene && actor?.role !== 'dm' ? null : actor);
/** An adventure, a table of the world editor, or one where a scene is built: what the routes of the playing field work on. The ones about an adventure (join, export ...) ask the store. */
const tableOf = (code: string): Room | undefined => store.get(code) ?? workshops.get(code) ?? sceneTables.get(code);
/** Something changed on the table: save it. */
const touch = (room: Room): void => {
  if (room.workshop) return workshops.save(room);
  if (room.scene) sceneTables.save(room);
  store.touch(homeOf(room));
};
/** Run something with the heroes this table sees: the ones where things are prepared have copies, an adventure the real library. */
const within = <T>(room: Room, fn: () => T): T => (room.scene ? sceneTables.within(room, fn) : workshops.within(room, fn));

app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: store.size() }));
// which build runs (the footer of the pages shows it): the commit and when the image was built, nothing secret
app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(buildInfo());
});

// every loaded module's manifest (the client registers them before it draws anything)
// the worlds carry the books they are made of (an editor's list included), the installed packs a mark
app.get('/api/modules', (_req, res) =>
  res.json(
    modules.list().map((m) => ({
      ...m,
      ...(m.kind === 'world' && modules.booksOf(m.id).length ? { lexicons: modules.booksOf(m.id) } : {}),
      ...(modules.isPack(m.kind, m.id) ? { pack: true } : {}),
    })),
  ),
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
  const room = tableOf(req.params.code);
  if (!room || actorOf(room, bearerToken(req))?.role !== 'dm') return res.status(403).json({ error: 'Csak a DM láthatja a bestiaryt.' });
  res.json(catalogOf(room.rulesetId, room.worldId).monsters);
});

// The attacks a token can make (a bestiary entry's attack actions, a character's weapons): for the DM and the token's owner.
app.get('/api/rooms/:code/tokens/:id/attacks', (req, res) => {
  const room = tableOf(req.params.code);
  const actor = room ? authenticate(room, bearerToken(req)) : null;
  if (!room || !actor) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  try {
    res.json(within(room, () => attackOptionsForActor(room, actor, req.params.id)));
  } catch (e) {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    throw e;
  }
});

// A summoning spell's stat blocks (Find Familiar, Find Steed, Conjure Animals ...): what its caster may pick. Only the short line of each, for anybody in the room.
app.get('/api/rooms/:code/summon-options', (req, res) => {
  const room = tableOf(req.params.code);
  if (!room || !authenticate(room, bearerToken(req))) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  const cat = catalogOf(room.rulesetId, room.worldId);
  const spell = cat.spells.find((s) => s.id === req.query.spell);
  const caster = typeof req.query.caster === 'string' ? room.battle.tokens.find((t) => t.id === req.query.caster) : undefined;
  const familiar = caster ? within(room, () => familiarFormsOf(room, caster)) : { forms: [], only: false };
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
  const room = tableOf(req.params.code);
  const actor = room ? authenticate(room, bearerToken(req)) : null;
  const t = room?.battle.tokens.find((x) => x.id === req.params.id);
  if (!room || !actor || !t || (actor.role !== 'dm' && t.ownerId !== actor.playerId)) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  res.json(within(room, () => wildFormList(room, t)));
});
// The stat block of a summoned creature: for the DM and the summon's owner (a bestiary entry stays a spoiler for everything else).
app.get('/api/rooms/:code/tokens/:id/statblock', (req, res) => {
  const room = tableOf(req.params.code);
  const actor = room ? authenticate(room, bearerToken(req)) : null;
  if (!room || !actor) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  const t = room.battle.tokens.find((x) => x.id === req.params.id);
  // the beast a druid is in is theirs to read too (and the DM's)
  const own = !!t && t.ownerId === actor.playerId;
  const may = t?.wild ? actor.role === 'dm' || own : !!t?.monsterId && (actor.role === 'dm' || (!!t.summon && own));
  if (!t || !may) return res.status(403).json({ error: 'Nincs jogosultságod.' });
  const m = t.wild ? within(room, () => formOf(room, t)) : monsterOf(room, t);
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

// the names that belong to them on the home page: race and class
app.get('/api/characters/names', heroNamesLimit, (req, res) => {
  const user = requireUser(req, res);
  if (user) res.json(characterBook.byOwner(user.id).map(heroNames));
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
    figure: existing.figure,
    previousFeats: existing.feats,
  });
  const saved = lockProgress(existing, typed, catalog);
  const kept = withHistory(existing, saved, { name: user.username });
  characterBook.put(kept);
  propagateCharacter(kept.id);
  res.json(kept);
});

// The character's pictures, uploaded by the owner (the browser sends a small image): the portrait is the token's face everywhere, the
// figure stands in the middle of the sheet.
const MAX_PORTRAIT_BYTES = 1024 * 1024;
type HeroPicture = 'portrait' | 'figure';

const savePicture =
  (kind: HeroPicture): express.RequestHandler<{ id: string }> =>
  (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const existing = characterBook.get(req.params.id);
    if (!existing || existing.ownerId !== user.id) return res.status(404).json({ error: 'Nincs ilyen karakter.' });
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'Üres fájl.' });
    const img = detectImage(body);
    if (!img) return res.status(400).json({ error: 'Csak PNG, JPG, GIF vagy WebP képet lehet feltölteni.' });
    const bad = imageProblem(body, img);
    if (bad) return res.status(400).json({ error: bad });
    const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
    savePortrait(DATA_DIR, file, body);
    characterBook.put({ ...existing, [kind]: file });
    deletePortrait(DATA_DIR, existing[kind]);
    propagateCharacter(existing.id);
    res.json({ [kind]: file });
  };

const dropPicture =
  (kind: HeroPicture): express.RequestHandler<{ id: string }> =>
  (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const existing = characterBook.get(req.params.id);
    if (!existing || existing.ownerId !== user.id) return res.status(404).json({ error: 'Nincs ilyen karakter.' });
    deletePortrait(DATA_DIR, existing[kind]);
    const rest = { ...existing };
    delete rest[kind];
    characterBook.put(rest);
    propagateCharacter(existing.id);
    res.json({ ok: true });
  };

const pictureBody = express.raw({ type: () => true, limit: MAX_PORTRAIT_BYTES });
app.post('/api/characters/:id/portrait', heroPictureLimit, pictureBody, savePicture('portrait'));
app.delete('/api/characters/:id/portrait', heroPictureLimit, dropPicture('portrait'));
app.post('/api/characters/:id/figure', heroPictureLimit, pictureBody, savePicture('figure'));
app.delete('/api/characters/:id/figure', heroPictureLimit, dropPicture('figure'));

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
  res.json(mine.map((r) => roomSummary(r, user.id, r.ownerUserId ? (accounts.getUser(r.ownerUserId)?.username ?? '?') : 'vendég')));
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
  const room = tableOf(req.params.code);
  if (!room || !actorIn(room, user)) return res.status(403).json({ error: 'Nincs jogosultságod ehhez a kalandhoz.' });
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
app.post('/api/rooms/:code/maps', mapUploadLimit, express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }), (req, res) => {
  const room = tableOf(req.params.code);
  if (!room || actorOf(room, tokenOf(req))?.role !== 'dm') return res.status(403).json({ error: 'Csak a DM tölthet fel térképet.' });
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'Üres fájl.' });
  const img = detectImage(body);
  if (!img) return res.status(400).json({ error: 'Csak PNG, JPG, GIF vagy WebP képet lehet feltölteni.' });
  {
    const bad = imageProblem(body, img);
    if (bad) return res.status(400).json({ error: bad });
  }
  if (room.workshop) {
    // the one picture of the world editor's table is that of the atlas map
    const atlas = worlds.atlas(worldOf(room));
    if (!atlas.get(room.workshop.mapId)) return res.status(404).json({ error: 'Nincs ilyen térkép.' });
    const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
    writeFileSync(path.join(atlas.imageDir, file), body);
    atlas.setImage(room.workshop.mapId, file);
    pruneUploads(atlas.imageDir, atlas.usedFiles());
    atlasChanged(atlas.worldId);
    return res.json({ id: room.workshop.mapId, file });
  }
  try {
    const dir = uploadsDir(DATA_DIR, homeOf(room).code);
    const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
    writeFileSync(path.join(dir, file), body);
    const mapId = typeof req.query.mapId === 'string' ? req.query.mapId : '';
    let map;
    if (mapId) {
      setMapImage(room, mapId, file);
      map = room.world.maps.find((m) => m.id === mapId);
    } else {
      map = addMap(room, typeof req.query.name === 'string' ? req.query.name : '', file, room.scene?.id);
    }
    pruneUploads(dir, usedMapFiles(homeOf(room))); // the replaced image is no longer referenced
    touch(room);
    broadcast(room);
    res.json({ id: map?.id, file });
  } catch (e) {
    pruneUploads(uploadsDir(DATA_DIR, homeOf(room).code), usedMapFiles(homeOf(room))); // do not keep a file that ended up unreferenced
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    console.error('upload failed', e);
    res.status(500).json({ error: 'A feltöltés nem sikerült.' });
  }
});

// Image download: <img> tags cannot send headers, so the image key may come as ?k=. Players only get shared maps.
app.get('/api/rooms/:code/maps/:mapId/image', mapImageLimit, (req, res) => {
  const room = tableOf(req.params.code);
  const actor = room ? actorIn(room, imageUser(req)) : null;
  const map = room?.world.maps.find((m) => m.id === req.params.mapId);
  const file = map && room ? mapFileOf(room, map) : null;
  if (!room || !actor || !map || !file || !canSeeMapImage(room, map, actor.role)) return res.status(404).end();
  if (!isSafeImageName(file)) return res.status(404).end();
  if (map.atlasId) return sendAtlasImage(res, worlds.atlas(worldOf(room)), file); // an imported map: its picture lives in the atlas
  res.setHeader('Content-Type', MIME_BY_EXT[file.split('.')[1]] ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400'); // the file name changes when the image is replaced (?v=)
  res.sendFile(path.join(uploadsDir(DATA_DIR, homeOf(room).code), file));
});

/** Where the pictures of a table are, and which of them are in use: an adventure has a folder of its own, a workshop the one of the atlas. */
function picturesOf(room: Room): { dir: string; used: () => Set<string> } {
  if (!room.workshop) return { dir: uploadsDir(DATA_DIR, homeOf(room).code), used: () => usedMapFiles(homeOf(room)) };
  const atlas = worlds.atlas(worldOf(room));
  return { dir: atlas.imageDir, used: () => atlas.usedFiles() };
}

// The DM's own pictures for the furniture of the battle map: small ones, kept beside the maps' pictures.
app.post('/api/rooms/:code/furniture', furnitureUploadLimit, express.raw({ type: () => true, limit: FURNITURE_LIMITS.imageBytes }), (req, res) => {
  const room = tableOf(req.params.code);
  if (!room || actorOf(room, tokenOf(req))?.role !== 'dm') return res.status(403).json({ error: 'Csak a DM tölthet fel tárgyképet.' });
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ error: 'Üres fájl.' });
  const img = detectImage(body);
  if (!img) return res.status(400).json({ error: 'Csak PNG, JPG, GIF vagy WebP képet lehet feltölteni.' });
  const bad = imageProblem(body, img);
  if (bad) return res.status(400).json({ error: bad });
  const { dir, used } = picturesOf(room);
  try {
    const file = `${randomBytes(8).toString('hex')}.${img.ext}`;
    writeFileSync(path.join(dir, file), body);
    const image = addFurnitureImage(room, file, typeof req.query.name === 'string' ? req.query.name : '');
    touch(room);
    broadcast(room);
    res.json(image);
  } catch (e) {
    pruneUploads(dir, used());
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    console.error('upload failed', e);
    res.status(500).json({ error: 'A feltöltés nem sikerült.' });
  }
});

app.get('/api/rooms/:code/furniture/:file', furnitureImageLimit, (req, res) => {
  const room = tableOf(req.params.code);
  const actor = room ? actorIn(room, imageUser(req)) : null;
  const file = room?.furnitureImages?.find((i) => i.file === req.params.file)?.file;
  if (!room || !actor || !file || !isSafeImageName(file)) return res.status(404).end();
  res.setHeader('Content-Type', MIME_BY_EXT[file.split('.')[1]] ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.join(picturesOf(room).dir, file));
});

// An atlas map's picture inside an adventure: the DM sees any, players only where the party is or has been.
app.get('/api/rooms/:code/atlas/:mapId/image', (req, res) => {
  const room = tableOf(req.params.code);
  const actor = room ? actorIn(room, imageUser(req)) : null;
  if (!room || !actor || !canSeeAtlasImage(room, req.params.mapId, actor.role)) return res.status(404).end();
  sendAtlasImage(res, worlds.atlas(worldOf(room)), atlasImageFile(room, req.params.mapId));
});

// Item catalog for the pickers. The DM gets everything; players only the mundane gear, so magic items stay a reward.
app.get('/api/rooms/:code/items', (req, res) => {
  const room = tableOf(req.params.code);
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
// an adventure that comes to a prepared map gets its own copy of the editors' furniture pictures (the map may change or go later)
setPictureSource((room, images) =>
  images.filter((i) => {
    const from = path.join(worlds.atlas(worldOf(room)).imageDir, i.file);
    if (!isSafeImageName(i.file) || !existsSync(from)) return false;
    copyFileSync(from, path.join(uploadsDir(DATA_DIR, homeOf(room).code), i.file));
    return true;
  }),
);
const workshops = new Workshops(
  (worldId) => (worlds.has(worldId) ? worlds.atlas(worldId) : null),
  (code) => !!conns.get(code)?.size,
  undefined,
  (worldId) =>
    store
      .all()
      .filter((r) => worldOf(r) === worldId)
      .map((r) => r.rulesetId),
);

const sceneTables = new SceneTables(
  (code) => store.get(code),
  (code) => !!conns.get(code)?.size,
);

// The maps of a world by name: the DM of a new adventure chooses its places from them (in the adventure they would see the same list).
app.get('/api/worlds/:id/maps', heroNamesLimit, (req, res) => {
  if (!requireUser(req, res)) return;
  const id = String(req.params.id);
  if (!worlds.has(id)) return res.status(404).json({ error: 'Nincs ilyen világ.' });
  res.json({ maps: worlds.atlas(id).maps.map(atlasBrief) });
});

// The DM builds a scene on a table of its own (see scenetable.ts): a new one, or one the adventure has. The code opens a WebSocket for the DM.
app.post('/api/rooms/:code/scene-table', sceneTableLimit, (req, res) => {
  const room = dmRoom(req, res);
  if (!room) return;
  const { sceneId, title, atlasMapId } = (req.body ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  try {
    const table = sceneTables.open(room, text(sceneId), { title: text(title), atlasMapId: text(atlasMapId) });
    store.touch(room);
    broadcast(room);
    res.json({ code: table.code, sceneId: table.scene!.id });
  } catch (e) {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    throw e;
  }
});

/** The atlas of a world was changed outside the tables: the ones that show its maps follow. */
function atlasChanged(worldId: string): void {
  const { live, gone } = workshops.changed(worldId);
  for (const room of live) broadcast(room);
  for (const room of gone) dropTable(room, 'Ezt a térképet közben törölték vagy szabad térképpé alakították.');
}

/**
 * A rule system was edited: every table that plays it counts with the new rules at once. The heroes and the enemies get what their sheets
 * give now, and the open pages the new description.
 */
function systemChanged(id: string, before: SystemDef): void {
  const open = [...conns.keys()].map(tableOf).filter((r): r is Room => !!r);
  for (const room of new Set([...store.all(), ...open])) {
    if (room.rulesetId !== id) continue;
    within(room, () => {
      systemEdited(room, before);
      for (const characterId of attachedIds(room)) {
        const c = getCharacterBook().get(characterId);
        if (c) refreshCharacterTokens(room, c);
      }
    });
    touch(room);
    for (const c of conns.get(room.code) ?? []) send(c.ws, { type: 'system', modules: ruleSystems.modulesOf(id) });
    broadcast(room);
  }
}

/** Close a table where something is prepared: whoever sits at it is told why. */
function dropTable(room: Room, message: string): void {
  workshops.close(room);
  for (const c of conns.get(room.code) ?? []) {
    send(c.ws, { type: 'error', message });
    c.ws.close(4001, 'closed');
  }
  conns.delete(room.code);
}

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

// what the route files share with this one
const ctx = {
  DATA_DIR,
  MAX_ACCOUNTS,
  accounts,
  roles,
  store,
  worlds,
  workshops,
  atlasChanged,
  ruleSystems,
  systemChanged,
  worldCatalog,
  characterBook,
  importedCatalog: () => importedCatalog,
  reloadImported,
  rebuildCatalog,
  usedCatalogPictures,
  authFail,
  requireUser,
  requireEditor,
  requireAdmin,
  imageUser,
  listAdmins,
  accountBlock,
  removeAccount,
  dropConnections,
  flushAll,
  worldOfRequest,
  sendAtlasImage,
};
export type Ctx = typeof ctx;

atlasRoutes(app, ctx);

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

// ---------- removing accounts and adventures (the admin and the account owner) ----------

function listAdmins() {
  return accounts.listUsers().filter((u) => roles.granted(u.username).includes('admin'));
}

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
  for (const t of sceneTables.dropOf(room)) dropTable(t, 'Ezt a kalandot törölték.');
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

adminRoutes(app, ctx);

packsRoutes(app, ctx);

systemsRoutes(app, ctx);

catalogRoutes(app, ctx);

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
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 }); // an adventure is saved in one message, with the texts of up to 60 scenes

interface Conn {
  ws: WebSocket;
  actor: Actor;
  alive: boolean;
}
const conns = new Map<string, Set<Conn>>(); // room code -> connections

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/ws') return socket.destroy();
  const room = tableOf(url.searchParams.get('code') ?? '');
  const userId = room ? tickets.redeem(url.searchParams.get('ticket'), room.code) : null;
  const actor = room && userId ? actorIn(room, accounts.getUser(userId) ?? null) : null;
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
    const view = within(room, () => buildView(room, c.actor, online));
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
      if (room.workshop) {
        if (!actorIn(room, accounts.getUser(room.ownerUserId ?? '') ?? null)) return dropTable(room, 'Ehhez világszerkesztő jog kell.');
        const fx = workshops.handle(room, actor, msg);
        if (msg.type === 'removeFurnitureImage') pruneUploads(picturesOf(room).dir, picturesOf(room).used());
        return broadcast(room, fx);
      }
      if (room.scene) {
        const fx = sceneTables.handle(room, actor, msg);
        if (msg.type === 'removeFurnitureImage') pruneUploads(picturesOf(room).dir, picturesOf(room).used());
        store.touch(room.scene.of);
        return broadcast(room, fx);
      }
      const fx = handleMessage(room, actor, msg);
      if (['deleteMap', 'saveAdventure', 'dropSceneBattle', 'removeFurnitureImage'].includes(msg.type))
        pruneUploads(uploadsDir(DATA_DIR, room.code), usedMapFiles(room));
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
      send(ws, { type: 'state', view: within(room, () => buildView(room, actor, onlinePlayers(room.code))) });
    }
  });
  ws.on('close', () => {
    conns.get(room.code)?.delete(conn);
    if (room.workshop) workshops.idle(room);
    if (room.scene) {
      sceneTables.idle(room);
      broadcast(room.scene.of); // the adventure's window shows the scene as it is now
    }
    broadcast(room);
  });
  // the page may have been loaded before the last change of the table's own rule system
  const system = ruleSystems.modulesOf(room.rulesetId);
  if (system.length) send(ws, { type: 'system', modules: system });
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
