// What a new scene's map starts as: the first thing done on the scene's own table (see server/src/scenetable.ts).
import { BIOMES, biomeById, fractionToCell, generateMap, type ClientMsg, type MapStyle } from '@rpg/shared';
import { uploadRoomMap, type Session } from './api';
import { applyAsBattleMap } from './BattleTools';
import { GENERATED_NAME, paintMap } from './MapGenerator';
import { importUvtt } from './uvttImport';

/** Answers with what to tell the DM. */
export type Begin = (send: (m: ClientMsg) => void, session: Session) => Promise<string>;

export const MAP_SIZES = {
  small: { label: 'Kicsi (20 × 14)', cols: 20, rows: 14 },
  medium: { label: 'Közepes (30 × 20)', cols: 30, rows: 20 },
  big: { label: 'Nagy (45 × 30)', cols: 45, rows: 30 },
};

export const generated =
  (biomeId: string, style: MapStyle, size: keyof typeof MAP_SIZES): Begin =>
  async (send, session) => {
    const biome = biomeById(biomeId) ?? BIOMES[0];
    const seed = String(Math.floor(Math.random() * 1_000_000));
    const { cols, rows } = MAP_SIZES[size];
    const layout = generateMap({ biome, cols, rows, seed, ...biome.gen });
    const { file } = await paintMap(layout.terrain, layout.cols, layout.rows, { biome, seed, style, treeScale: 1, decor: 1, areas: [] });
    const up = await uploadRoomMap(session, file, { name: GENERATED_NAME });
    send({ type: 'setBattleBackground', mapId: up.id, cols: layout.cols, rows: layout.rows, feetPerHex: 5, opacity: 1, land: biome.id, style });
    send({ type: 'setTerrainRows', rows: layout.terrain });
    send({ type: 'setEntrance', cell: fractionToCell(layout.cols, layout.rows, layout.entrance.x, layout.entrance.y) });
    return 'A pálya kész. Másikat a Jelenet fülön, a Kép és rács panelen generálhatsz.';
  };

export const picture =
  (file: File): Begin =>
  async (send, session) => {
    if (/\.(dd2vtt|uvtt|df2vtt)$/i.test(file.name)) return importUvtt(send, session, file, 1);
    const up = await uploadRoomMap(session, file, { name: file.name.replace(/\.[^.]+$/, '') });
    return applyAsBattleMap(send, session, { id: up.id, image: up.file }, 20, 5);
  };
