/** What a tool hidden in the DM's console hears when something wants it in sight (it bubbles from the panel). */
export const SHOW_TOOL = 'rpg:show-tool';

/** Bring a panel into sight: unfold it in the sidebar, or open the console's drawer it is in. */
export function showPanel(selector: string): void {
  const panel = document.querySelector<HTMLElement>(selector);
  if (!panel) return;
  if (panel.hasAttribute('data-folded')) panel.querySelector<HTMLElement>('.fold-head')?.click();
  panel.dispatchEvent(new CustomEvent(SHOW_TOOL, { bubbles: true }));
  window.setTimeout(() => panel.scrollIntoView({ block: 'nearest' }), 50);
}
