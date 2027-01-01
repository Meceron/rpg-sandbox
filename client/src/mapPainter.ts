// Draws a generated map. The photo style takes seconds and needs its photographs, so it is drawn beside the page (paintWorker.ts).
import { renderMap, type RenderedMap, type RenderOptions } from '@rpg/shared';

export interface PaintJob {
  id: number;
  terrain: string[];
  cols: number;
  rows: number;
  opts: RenderOptions;
}
export type PaintAnswer = { id: number; img: RenderedMap } | { id: number; error: string };

const waiting = new Map<number, { resolve: (img: RenderedMap) => void; reject: (e: Error) => void }>();
let worker: Worker | null = null;
let last = 0;

/** One worker for the page: it keeps the decoded photographs for the next drawing. */
function painter(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./paintWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<PaintAnswer>) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if ('img' in data) job?.resolve(data.img);
    else job?.reject(new Error(data.error));
  };
  worker.onerror = () => {
    for (const job of waiting.values()) job.reject(new Error('A térkép rajzolása nem sikerült.'));
    waiting.clear();
    worker?.terminate();
    worker = null; // the next drawing starts afresh
  };
  return worker;
}

export async function paintPicture(terrain: string[], cols: number, rows: number, opts: RenderOptions): Promise<RenderedMap> {
  if (opts.style !== 'photo') return renderMap(terrain, cols, rows, opts);
  return new Promise((resolve, reject) => {
    const id = ++last;
    waiting.set(id, { resolve, reject });
    painter().postMessage({ id, terrain, cols, rows, opts } satisfies PaintJob);
  });
}
