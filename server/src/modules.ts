// Loads the HexaRPG modules (modules/<folder>/module.json) into the shared registry. Importing this file loads the
// built-in modules once, so the rooms and the tests always see them.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ModuleError, modules, registerModules, validateModule, type Module } from '@rpg/shared';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MODULES_DIR = process.env.MODULES_DIR ?? path.resolve(here, '../../modules');
/** Which modules this server loads (see `profiles` of a manifest): "full" (everything, the default) or "framework" (the bare framework: the production image). */
export const PROFILE = process.env.HEXA_PROFILE?.trim() || 'full';

export interface LoadReport {
  loaded: Module[];
  /** Folders that were skipped, with the reason. */
  skipped: { folder: string; reason: string }[];
  /** Broken references between loaded modules (presets that name something that is missing). */
  problems: string[];
  /** Modules left out because they belong to another profile. */
  hidden: string[];
}

/** Read every module folder under `dir`; a broken manifest is skipped with a reason, never fatal. A module of another profile is left out. */
export function readModules(dir: string, profile: string = PROFILE): LoadReport {
  const report: LoadReport = { loaded: [], skipped: [], problems: [], hidden: [] };
  if (!existsSync(dir)) return report;
  const seen = new Set<string>();
  for (const folder of readdirSync(dir).sort()) {
    const manifest = path.join(dir, folder, 'module.json');
    if (!statSync(path.join(dir, folder)).isDirectory() || !existsSync(manifest)) continue;
    try {
      const m = validateModule(JSON.parse(readFileSync(manifest, 'utf8')));
      const key = `${m.kind}:${m.id}`;
      if (m.profiles && !m.profiles.includes(profile)) {
        report.hidden.push(key);
        continue;
      }
      if (seen.has(key)) throw new ModuleError(`kétszer szerepel: ${key}`);
      seen.add(key);
      report.loaded.push(m);
    } catch (e) {
      report.skipped.push({ folder, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  return report;
}

/** Load the folders into the process-wide registry and log what happened. */
export function loadModules(dir = MODULES_DIR): LoadReport {
  const report = readModules(dir);
  registerModules(report.loaded);
  report.problems = modules.problems();
  if (report.hidden.length) console.log(`[modul] profil: ${PROFILE}, nem betöltött (más profil): ${report.hidden.join(', ')}`);
  for (const s of report.skipped) console.warn(`[modul] kihagyva: ${s.folder}: ${s.reason}`);
  for (const p of report.problems) console.warn(`[modul] hiba: ${p}`);
  return report;
}

export const loadedModules = loadModules();

/**
 * A rules module may ship its own engine: `modules/<folder>/engine.ts` whose default export is a RulesEngine (see
 * rules/engine.ts). It is imported and registered under the engine id the module names. The built-in D&D 5e engine needs no
 * file: it lives in server/src/rules and registers itself. Returns what happened, for the log.
 */
export async function loadModuleEngines(dir = MODULES_DIR): Promise<{ loaded: string[]; failed: { folder: string; reason: string }[] }> {
  const { registerEngine } = await import('./rules/engine');
  const out = { loaded: [] as string[], failed: [] as { folder: string; reason: string }[] };
  if (!existsSync(dir)) return out;
  for (const folder of readdirSync(dir).sort()) {
    const file = ['engine.ts', 'engine.js', 'engine.mjs'].map((f) => path.join(dir, folder, f)).find((f) => existsSync(f));
    if (!file) continue;
    try {
      const manifest = validateModule(JSON.parse(readFileSync(path.join(dir, folder, 'module.json'), 'utf8')));
      if (manifest.kind !== 'rules') throw new ModuleError('csak szabályrendszer-modul hozhat motort');
      const mod = (await import(pathToFileURL(file).href)) as { default?: unknown };
      const engine = mod.default as { id?: string; messages?: unknown } | undefined;
      if (!engine || typeof engine !== 'object' || !engine.messages) throw new ModuleError('az engine fájl default exportja nem RulesEngine');
      if (engine.id !== manifest.engine)
        throw new ModuleError(`a motor azonosítója (${engine.id}) nem egyezik a manifest "engine" mezőjével (${manifest.engine})`);
      registerEngine(engine as never);
      out.loaded.push(manifest.engine);
    } catch (e) {
      out.failed.push({ folder, reason: e instanceof Error ? e.message : String(e) });
      console.warn(`[modul] a(z) ${folder} motorja nem töltődött be: ${e instanceof Error ? e.message : e}`);
    }
  }
  return out;
}
