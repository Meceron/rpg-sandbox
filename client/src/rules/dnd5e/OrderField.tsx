import { CLASS_ORDERS, orderFeatureOf, type Character, type Derived } from '@rpg/shared';

/**
 * The 2024 cleric's Divine Order or druid's Primal Order: chosen once at level 1 (the DM may change it). Nothing for a hero without the
 * feature. While none is chosen, the martial order's training counts and none of the other's bonuses.
 */
export function OrderField({ draft, d, onChange }: { draft: Character; d: Derived; onChange: (p: Partial<Character>) => void }) {
  const feature = orderFeatureOf(d.features);
  if (!feature) return null;
  const options = CLASS_ORDERS.filter((o) => o.feature === feature);
  const title = feature === 'divine order' ? 'Divine Order' : 'Primal Order';
  return (
    <div className="languages">
      <label className="small">
        <span className="muted">{title}: </span>
        <select value={draft.order ?? ''} aria-label={title} onChange={(e) => onChange({ order: e.target.value || undefined })}>
          <option value="">– válassz (addig a harci rend jártassága számít) –</option>
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
