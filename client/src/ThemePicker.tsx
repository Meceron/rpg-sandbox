import { useState } from 'react';
import { Icon } from './icons';
import { THEMES, applyTheme, getTheme, type ThemeId } from './theme';

/** Small look switcher (classic dark / WoW fantasy / Warcraft portál) for the page headers. */
export function ThemePicker() {
  const [theme, setTheme] = useState<ThemeId>(getTheme());
  return (
    <label className="theme-picker" title="Megjelenés">
      <Icon name="brush" />
      <select
        value={theme}
        aria-label="Megjelenés"
        onChange={(e) => {
          const id = e.target.value as ThemeId;
          applyTheme(id);
          setTheme(id);
        }}
      >
        {THEMES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}
