// Looks for the hex grid drawn on a map picture. It takes seconds, so it runs beside the page and not in it.
import { detectHexGrid } from '@rpg/shared';

self.onmessage = (e: MessageEvent<{ data: Uint8ClampedArray; width: number; height: number }>) => self.postMessage(detectHexGrid(e.data));
