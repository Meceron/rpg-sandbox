import express from 'express';
import type { Catalog } from '@rpg/shared';
import type { Ctx } from '../index';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pruneUploads, catalogImagesDir, detectImage, imageProblem, isSafeImageName, MIME_BY_EXT } from '../images';
import { getCatalog } from '../room-core';
import { CatalogError, EDITABLE_KINDS, PICTURED_KINDS, type EditableKind } from '../worldcatalog';

export function catalogRoutes(app: express.Express, c: Ctx): void {
  const { DATA_DIR, worldCatalog, importedCatalog, rebuildCatalog, requireEditor, imageUser, usedCatalogPictures } = c;
  // ---------- items and bestiary, edited by world editors ----------

  const KIND_NAME: Record<EditableKind, string> = {
    items: 'tárgy',
    monsters: 'szörny',
    spells: 'varázslat',
    races: 'faj',
    backgrounds: 'háttér',
    feats: 'feat',
  };
  /** The entries of a kind (an older catalog has no backgrounds or feats). */
  const entriesOf = (cat: Catalog, kind: EditableKind): { id: string }[] => cat[kind] ?? [];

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

  for (const kind of EDITABLE_KINDS) {
    const imported = (id: string) => entriesOf(importedCatalog(), kind).some((e) => e.id === id);
    const current = (id: string) => entriesOf(getCatalog(), kind).find((e) => e.id === id);

    // everything, for every rulebook: editors work across rulesets
    app.get(`/api/world/${kind}`, (req, res) => {
      if (requireEditor(req, res)) res.json({ entries: entriesOf(getCatalog(), kind), edited: worldCatalog.editedIds()[kind] });
    });

    const save = (req: express.Request, res: express.Response, id: string | null) => {
      if (!requireEditor(req, res)) return;
      catalogCall(res, () => {
        const existing = id ? current(id) : undefined;
        if (id && !existing) throw new CatalogError(`Nincs ilyen ${KIND_NAME[kind]}.`, 404);
        const input = req.body?.entry ?? {};
        const saved = worldCatalog.saveEntry(kind, input, existing as never);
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
        worldCatalog.remove(kind, req.params.id, new Set(entriesOf(importedCatalog(), kind).map((e) => e.id)));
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

  for (const kind of PICTURED_KINDS) {
    const current = (id: string) => getCatalog()[kind].find((e) => e.id === id);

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
  }

  // Item / monster pictures: any logged-in user (the file names are random and only appear in the catalog entries one may see).
  app.get('/api/catalog-images/:file', (req, res) => {
    if (!imageUser(req)) return res.status(401).end();
    const file = req.params.file;
    if (!isSafeImageName(file)) return res.status(404).end();
    res.setHeader('Content-Type', MIME_BY_EXT[file.split('.')[1]] ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=86400');
    // root: send refuses anything outside the folder (the name is checked above too)
    res.sendFile(file, { root: catalogImagesDir(DATA_DIR) }, (err) => err && !res.headersSent && res.status(404).end());
  });
}
