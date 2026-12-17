// What the action bar asks the panels to do, and what they answer. The bar does not throw dice or check rules itself: it hands the attack or
// the spell to its panel, which runs it as if its button had been pressed, or says why not.
import { useSyncExternalStore } from 'react';

export interface ActionRequest {
  n: number;
  tokenId: string;
  kind: 'attack' | 'spell';
  id: string;
}

export interface Notice {
  n: number;
  text: string;
}

let seq = 0;
let request: ActionRequest | null = null;
let notice: Notice | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => (listeners.add(cb), () => void listeners.delete(cb));
const getRequest = () => request;
const getNotice = () => notice;

export function requestAction(r: Omit<ActionRequest, 'n'>): void {
  request = { ...r, n: ++seq };
  notice = null;
  emit();
}

/** The panel took it over: it is not run a second time. */
export function takeRequest(n: number): void {
  if (request?.n !== n) return;
  request = null;
  emit();
}

/** Why the action of the bar cannot be done (shown above the bar). */
export function refuse(text: string): void {
  notice = { n: ++seq, text };
  emit();
}

export function dismissNotice(n: number): void {
  if (notice?.n !== n) return;
  notice = null;
  emit();
}

export function useActionRequest(kind: ActionRequest['kind'], tokenId: string | undefined): ActionRequest | null {
  const r = useSyncExternalStore(subscribe, getRequest, getRequest);
  return r && r.kind === kind && r.tokenId === tokenId ? r : null;
}

export const useNotice = (): Notice | null => useSyncExternalStore(subscribe, getNotice, getNotice);

/** Bring a panel of the sidebar into sight, opening it if it is folded. */
export function showPanel(selector: string): void {
  const panel = document.querySelector<HTMLElement>(selector);
  if (!panel) return;
  if (panel.hasAttribute('data-folded')) panel.querySelector<HTMLElement>('.fold-head')?.click();
  window.setTimeout(() => panel.scrollIntoView({ block: 'nearest' }), 50);
}
