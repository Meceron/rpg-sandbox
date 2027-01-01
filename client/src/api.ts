import { mergeBase } from '@rpg/shared';
import type {
  WildForm,
  AtlasMapPatch,
  AtlasMapBrief,
  AtlasMapView,
  AtlasPin,
  AtlasPinPatch,
  Catalog,
  Character,
  ItemDef,
  ListedModule,
  MonsterDef,
  PackInfo,
  PackKind,
  LexiconKind,
  LexiconRef,
  RuleSystem,
  SavedSystem,
  SpellDef,
} from '@rpg/shared';

/** What the room components need to talk to the server: the adventure code and the logged-in user's session token. */
export interface Session {
  code: string;
  token: string;
}

/** The admin's list of accounts: who was given which role (an admin is a world editor as well). */
export interface AdminUsers {
  users: { id: string; username: string; createdAt: number; email: string; roles: string[]; adventures: number; characters: number }[];
  roles: string[];
}

export interface AuthState {
  token: string;
  user: { id: string; username: string; roles?: string[] };
}

/** Upload a map picture into an adventure (DM): a new map of the adventure (`name`) or the picture of an existing one (`mapId`). */
export async function uploadRoomMap(session: Session, file: File, params: Record<string, string>): Promise<{ id: string; file: string }> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/rooms/${encodeURIComponent(session.code)}/maps?${qs}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}` },
    body: file,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Hiba (${res.status})`);
  return body;
}

/** Upload a picture of the DM's own for the furniture of the battle map. */
export async function uploadFurnitureImage(session: Session, picture: Blob, name: string): Promise<{ file: string; name: string }> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(session.code)}/furniture?${new URLSearchParams({ name })}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}` },
    body: picture,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Hiba (${res.status})`);
  return body;
}

const AUTH_KEY = 'rpg:auth';

export const getAuth = (): AuthState | null => {
  try {
    const a = JSON.parse(localStorage.getItem(AUTH_KEY) ?? 'null');
    return a?.token && a?.user ? (a as AuthState) : null;
  } catch {
    return null;
  }
};
export const setAuth = (a: AuthState) => localStorage.setItem(AUTH_KEY, JSON.stringify(a));
export const clearAuth = () => localStorage.removeItem(AUTH_KEY);

// ---- legacy rooms (made before accounts): the browser still holds their secret DM key and can hand it over ----

