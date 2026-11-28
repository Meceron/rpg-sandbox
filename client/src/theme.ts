export type ThemeId = 'classic' | 'wow' | 'warcraft';

export const THEMES: { id: ThemeId; name: string; icon: string }[] = [
  { id: 'classic', name: 'Klasszikus', icon: '🌑' },
  { id: 'wow', name: 'WoW fantasy', icon: '⚔️' },
  { id: 'warcraft', name: 'Warcraft portál', icon: '🌿' },
];

const KEY = 'rpg:theme';

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

export function getTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(KEY);
    return isTheme(saved) ? saved : 'classic';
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
