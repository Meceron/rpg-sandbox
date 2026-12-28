import express from 'express';
import type { Ctx } from '../index';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { AtlasError, AtlasStore, atlasMapView } from '../atlas';
import { pruneUploads, MAX_IMAGE_BYTES, detectImage, imageProblem } from '../images';

export function atlasRoutes(app: express.Express, c: Ctx): void {
  const { requireEditor, worldOfRequest, sendAtlasImage, atlasChanged, workshops, accounts } = c;
  /** Run an atlas edit: AtlasErrors become their HTTP status, everything else a 500. */
  function atlasCall(res: express.Response, fn: () => unknown, changed?: AtlasStore): void {
    try {
      const out = fn();
      if (changed) atlasChanged(changed.worldId); // whoever has a map of it on their table sees the change
      res.json(out);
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
    if (atlas) atlasCall(res, () => atlasMapView(atlas.create(req.body ?? {})), atlas);
  });

  app.put('/api/atlas/maps/:id', (req, res) => {
    const atlas = editorAtlas(req, res);
    if (atlas) atlasCall(res, () => atlasMapView(atlas.update(req.params.id, req.body ?? {})), atlas);
  });

  app.delete('/api/atlas/maps/:id', (req, res) => {
    const atlas = editorAtlas(req, res);
    if (!atlas) return;
    atlasCall(
      res,
      () => {
        const removed = atlas.remove(req.params.id);
        pruneUploads(atlas.imageDir, atlas.usedFiles());
        return { ok: true, id: removed.id };
      },
      atlas,
    );
  });

  app.post('/api/atlas/maps/:id/pins', (req, res) => {
    const atlas = editorAtlas(req, res);
    if (atlas) atlasCall(res, () => atlas.addPin(req.params.id, req.body ?? {}), atlas);
  });

  app.put('/api/atlas/maps/:id/pins/:pinId', (req, res) => {
    const atlas = editorAtlas(req, res);
    if (atlas) atlasCall(res, () => atlas.updatePin(req.params.id, req.params.pinId, req.body ?? {}), atlas);
  });

  app.delete('/api/atlas/maps/:id/pins/:pinId', (req, res) => {
    const atlas = editorAtlas(req, res);
    if (atlas) atlasCall(res, () => (atlas.deletePin(req.params.id, req.params.pinId), { ok: true }), atlas);
  });

  // A battle map on a table of its own (see workshop.ts): the code opens a WebSocket like that of an adventure, for this editor only.
  app.post('/api/atlas/maps/:id/workshop', (req, res) => {
    const user = requireEditor(req, res);
    if (!user) return;
    const atlas = worldOfRequest(req);
    if (!atlas) return res.status(404).json({ error: 'Nincs ilyen világ.' });
    const holder = workshops.heldBy(atlas.worldId, req.params.id, user.id);
    if (holder) return res.status(409).json({ error: `${accounts.getUser(holder)?.username ?? 'Valaki más'} most szerkeszti ezt a térképet.` });
    atlasCall(res, () => ({ code: workshops.open(atlas.worldId, req.params.id, user.id).code }));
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
    atlasCall(
      res,
      () => {
        atlas.setImage(req.params.id, file);
        pruneUploads(atlas.imageDir, atlas.usedFiles());
        return { id: req.params.id, file };
      },
      atlas,
    );
  });

  app.get('/api/atlas/maps/:id/image', (req, res) => {
    const atlas = editorAtlas(req, res, true);
    if (atlas) sendAtlasImage(res, atlas, atlas.get(req.params.id)?.file);
  });
}
