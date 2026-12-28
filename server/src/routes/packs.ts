import express from 'express';
import type { Ctx } from '../index';
import { PackKind, PACK_KINDS, modules, WorldModule, PACK_LIMITS } from '@rpg/shared';
import { IconPackError, listIconPacks, ICON_LIMITS, installIconPack, removeIconPack, iconPacksDir } from '../iconpacks';
import { pruneUploads, catalogImagesDir } from '../images';
import { lexiconStatus } from '../import/tools';
import { PackError, createWorld, listPacks, MAX_PACKS, readPack, updatePack, installPack, removePack, exportPack } from '../packs';
import { limit, RateLimiter } from '../ratelimit';
import { getCatalog } from '../room-core';
import { worldOf, roomUsesAtlasMap } from '../rooms';
import { ThemePackError, listThemePacks, THEME_ZIP_BYTES, installThemePack, removeThemePack } from '../themepacks';
import { saveWorldBooks, WorldBooksError, saveWorldSubclasses } from '../worldbooks';

export function packsRoutes(app: express.Express, c: Ctx): void {
  const { DATA_DIR, store, worlds, atlasChanged, requireEditor, requireUser, reloadImported, usedCatalogPictures } = c;
  // ---------- data packs: worlds and lexicons from .zip files (world editors) ----------

  const packLimit = limit(new RateLimiter(12, 12 / 600)); // installing unpacks up to 200 MB: a few at a time (counted only for editors; a several-file upload goes one by one)
  let packBusy = false; // one install at a time (reading a pack is synchronous work)
  const editorOnly: express.RequestHandler = (req, res, next) => {
    if (requireEditor(req, res)) next();
  };
  const reloadCatalog = () => {
    reloadImported();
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

  // a new, empty world: its maps come in the 🗺 tab, its books in the 📚 tab
  app.post('/api/worlds', editorOnly, (req, res) =>
    packCall(res, () => {
      const by = requireUser(req, res)?.username;
      const info = createWorld(DATA_DIR, req.body ?? {}, by);
      // a removed world of the same id may have left its book list behind
      saveWorldBooks(DATA_DIR, info.id, []);
      saveWorldSubclasses(DATA_DIR, info.id, true);
      console.log(`Új világ: ${info.id} (${by ?? '?'})`);
      return info;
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
          else atlasChanged(info.id);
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
        else atlasChanged(info.id);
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
      if (kind === 'world') {
        worlds.forget(req.params.id);
        atlasChanged(req.params.id);
      } else reloadCatalog();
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
}
