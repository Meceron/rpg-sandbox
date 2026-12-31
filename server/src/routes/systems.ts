import type express from 'express';
import type { SystemDef } from '@rpg/shared';
import type { Ctx } from '../index';
import { SystemStoreError } from '../systems';

/** The rule systems of the world editors: list, new (or a copy), save, delete. */
export function systemsRoutes(app: express.Express, c: Ctx): void {
  const { ruleSystems, requireEditor, systemChanged } = c;
  const call = (req: express.Request, res: express.Response, fn: (by: string) => unknown): void => {
    const user = requireEditor(req, res);
    if (!user) return;
    try {
      res.json(fn(user.username));
    } catch (e) {
      if (e instanceof SystemStoreError) {
        res.status(e.status).json({ error: e.message });
        return;
      }
      console.error('rule system error', e);
      res.status(500).json({ error: 'Szerverhiba.' });
    }
  };

  app.get('/api/systems', (req, res) => call(req, res, () => ruleSystems.list()));
  app.post('/api/systems', (req, res) =>
    call(req, res, (by) => {
      const made = ruleSystems.create(req.body ?? {}, by);
      console.log(`Új szabályrendszer: ${made.module.id} (${by})`);
      return made;
    }),
  );
  app.put('/api/systems/:id', (req, res) =>
    call(req, res, (by) => {
      const { id } = req.params;
      const before: SystemDef | undefined = ruleSystems.list().find((s) => s.module.id === id)?.module.system;
      const saved = ruleSystems.save(id, req.body ?? {}, by);
      if (before) systemChanged(id, before);
      console.log(`Szabályrendszer mentve: ${id}, ${saved.rev}. változat (${by})`);
      return saved;
    }),
  );
  app.delete('/api/systems/:id', (req, res) =>
    call(req, res, (by) => {
      ruleSystems.remove(req.params.id);
      console.log(`Szabályrendszer törölve: ${req.params.id} (${by})`);
      return { ok: true };
    }),
  );
}
