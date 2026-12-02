import { useEffect } from 'react';

// The boxes of the adventure screen fold to their title line. Done on the DOM, once for the whole screen, so every panel (the rule systems'
// own ones too) can fold without knowing about it: the first child of a `.panel`, when it is or holds a heading, is its title line.
const KEY = 'rpg:folded';

/** The name a panel's state is remembered by: its title without what changes (a count, "– most te jössz"). */
export const panelKey = (title: string): string => title.replace(/\s*[(–:·].*$/s, '').trim();

const read = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};

const headOf = (panel: Element): HTMLElement | null => {
  const first = panel.firstElementChild as HTMLElement | null;
  return first && (first.matches('h2, h3, h4') || first.querySelector(':scope > h2, :scope > h3, :scope > h4')) ? first : null;
};
const titleOf = (head: HTMLElement): string => (head.matches('h2, h3, h4') ? head : head.querySelector('h2, h3, h4')!).textContent ?? '';

export function useCollapsiblePanels(el: HTMLElement | null): void {
  useEffect(() => {
    if (!el) return;
    const folded = read();
    /** Mark the title lines and put the remembered state on the panels (again after every change of the screen). */
    const apply = () => {
      for (const panel of el.querySelectorAll('.panel')) {
        const head = headOf(panel);
        if (!head) continue;
        const closed = folded.has(panelKey(titleOf(head)));
        head.classList.add('fold-head');
        if (panel.closest('[data-dock]')) head.draggable = true; // the title line is also the handle a box is moved by
        head.tabIndex = 0;
        head.setAttribute('aria-expanded', String(!closed));
        panel.toggleAttribute('data-folded', closed);
      }
    };
    const toggle = (e: Event) => {
      const target = e.target as HTMLElement;
      const head = target.closest<HTMLElement>('.fold-head');
      // the buttons and fields of a title line keep doing their own thing
      if (!head || target.closest('button, input, select, textarea, a, label')) return;
      const key = panelKey(titleOf(head));
      if (!folded.delete(key)) folded.add(key);
      localStorage.setItem(KEY, JSON.stringify([...folded]));
      apply();
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).classList.contains('fold-head')) {
        e.preventDefault();
        toggle(e);
      }
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener('click', toggle);
    el.addEventListener('keydown', onKey);
    return () => {
      watch.disconnect();
      el.removeEventListener('click', toggle);
      el.removeEventListener('keydown', onKey);
    };
  }, [el]);
}