export interface LegacyRoom {
  code: string;
  dmToken: string;
}
export function legacyDmRooms(): LegacyRoom[] {
  try {
    const all = JSON.parse(localStorage.getItem('rpg:sessions') ?? '{}') as Record<string, { code: string; role: string; token: string }>;
    return Object.values(all)
      .filter((s) => s.role === 'dm')
      .map((s) => ({ code: s.code, dmToken: s.token }));
  } catch {
    return [];
  }
}
export function forgetLegacy(code: string): void {
  try {
    const all = JSON.parse(localStorage.getItem('rpg:sessions') ?? '{}');
    delete all[code];
    localStorage.setItem('rpg:sessions', JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

// ---- requests ----

/** Thrown for a 401, so the app can drop a dead session and show the login screen. */
export class Unauthorized extends Error {}

async function call<T>(url: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = opts.auth === false ? null : getAuth()?.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) throw new Unauthorized((data as { error?: string }).error ?? 'A munkamenet lejárt.');
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
  return data as T;
}

const enc = encodeURIComponent;
/** The "&world=" part of a catalog request (the world whose books the catalog includes). */
/** The world editor's Szabályok tab: the worlds with the books they are made of, and every book there is. */
export interface WorldBooks {
  worlds: { id: string; name: string; rules: string[]; books: LexiconRef[]; custom: boolean; subclasses: boolean }[];
  lexicons: { id: string; name: string; source: string; provides: LexiconKind[]; rules: string[]; counts: Record<LexiconKind, number> }[];
}
/** The pictures installed for a theme (a theme picture zip). */
export interface ThemePack {
  theme: string;
  files: string[];
}
/** An installed icon pack: the file names a spell can name, and the licence the pack gives itself. */
export interface IconPackInfo {
  id: string;
  name: string;
  description: string;
  license: string;
  author?: string;
  source?: string;
  icons: string[];
}
const worldQ = (worldId?: string): string => (worldId ? `&world=${enc(worldId)}` : '');

export interface RoomSummary {
  code: string;
  name: string;
  rulesetId: string;
  role: 'dm' | 'player';
  owner: string;
  players: number;
  /** The user's own characters in it. */
  heroes: string[];
  /** Where the party is on the atlas. */
  place?: string;
}

/** What the world editor can change of the rules catalog, and the kinds an entry of which has a picture. */
export type EditableKind = PicturedKind | 'races' | 'backgrounds' | 'feats';
export type PicturedKind = 'items' | 'monsters' | 'spells';

/** The world (module id) the world editor works on: every atlas call of the editor carries it. */
let editorWorld = 'azeroth';
export const setEditorWorld = (id: string): void => void (editorWorld = id);
const atlasPath = (p: string): string => `${p}?world=${encodeURIComponent(editorWorld)}`;

/** Fetch a file with the session token (a link could not send it) and hand it to the browser as a download. */
async function download(url: string, filename: string): Promise<void> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` } });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Hiba (${res.status})`);
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

export const api = {
  // account
  register: (username: string, password: string) => call<AuthState>('/api/auth/register', { body: { username, password }, auth: false }),
  login: (username: string, password: string) => call<AuthState>('/api/auth/login', { body: { username, password }, auth: false }),
  logout: () => call<{ ok: true }>('/api/auth/logout', { body: {} }),
  me: () => call<AuthState['user']>('/api/auth/me'),
  profile: () => call<{ email: string }>('/api/auth/profile'),
  setEmail: (email: string) => call<{ email: string }>('/api/auth/email', { method: 'PUT', body: { email } }),

  // rules
  modules: () => call<ListedModule[]>('/api/modules', { auth: false }),
  rulesets: () => call<{ id: string; name: string; description: string }[]>('/api/rulesets', { auth: false }),
  catalog: (rulesetId: string, worldId?: string) => call<Catalog>(`/api/catalog?ruleset=${enc(rulesetId)}${worldQ(worldId)}`, { auth: false }),
  spells: (rulesetId: string, worldId?: string) => call<SpellDef[]>(`/api/spells?ruleset=${enc(rulesetId)}${worldQ(worldId)}`, { auth: false }),

  /** The maps of a world, for the places of a new adventure. */
  worldMaps: (worldId: string) => call<{ maps: AtlasMapBrief[] }>(`/api/worlds/${enc(worldId)}/maps`),

  // adventures
  myRooms: () => call<RoomSummary[]>('/api/me/rooms'),
  wsTicket: (code: string) => call<{ ticket: string }>(`/api/rooms/${enc(code)}/ws-ticket`, { body: {} }),
  deleteRoom: (code: string) => call<{ ok: true }>(`/api/rooms/${enc(code)}`, { method: 'DELETE' }),
  createRoom: (name: string, rulesetId: string, worldId?: string) =>
    call<{ code: string }>('/api/rooms', { body: { name, rulesetId, ...(worldId ? { worldId } : {}) } }),
  roomInfo: (code: string) => call<{ code: string; name: string; rulesetId: string; owner: string | null }>(`/api/rooms/${enc(code)}`),
  join: (code: string) => call<{ role: 'dm' | 'player' }>(`/api/rooms/${enc(code)}/join`, { body: {} }),
  claim: (code: string, dmToken: string) => call<{ ok: true }>(`/api/rooms/${enc(code)}/claim`, { body: { dmToken } }),

  // the account's character library
  myCharacters: () => call<Character[]>('/api/characters'),
  heroNames: () => call<{ id: string; race: string; className: string }[]>('/api/characters/names'),
  createCharacter: (rulesetId: string, character: Partial<Character>, worldId?: string) =>
    call<Character>('/api/characters', { body: { rulesetId, character, ...(worldId ? { worldId } : {}) } }),
  updateCharacter: (c: Character, base?: Character) =>
    call<Character>(`/api/characters/${enc(c.id)}`, { method: 'PUT', body: { character: c, base: base && mergeBase(base) } }),
  deleteCharacter: (id: string) => call<{ ok: true }>(`/api/characters/${enc(id)}`, { method: 'DELETE' }),

  itemsFor: (rulesetId: string, worldId?: string) => call<ItemDef[]>(`/api/items?ruleset=${enc(rulesetId)}${worldQ(worldId)}`),

  // per adventure (role-filtered by the server)
  items: (code: string) => call<ItemDef[]>(`/api/rooms/${enc(code)}/items`),
  monsters: (code: string) => call<MonsterDef[]>(`/api/rooms/${enc(code)}/monsters`),
  // the stat blocks a summoning spell lets its caster pick, and the stat block of a summoned creature (the DM's and its owner's)
  summonOptions: (code: string, spellId: string, casterId?: string) =>
    call<{ id: string; name: string; cr: string; size: string; type: string; hp: number; ac: number; scales: boolean; maxCount: number; variants: string[] }[]>(
      `/api/rooms/${enc(code)}/summon-options?spell=${enc(spellId)}${casterId ? `&caster=${enc(casterId)}` : ''}`,
    ),
  // Wild Shape: the beasts a druid may turn into now
  wildForms: (code: string, tokenId: string) => call<WildForm[]>(`/api/rooms/${enc(code)}/tokens/${enc(tokenId)}/forms`),
  tokenStatblock: (code: string, tokenId: string) => call<MonsterDef>(`/api/rooms/${enc(code)}/tokens/${enc(tokenId)}/statblock`),

  // world editors: the atlas of the world being edited (see setEditorWorld) and the shared items / bestiary
  atlas: () => call<{ maps: AtlasMapView[] }>(atlasPath('/api/atlas')),
  createAtlasMap: (body: { name: string; parentId: string | null; kind: 'free' | 'battle' }) => call<AtlasMapView>(atlasPath('/api/atlas/maps'), { body }),
  updateAtlasMap: (id: string, patch: AtlasMapPatch) => call<AtlasMapView>(atlasPath(`/api/atlas/maps/${enc(id)}`), { method: 'PUT', body: patch }),
  /** A battle map on a table of its own: the code opens it like an adventure's (see server/src/workshop.ts). */
  openWorkshop: (id: string) => call<{ code: string }>(atlasPath(`/api/atlas/maps/${enc(id)}/workshop`), { body: {} }),
  deleteAtlasMap: (id: string) => call<{ ok: true }>(atlasPath(`/api/atlas/maps/${enc(id)}`), { method: 'DELETE' }),
  addAtlasPin: (mapId: string, body: { x: number; y: number; kind?: string }) => call<AtlasPin>(atlasPath(`/api/atlas/maps/${enc(mapId)}/pins`), { body }),
  updateAtlasPin: (mapId: string, pinId: string, patch: AtlasPinPatch) =>
    call<AtlasPin>(atlasPath(`/api/atlas/maps/${enc(mapId)}/pins/${enc(pinId)}`), { method: 'PUT', body: patch }),
  deleteAtlasPin: (mapId: string, pinId: string) => call<{ ok: true }>(atlasPath(`/api/atlas/maps/${enc(mapId)}/pins/${enc(pinId)}`), { method: 'DELETE' }),
  uploadAtlasImage: async (mapId: string, file: File): Promise<{ file: string }> => {
    const res = await fetch(atlasPath(`/api/atlas/maps/${enc(mapId)}/image`), {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as { file: string };
  },
  worldEntries: <T>(kind: EditableKind) => call<{ entries: T[]; edited: string[] }>(`/api/world/${kind}`),
  saveWorldEntry: <T>(kind: EditableKind, entry: Partial<T>, id?: string) =>
    call<T>(id ? `/api/world/${kind}/${enc(id)}` : `/api/world/${kind}`, { method: id ? 'PUT' : 'POST', body: { entry } }),
  deleteWorldEntry: (kind: EditableKind, id: string) => call<{ ok: true }>(`/api/world/${kind}/${enc(id)}`, { method: 'DELETE' }),
  uploadWorldImage: async (kind: PicturedKind, id: string, file: File): Promise<{ image: string }> => {
    const res = await fetch(`/api/world/${kind}/${enc(id)}/image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as { image: string };
  },
  deleteWorldImage: (kind: PicturedKind, id: string) => call<{ ok: true }>(`/api/world/${kind}/${enc(id)}/image`, { method: 'DELETE' }),
  // data packs (world editors): worlds and lexicons from .zip files
  packs: () => call<{ packs: PackInfo[]; max: number }>('/api/packs'),
  createWorld: (body: { name: string; description: string; rules: string[] }) => call<PackInfo>('/api/worlds', { body }),
  // the rule systems made in the world editor
  systems: () => call<SavedSystem[]>('/api/systems'),
  createSystem: (body: { name: string; description: string; from?: string }) => call<SavedSystem>('/api/systems', { body }),
  saveSystem: (id: string, rev: number, module: RuleSystem) => call<SavedSystem>(`/api/systems/${enc(id)}`, { method: 'PUT', body: { rev, module } }),
  deleteSystem: (id: string) => call<{ ok: true }>(`/api/systems/${enc(id)}`, { method: 'DELETE' }),
  worldBooks: () => call<WorldBooks>('/api/world-books'),
  saveWorldBooks: (worldId: string, books: LexiconRef[]) => call<WorldBooks>(`/api/world-books/${enc(worldId)}`, { method: 'PUT', body: { books } }),
  saveWorldSubclasses: (worldId: string, allowed: boolean) =>
    call<WorldBooks>(`/api/world-books/${enc(worldId)}/subclasses`, { method: 'PUT', body: { allowed } }),
  changePassword: (oldPassword: string, newPassword: string) => call<{ ok: true }>('/api/auth/password', { body: { oldPassword, newPassword } }),
  deleteAccount: (password: string, confirm: string) => call<{ ok: true }>('/api/auth/account', { method: 'DELETE', body: { password, confirm } }),
  adminUsers: () => call<AdminUsers>('/api/admin/users'),
  adminCreateUser: (body: { username: string; password?: string; email?: string; roles: string[] }) =>
    call<AdminUsers & { created: { username: string; password?: string } }>('/api/admin/users', { body }),
  adminResetPassword: (username: string) => call<{ password: string }>(`/api/admin/users/${enc(username)}/password`, { body: {} }),
  adminDeleteUser: (username: string, withAdventures: boolean) =>
    call<AdminUsers>(`/api/admin/users/${enc(username)}`, { method: 'DELETE', body: { withAdventures } }),
  adminBackup: (): Promise<void> => download('/api/admin/backup', 'hexarpg-mentes.sqlite'),
  adminSetRole: (username: string, role: string, on: boolean) => call<AdminUsers>('/api/admin/roles', { method: 'PUT', body: { username, role, on } }),
  /** `replace`: a pack installed before is updated instead (the several-file upload); `updated` says which happened. */
  installPack: async (file: File, replace = false): Promise<PackInfo & { updated?: boolean }> => {
    const res = await fetch(`/api/packs${replace ? '?replace=1' : ''}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as PackInfo & { updated?: boolean };
  },
  themePacks: () => call<ThemePack[]>('/api/theme-packs'),
  installThemePack: async (file: File): Promise<ThemePack> => {
    const res = await fetch('/api/theme-packs', { method: 'POST', headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as ThemePack;
  },
  iconPacks: () => call<{ packs: IconPackInfo[] }>('/api/icon-packs'),
  installIconPack: async (file: File): Promise<IconPackInfo> => {
    const res = await fetch('/api/icon-packs', { method: 'POST', headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as IconPackInfo;
  },
  removeIconPack: (id: string) => call<{ packs: IconPackInfo[] }>(`/api/icon-packs/${enc(id)}`, { method: 'DELETE' }),
  removeThemePack: (theme: string) => call<ThemePack[]>(`/api/theme-packs/${enc(theme)}`, { method: 'DELETE' }),
  /** Replace an installed pack with a newer version (the same kind and id). */
  updatePack: async (kind: PackKind, id: string, file: File): Promise<PackInfo> => {
    const res = await fetch(`/api/packs/${kind}/${enc(id)}`, { method: 'PUT', headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as PackInfo;
  },
  deletePack: (kind: PackKind, id: string) => call<{ ok: true }>(`/api/packs/${kind}/${enc(id)}`, { method: 'DELETE' }),
  /** The pack as a zip the browser saves. */
  downloadPack: (kind: PackKind, id: string): Promise<void> => download(`/api/packs/${kind}/${enc(id)}/export`, `${id}.zip`),

  // taking an adventure along: the DM saves it as a zip, anybody can load such a file as a new adventure; a player can leave
  exportRoom: (code: string): Promise<void> => download(`/api/rooms/${enc(code)}/export`, `kaland-${code}.zip`),
  importRoom: async (file: File): Promise<{ code: string; name: string; notes: string[] }> => {
    const res = await fetch('/api/rooms/import', { method: 'POST', headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` }, body: file });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Unauthorized((data as { error?: string }).error ?? 'A munkamenet lejárt.');
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as { code: string; name: string; notes: string[] };
  },
  // the DM: remove a player (the invite key no longer admits them) / let one back / add an adventure file to this adventure
  /** A scene on a table of its own, to be built (see server/src/scenetable.ts): an existing one, or a new one when no `sceneId` is given. */
  openScene: (code: string, scene: { sceneId?: string; title?: string; atlasMapId?: string }) =>
    call<{ code: string; sceneId: string }>(`/api/rooms/${enc(code)}/scene-table`, { body: scene }),
  kickPlayer: (code: string, userId: string) => call<{ ok: true }>(`/api/rooms/${enc(code)}/kick`, { body: { userId } }),
  unbanPlayer: (code: string, userId: string) => call<{ ok: true }>(`/api/rooms/${enc(code)}/unban`, { body: { userId } }),
  mergeRoom: async (code: string, file: File): Promise<{ notes: string[]; added: { scenes: number; maps: number; journal: number } }> => {
    const res = await fetch(`/api/rooms/${enc(code)}/import`, { method: 'POST', headers: { Authorization: `Bearer ${getAuth()?.token ?? ''}` }, body: file });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error ?? `Hiba (${res.status})`);
    return data as { notes: string[]; added: { scenes: number; maps: number; journal: number } };
  },
  leaveRoom: (code: string) => call<{ ok: true }>(`/api/rooms/${enc(code)}/leave`, { body: {} }),
  resetWorldEntry: (kind: EditableKind, id: string) => call<{ ok: true; restored: boolean }>(`/api/world/${kind}/${enc(id)}/reset`, { body: {} }),
};

/** URL of an atlas map's picture for a world editor (an <img> cannot send headers, so the image key is in the query). */
export const atlasEditorImageUrl = (mapId: string, image: string, key: string): string =>
  `/api/atlas/maps/${enc(mapId)}/image?v=${enc(image)}&k=${enc(key)}&world=${enc(editorWorld)}`;
