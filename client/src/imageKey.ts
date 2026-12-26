import { useEffect, useState, useSyncExternalStore } from 'react';
import { getAuth } from './api';

// An <img> cannot send the Authorization header, so pictures are asked for with a signed, expiring KEY in the address (?k=), never
// with the session token. The server issues it (POST /api/auth/image-key), it opens pictures only and lapses within two hours; it
// stays the same during one hour, so the addresses and the browser's cache do not change all the time. It is renewed here.

let key = '';
const listeners = new Set<() => void>();
const set = (k: string) => {
  if (k === key) return;
  key = k;
  listeners.forEach((l) => l());
};

/** The current image key ('' before the first one arrived). For code that is not a component. */
export const getImageKey = (): string => key;

/** The current image key; the component draws again when it is renewed. */
export function useImageKey(): string {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => key,
    () => key, // drawn without a browser (the tests)
  );
}

export async function refreshImageKey(): Promise<void> {
  const token = getAuth()?.token;
  if (!token) return set('');
  const res = await fetch('/api/auth/image-key', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return; // a dead session shows up at the next ordinary call, which logs out
  set(((await res.json()) as { key: string }).key);
}

/**
 * Keep an image key fresh while the user is logged in (`active`). Returns true once the first key is there, so the screens that
 * show pictures can wait for it instead of drawing broken images.
 */
export function useImageKeys(active: boolean): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!active) {
      set('');
      setReady(false);
      return;
    }
    let stopped = false;
    refreshImageKey()
      .catch(() => undefined)
      .finally(() => !stopped && setReady(true));
    const timer = setInterval(() => void refreshImageKey().catch(() => undefined), 20 * 60 * 1000); // a key lives at least an hour
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [active]);
  return ready;
}
