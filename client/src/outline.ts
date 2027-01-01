// "Új kaland" with its places listed: every place becomes a scene, with its map drawn and its enemies chosen.
import { emptyAdventure, emptyScene, fractionToCell, type EncounterEntry, type MonsterDef, type Scene } from '@rpg/shared';
import { api } from './api';
import { loadMonsters } from './monsterStore';
import { rulesUiFor } from './rules';
import { MAP_SIZES, generated } from './sceneBegin';
import { openLink } from './tableLink';

export type FoeLevel = 'low' | 'moderate' | 'high';

export interface OutlinePlace {
  title: string;
  /** `biome:<id>` = a generated map, `map:<id>` = a map of the world, '' = a scene without a map. */
  where: string;
  /** '' = nobody to fight. */
  foes: FoeLevel | '';
  /** The landscape of a generated map of the world (or TOWN). */
  land?: string;
}

export interface Outline {
  backstory: string;
  party: { heroes: number; level: number };
  places: OutlinePlace[];
}

const rid = () => Math.random().toString(36).slice(2, 10);

/** The scenes of the outline without their drawn maps; `placed` holds the enemies who go onto a drawn map (the others are on the scene's list). */
export function outlineScenes(
  places: OutlinePlace[],
  pick: (difficulty: FoeLevel, land?: string) => EncounterEntry[],
): { scene: Scene; biome: string; placed: EncounterEntry[] }[] {
  return places.map((p, i) => {
    const [kind, id = ''] = p.where.split(':');
    const biome = kind === 'biome' ? id : '';
    const foes = p.foes ? pick(p.foes, biome || p.land) : [];
    const scene: Scene = {
      ...emptyScene(rid()),
      title: p.title.trim() || `${i + 1}. jelenet`,
      encounters: biome ? [] : foes,
      ...(kind === 'map' ? { atlasMapId: id } : {}),
    };
    return { scene, biome, placed: biome ? foes : [] };
  });
}

/** Fill a new adventure from its outline. Answers with what could not be done: the adventure is there and usable all the same. */
export async function makeOutline(
  adventure: { code: string; token: string; title: string; rulesetId: string; worldId?: string },
  outline: Outline,
  progress: (text: string) => void,
): Promise<string[]> {
  const { code, token, title, rulesetId, worldId } = adventure;
  const problems: string[] = [];
  const suggest = rulesUiFor(rulesetId).suggestFoes;
  let monsters: MonsterDef[] = [];
  if (suggest && outline.places.some((p) => p.foes)) {
    progress('Ellenfelek keresése…');
    monsters = await loadMonsters(code).catch(() => []);
  }
  const levels = Array<number>(outline.party.heroes).fill(outline.party.level);
  const scenes = outlineScenes(outline.places, (difficulty, land) => suggest?.(rulesetId, worldId, levels, difficulty, monsters, land) ?? []);
  scenes.forEach((s, i) => {
    if (outline.places[i].foes && !s.placed.length && !s.scene.encounters.length)
      problems.push(`${s.scene.title}: nem volt hozzá illő ellenfél a bestiaryban.`);
  });

  const link = await openLink({ code, token });
  try {
    const all = scenes.map((s) => s.scene);
    link.send({
      type: 'saveAdventure',
      adventure: { ...emptyAdventure(), title, backstory: outline.backstory, scenes: all, currentSceneId: all[0]?.id ?? null },
    });
    await link.until((v) => v.adventure?.scenes.length === all.length);
  } finally {
    link.close();
  }

  const drawn = scenes.filter((s) => s.biome);
  for (const [i, { scene, biome, placed }] of drawn.entries()) {
    progress(`Pálya rajzolása: ${scene.title} (${i + 1}/${drawn.length})`);
    try {
      const table = { code: (await api.openScene(code, { sceneId: scene.id })).code, token };
      const map = await openLink(table);
      try {
        await generated(biome, 'realistic', 'medium')(map.send, table);
        const { cols, rows } = MAP_SIZES.medium;
        const at = fractionToCell(cols, rows, 0.5, 0.5); // the party comes in at an edge
        for (const f of placed) map.send({ type: 'spawnMonster', ...f, at });
        const count = placed.reduce((n, f) => n + f.count, 0);
        await map.until((v) => !!v.battle.background && !!v.battle.entrance && v.battle.tokens.filter((t) => t.kind === 'npc').length >= count);
      } finally {
        map.close();
      }
    } catch (e) {
      problems.push(`${scene.title}: a pálya nem készült el (${(e as Error).message})`);
    }
  }
  return problems;
}
