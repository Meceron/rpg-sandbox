import { modules, SPELL_SCHOOLS, type Ability, type RulesModule, type SpellDef } from '@rpg/shared';
import { IconPicker } from './IconPicker';
import { ListField, NumField } from './FormFields';
import { rulesUiByEngine } from './rules';

type Patch = (p: Record<string, unknown>) => void;

export const blankSpell = (): SpellDef => ({
  id: '',
  name: '',
  source: 'WoW',
  level: 1,
  school: 'V',
  castingTime: 'action',
  castingText: '1 akció',
  range: '60 láb',
  components: 'V, S',
  duration: 'Azonnali',
  concentration: false,
  ritual: false,
  text: '',
});

const ABILITY_NAMES: Record<Ability, string> = { str: 'Erő', dex: 'Ügyesség', con: 'Állóképesség', int: 'Intelligencia', wis: 'Bölcsesség', cha: 'Karizma' };
const SHAPES = { sphere: 'gömb', cone: 'kúp', line: 'vonal', cube: 'kocka', cylinder: 'henger', emanation: 'aura' } as const;
const TIMES = { action: 'akció', bonus: 'bónusz cselekvés', reaction: 'reakció', longer: 'hosszabb' } as const;

/** The form of a spell: what the book says about it (shared by every rule set), and the fields the game reads its rules from. */
export function SpellForm({ d, patch }: { d: SpellDef; patch: Patch }) {
  const damage = d.damage ?? [];
  const engines = [...new Map((modules.list('rules') as RulesModule[]).filter((m) => m.spellEffects?.length).map((m) => [m.engine, m])).values()];
  const setDamage = (i: number, p: Partial<(typeof damage)[number]>) => patch({ damage: damage.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  return (
    <>
      <div className="spell-icon-row">
        <b>Ikon</b> <span className="muted small">(az akciósávon és a leírásban; a feltöltött kép megelőzi)</span>
        <IconPicker value={d.icon} onChange={(icon) => patch({ icon })} />
      </div>
      <div className="row">
        <label>
          Szint
          <select value={d.level} onChange={(e) => patch({ level: Number(e.target.value) })}>
            <option value={0}>Trükk</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
              <option key={l} value={l}>
                {l}. szint
              </option>
            ))}
          </select>
        </label>
        <label>
          Iskola
          <select value={d.school} onChange={(e) => patch({ school: e.target.value })}>
            {Object.entries(SPELL_SCHOOLS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kasztolási idő
          <select value={d.castingTime} onChange={(e) => patch({ castingTime: e.target.value })}>
            {Object.entries(TIMES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Idő szövegesen
          <input value={d.castingText} onChange={(e) => patch({ castingText: e.target.value })} />
        </label>
      </div>
      <div className="row">
        <label>
          Hatótáv
          <input value={d.range} onChange={(e) => patch({ range: e.target.value })} />
        </label>
        <label className="grow">
          Összetevők
          <input value={d.components} onChange={(e) => patch({ components: e.target.value })} />
        </label>
        <label>
          Időtartam
          <input value={d.duration} onChange={(e) => patch({ duration: e.target.value })} />
        </label>
        <label>
          <input type="checkbox" checked={d.concentration} onChange={(e) => patch({ concentration: e.target.checked })} /> koncentráció
        </label>
        <label>
          <input type="checkbox" checked={d.ritual} onChange={(e) => patch({ ritual: e.target.checked })} /> rituálé
        </label>
      </div>
      <ListField label="Osztálylista (vesszővel; üres: mindegyiké)" value={d.classes ?? []} onChange={(v) => patch({ classes: v })} />
      <label>
        Leírás
        <textarea rows={9} value={d.text} onChange={(e) => patch({ text: e.target.value })} />
      </label>
      <label>
        Magasabb szinten
        <textarea rows={3} value={d.higher ?? ''} onChange={(e) => patch({ higher: e.target.value })} />
      </label>

      <h4>Szabályok (amit a játék a kasztoláskor használ)</h4>
      <p className="muted small">
        Ezeket a mezőket a motor közvetlenül olvassa. A leírásból kiolvasott hatások (jelölés, buff, dartok…) lejjebb, a szabályrendszer saját részében vannak.
      </p>
      <div className="row">
        <label>
          Támadás
          <select value={d.attack ?? ''} onChange={(e) => patch({ attack: e.target.value || undefined })}>
            <option value="">nincs</option>
            <option value="melee">közelharci varázstámadás</option>
            <option value="ranged">távolsági varázstámadás</option>
          </select>
        </label>
        <label>
          Mentő
          <select
            value={d.save?.ability ?? ''}
            onChange={(e) => patch({ save: e.target.value ? { ability: e.target.value, half: d.save?.half ?? false } : undefined })}
          >
            <option value="">nincs</option>
            {Object.entries(ABILITY_NAMES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {d.save && (
          <label>
            <input type="checkbox" checked={d.save.half} onChange={(e) => patch({ save: { ...d.save, half: e.target.checked } })} /> sikernél a fele
          </label>
        )}
        <label>
          Gyógyítás
          <input
            style={{ width: 80 }}
            placeholder="pl. 2d8"
            value={d.heal?.dice ?? ''}
            onChange={(e) => patch({ heal: e.target.value ? { dice: e.target.value, addMod: d.heal?.addMod ?? true } : undefined })}
          />
        </label>
        {d.heal && (
          <label>
            <input type="checkbox" checked={d.heal.addMod} onChange={(e) => patch({ heal: { ...d.heal, addMod: e.target.checked } })} /> + képesség-módosító
          </label>
        )}
        <label>
          Szintenként több kocka
          <input style={{ width: 80 }} placeholder="pl. 1d6" value={d.higherDice ?? ''} onChange={(e) => patch({ higherDice: e.target.value || undefined })} />
        </label>
      </div>
      <div className="row">
        <b>Sebzés</b>
        {damage.map((p, i) => (
          <span key={i} className="btn-row">
            <input style={{ width: 70 }} placeholder="2d6" value={p.dice} onChange={(e) => setDamage(i, { dice: e.target.value })} />
            <input style={{ width: 90 }} placeholder="típus" value={p.type} onChange={(e) => setDamage(i, { type: e.target.value })} />
            <button onClick={() => patch({ damage: damage.filter((_, k) => k !== i) })} title="Sor törlése">
              ✕
            </button>
          </span>
        ))}
        <button onClick={() => patch({ damage: [...damage, { dice: '1d6', flat: 0, type: 'fire' }] })}>+ sebzéssor</button>
      </div>
      <ListField
        label="Állapotok (azonosítók vesszővel, pl. paralyzed)"
        value={d.conditions ?? []}
        onChange={(v) => patch({ conditions: v.length ? v : undefined })}
      />
      <div className="row">
        <NumField label="Állapot ennyi körig" value={d.conditionRounds} min={1} max={99} onChange={(n) => patch({ conditionRounds: n })} />
        <label>
          Terület
          <select
            value={d.area?.shape ?? ''}
            onChange={(e) =>
              patch({
                area: e.target.value ? { shape: e.target.value, size: d.area?.size ?? 20, origin: d.area?.origin ?? 'point' } : undefined,
                persistent: e.target.value ? d.persistent : undefined,
              })
            }
          >
            <option value="">nincs</option>
            {Object.entries(SHAPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {d.area && (
          <>
            <NumField label="Méret (láb)" value={d.area.size} min={1} max={1000} onChange={(n) => patch({ area: { ...d.area, size: n ?? 5 } })} />
            <label>
              Honnan
              <select value={d.area.origin} onChange={(e) => patch({ area: { ...d.area, origin: e.target.value } })}>
                <option value="point">a hatótávon belüli pont</option>
                <option value="self">a kasztolóból</option>
              </select>
            </label>
            <label>
              <input type="checkbox" checked={!!d.persistent} onChange={(e) => patch({ persistent: e.target.checked || undefined })} /> a pályán marad (tartós
              zóna)
            </label>
            {d.persistent && <NumField label="Zóna körei" value={d.zoneRounds} min={1} max={99} onChange={(n) => patch({ zoneRounds: n })} />}
          </>
        )}
      </div>
      {/* the rule systems that understand spell effects bring their own form (the effects are kept by engine id) */}
      {engines.map((m) => {
        const Form = rulesUiByEngine(m.engine)?.SpellEffects;
        return Form ? <Form key={m.engine} spell={d} patch={patch} /> : null;
      })}
    </>
  );
}
