export type ThemeId = 'bronze' | 'classic' | 'wow' | 'warcraft';

export const THEMES: { id: ThemeId; name: string; icon: string }[] = [
  { id: 'bronze', name: 'Bronz', icon: '🛡️' },
  { id: 'classic', name: 'Klasszikus', icon: '🌑' },
  { id: 'wow', name: 'WoW fantasy', icon: '⚔️' },
  { id: 'warcraft', name: 'Warcraft portál', icon: '🌿' },
];

// Up to 2026 the choice was kept under OLD_KEY, and 'classic' was saved there for everybody at the first visit, chosen or not: only the
// other two are taken over from it, so the rest see the new look.
const OLD_KEY = 'rpg:theme';
const KEY = 'rpg:look';

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

export function getTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(KEY);
    if (isTheme(saved)) return saved;
    const old = localStorage.getItem(OLD_KEY);
    return isTheme(old) && old !== 'classic' ? old : 'bronze';
  } catch {
    return 'bronze';
  }
}

/** The optional Forever Horde picture of the Warcraft theme (local only, see scripts/fetch-theme-assets.mjs): used when it loads. */
const HORDE_BACKGROUND = '/theme-assets/warcraft/forever-horde.jpg';

function probeBackground(): void {
  delete document.documentElement.dataset.bg;
  const img = new Image();
  img.onload = () => {
    if (document.documentElement.dataset.theme === 'warcraft') document.documentElement.dataset.bg = 'horde';
  };
  img.src = HORDE_BACKGROUND; // a missing file is no image (a 404 or the app's own page): nothing happens, the grove stays
}

/** Switch the look: the theme is a data attribute on <html>, remembered in the browser. */
export function applyTheme(id: ThemeId): void {
  document.documentElement.dataset.theme = id;
  if (id === 'warcraft') probeBackground();
  else delete document.documentElement.dataset.bg;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode: the choice just is not remembered */
  }
}
