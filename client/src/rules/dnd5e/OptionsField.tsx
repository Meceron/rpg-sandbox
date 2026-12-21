import { optionFeaturesOf, type Character, type Derived } from '@rpg/shared';

/**
 * The options of the hero's features that offer a choice (the Hunter's Hunter's Prey, Defensive Tactics ...): one selector each. Nothing
 * for a hero without such a feature. The chosen option works like a feature of its own; in a fight it cannot be changed.
 */
export function OptionsField({ draft, d, onChange }: { draft: Character; d: Derived; onChange: (p: Partial<Character>) => void }) {
  const features = optionFeaturesOf(d.features);
  if (!features.length) return null;
  const set = (feature: string, key: string) => {
    const next = { ...(draft.options ?? {}) };
    if (key) next[feature] = key;
    else delete next[feature];
    onChange({ options: Object.keys(next).length ? next : undefined });
  };
  return (
    <div className="languages">
      {features.map((f) => (
        <label key={f.feature} className="small">
          <span className="muted">{f.label}: </span>
          <select value={draft.options?.[f.feature] ?? ''} aria-label={f.label} onChange={(e) => set(f.feature, e.target.value)}>
            <option value="">– válassz –</option>
            {f.options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
