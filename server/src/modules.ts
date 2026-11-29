// Loads the HexaRPG modules (modules/<folder>/module.json) into the shared registry. Importing this file loads the
// built-in modules once, so the rooms and the tests always see them.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ModuleError, modules, registerModules, validateModule, type Module } from '@rpg/shared';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MODULES_DIR = process.env.MODULES_DIR ?? path.resolve(here, '../../modules');

export interface LoadReport {
  loaded: Module[];
  /** Folders that were skipped, with the reason. */
  skipped: { folder: string; reason: string }[];
  /** Broken references between loaded modules (presets that name something that is missing). */
  problems: string[];
}

/** Read every module folder under `dir`; a broken manifest is skipped with a reason, never fatal. */
export function readModules(dir: string): LoadReport {
  const report: LoadReport = { loaded: [], skipped: [], problems: [] };
  if (!existsSync(dir)) return report;
  const seen = new Set<string>();
  for (const folder of readdirSync(dir).sort()) {
    const manifest = path.join(dir, folder, 'module.json');
    if (!statSync(path.join(dir, folder)).isDirectory() || !existsSync(manifest)) continue;
    try {
      const m = validateModule(JSON.parse(readFileSync(manifest, 'utf8')));
      const key = `${m.kind}:${m.id}`;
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
  for (const s of report.skipped) console.warn(`[modul] kihagyva: ${s.folder}: ${s.reason}`);
  for (const p of report.problems) console.warn(`[modul] hiba: ${p}`);
  return report;
}

export const loadedModules = loadModules();
