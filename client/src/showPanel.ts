/** What a panel hidden in the drawer hears when something wants it in sight (it bubbles from the panel). */
export const SHOW_TOOL = 'rpg:show-tool';

/** Bring a panel into sight: open the drawer it is in. */
export function showPanel(selector: string): void {
  const panel = document.querySelector<HTMLElement>(selector);
  if (!panel) return;
  panel.dispatchEvent(new CustomEvent(SHOW_TOOL, { bubbles: true }));
  window.setTimeout(() => panel.scrollIntoView({ block: 'nearest' }), 50);
}
