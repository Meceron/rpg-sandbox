// Makes a small picture of a JPEG that is too big for the browser. It takes seconds, so it runs beside the page and not in it.
import { decodeJpegSmall } from '@rpg/shared';

self.onmessage = (e: MessageEvent<{ bytes: Uint8Array; eighths: 1 | 2 | 4 }>) => {
  const small = decodeJpegSmall(e.data.bytes, e.data.eighths);
  self.postMessage(small, { transfer: [small.data.buffer] });
};
