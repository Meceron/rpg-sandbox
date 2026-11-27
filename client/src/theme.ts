export type ThemeId = 'classic' | 'wow';

export const THEMES: { id: ThemeId; name: string; icon: string }[] = [
  { id: 'classic', name: 'Klasszikus', icon: '🌑' },
  { id: 'wow', name: 'WoW fantasy', icon: '⚔️' },
];

const KEY = 'rpg:theme';

export function getTheme(): ThemeId {
  try {
    return localStorage.getItem(KEY) === 'wow' ? 'wow' : 'classic';
  } catch {
    return 'classic';
  }
}

/** Switch the look: the theme is a data attribute on <html>, remembered in the browser. */
export function applyTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode: the choice just is not remembered */
  }
}
