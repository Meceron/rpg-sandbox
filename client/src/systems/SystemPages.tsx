// The pages of the rules editor. Each one changes a part of the description; the ids behind the names are made once, when something is
// added, so a renamed value stays the same for the formulas and for the sheets that are already filled in.
import {
  ITEM_RESERVED,
  cleanItems,
  columnId,
  damageDice,
  mainTrack,
  systemId,
  systemIds,
  type RuleSystem,
  type SystemAction,
  type SystemColumn,
  type SystemDef,
  type SystemField,
  type SystemList,
  type SystemOutcome,
  type SystemPage,
  type SystemTrack,
} from '@rpg/shared';
import { NumField } from '../FormFields';
import { ItemRows } from '../rules/generic';
import { FormulaField } from './FormulaField';
import { Dice, LateText, Part, RowTools, Text, listOps } from './parts';

export interface PageProps {
  m: RuleSystem;
  /** Change the module itself (name, scale, conditions ...). */
  setModule: (p: Partial<RuleSystem>) => void;
  setDef: (p: Partial<SystemDef>) => void;
}

function BasicsPage({ m, setModule, setDef }: PageProps) {
  const d = m.system;
  return (
    <>
      <Part title="A rendszer">
        <Text label="Neve" value={m.name} max={80} onChange={(name) => setModule({ name })} />
        <label>
          Leírás
          <textarea rows={3} maxLength={600} value={m.description} onChange={(e) => setModule({ description: e.target.value })} />
        </label>
      </Part>
      <Part title="Kezdeményezés" about="Harc elején mindenki ezt dobja; a nagyobb kezd.">
        <div className="sysed-line">
          <Dice label="Kocka" value={d.initiative.dice} onChange={(dice) => setDef({ initiative: { ...d.initiative, dice } })} />
          <span className="sysed-plus">+</span>
          <FormulaField
            label="Amit hozzáadsz"
            value={d.initiative.bonus}
            place={{ at: 'sheet' }}
            onChange={(bonus) => setDef({ initiative: { ...d.initiative, bonus } })}
          />
        </div>
      </Part>
      <Part title="Mozgás és méretarány" about="A távolságokat lábban számolja a térkép: egy hatszög ennyi láb széles.">
        <div className="sysed-line">
          <NumField label="Egy hatszög (láb)" value={m.hexFeet} min={1} max={100} onChange={(n) => setModule({ hexFeet: n ?? 5 })} />
          <FormulaField label="Mozgás egy körben (láb)" value={d.speed} place={{ at: 'sheet' }} onChange={(speed) => setDef({ speed })} />
        </div>
      </Part>
    </>
  );
}

function SheetPage({ m, setDef }: PageProps) {
  const d = m.system;
  const fields = d.fields;
  const ops = listOps(fields, (list) => setDef({ fields: list }));
  const groups = [...new Set(fields.map((f) => f.group))];
  const add = (group: string, name = 'Új mező') => {
    const field: SystemField = { id: systemId(name, systemIds(d)), name, type: 'number', group, min: 0, max: 99, default: 0 };
    setDef({ fields: [...fields, field] });
  };
  const newGroup = () => {
    let name = 'Új csoport';
    for (let n = 2; groups.includes(name); n++) name = `Új csoport ${n}`;
    add(name);
  };
  return (
    <Part
      title="Karakterlap"
      about="Amit a játékos beír a lapjára. A Névjegy mezői mondják meg egy sorban, ki a karakter (például „Elf · Harcos · 3”), legfeljebb öt."
    >
      {groups.map((group, g) => {
        const mine = fields.map((f, i) => ({ f, i })).filter((x) => x.f.group === group);
        return (
          <fieldset key={g} className="sys-group">
            <legend>
              <LateText
                label="A csoport neve"
                value={group}
                onCommit={(name) => setDef({ fields: fields.map((f) => (f.group === group ? { ...f, group: name } : f)) })}
              />
            </legend>
            <table className="sysed-table">
              <thead>
                <tr>
                  <th>Név</th>
                  <th>Fajta</th>
                  <th>Legkisebb</th>
                  <th>Legnagyobb</th>
                  <th>Új lapon</th>
                  <th>Névjegy</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {mine.map(({ f, i }, k) => (
                  <tr key={f.id}>
                    <td>
                      <Text hidden label={`${f.name}: név`} value={f.name} onChange={(name) => ops.patch(i, { name })} />
                    </td>
                    <td>
                      <select aria-label={`${f.name}: fajta`} value={f.type} onChange={(e) => ops.patch(i, { type: e.target.value as SystemField['type'] })}>
                        <option value="number">szám</option>
                        <option value="text">szöveg</option>
                      </select>
                    </td>
                    {f.type === 'number' ? (
                      (['min', 'max', 'default'] as const).map((key) => (
                        <td key={key}>
                          <input
                            type="number"
                            className="num"
                            style={{ width: 76 }}
                            aria-label={`${f.name}: ${{ min: 'legkisebb', max: 'legnagyobb', default: 'új lapon' }[key]}`}
                            value={f[key]}
                            onChange={(e) => ops.patch(i, { [key]: Math.round(Number(e.target.value)) || 0 })}
                          />
                        </td>
                      ))
                    ) : (
                      <td colSpan={3} className="muted small">
                        szabad szöveg
                      </td>
                    )}
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${f.name}: a névjegyen`}
                        checked={d.summary.includes(f.id)}
                        disabled={!d.summary.includes(f.id) && d.summary.length >= 5}
                        onChange={(e) => setDef({ summary: e.target.checked ? [...d.summary, f.id] : d.summary.filter((id) => id !== f.id) })}
                      />
                    </td>
                    <td>
                      <RowTools
                        name={f.name}
                        up={k > 0 ? () => ops.swap(i, mine[k - 1].i) : undefined}
                        down={k < mine.length - 1 ? () => ops.swap(i, mine[k + 1].i) : undefined}
                        remove={() => setDef({ fields: fields.filter((x) => x.id !== f.id), summary: d.summary.filter((id) => id !== f.id) })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" disabled={fields.length >= 80} onClick={() => add(group)}>
              + Mező
            </button>
          </fieldset>
        );
      })}
      <button type="button" disabled={fields.length >= 80} onClick={newGroup}>
        + Új csoport
      </button>
    </Part>
  );
}

function DerivedPage({ m, setDef }: PageProps) {
  const d = m.system;
  const ops = listOps(d.derived, (derived) => setDef({ derived }));
  return (
    <Part
      title="Számolt értékek"
      about="Amit a rendszer számol ki a lapból, például a Támadó érték. Fentről lefelé készülnek el, ezért egy képlet csak a felette állókat használhatja."
    >
      {d.derived.map((x, i) => (
        <div key={x.id} className="sysed-row">
          <Text label="Név" value={x.name} width={170} onChange={(name) => ops.patch(i, { name })} />
          <FormulaField label={`Képlet: ${x.name}`} value={x.formula} place={{ at: 'derived', index: i }} onChange={(formula) => ops.patch(i, { formula })} />
          <RowTools
            name={x.name}
            up={i > 0 ? () => ops.swap(i, i - 1) : undefined}
            down={i < d.derived.length - 1 ? () => ops.swap(i, i + 1) : undefined}
            remove={() => ops.remove(i)}
          />
        </div>
      ))}
      <button
        type="button"
        disabled={d.derived.length >= 60}
        onClick={() => ops.add({ id: systemId('Új érték', systemIds(d)), name: 'Új érték', formula: '0' })}
      >
        + Számolt érték
      </button>
    </Part>
  );
}

const COLORS = ['#5cb85c', '#d9534f', '#4a90e2', '#9b6bd6', '#e0a030', '#3fb8af', '#c0c0c0', '#d66ba0'];

function TracksPage({ m, setDef }: PageProps) {
  const d = m.system;
  const ops = listOps(d.tracks, (tracks) => setDef({ tracks }));
  /** A track is gone: nothing overflows into it any more. */
  const remove = (id: string) => setDef({ tracks: d.tracks.filter((t) => t.id !== id).map((t) => (t.overflow === id ? { ...t, overflow: undefined } : t)) });
  return (
    <Part
      title="Sávok"
      about="Ami fogy és gyógyul: életerő, mana, kitartás. A fő sáv látszik a térképen a token alatt; ha elfogy, a lény összeesik, és nem tud cselekedni."
    >
      {d.tracks.map((t, i) => {
        const patch = (p: Partial<SystemTrack>) => ops.patch(i, p);
        return (
          <fieldset key={t.id} className="sys-group sysed-card">
            <legend>{t.name || '…'}</legend>
            <div className="sysed-row">
              <Text label="Név" value={t.name} width={170} onChange={(name) => patch({ name })} />
              <Text label="Röviden" value={t.short} max={8} width={70} onChange={(short) => patch({ short })} />
              <label>
                Szín
                <input type="color" value={t.color} onChange={(e) => patch({ color: e.target.value })} />
              </label>
              <FormulaField label={`Legnagyobb értéke: ${t.name}`} value={t.max} place={{ at: 'sheet' }} onChange={(max) => patch({ max })} />
              <RowTools
                name={t.name}
                up={i > 0 ? () => ops.swap(i, i - 1) : undefined}
                down={i < d.tracks.length - 1 ? () => ops.swap(i, i + 1) : undefined}
                remove={t.main ? undefined : () => remove(t.id)}
                why={t.main ? 'A fő sáv nem törölhető: előbb jelölj ki másikat' : undefined}
              />
            </div>
            <div className="sysed-line">
              <label className="inline">
                <input
                  type="radio"
                  name="main-track"
                  checked={!!t.main}
                  onChange={() => setDef({ tracks: d.tracks.map((x) => ({ ...x, main: x.id === t.id || undefined })) })}
                />{' '}
                Fő sáv
              </label>
              <label className="inline">
                <input type="checkbox" checked={!!t.deadly} onChange={(e) => patch({ deadly: e.target.checked || undefined })} /> Ha elfogy, meghal
              </label>
              <label className="inline">
                Ami nem fér bele a veszteségből:
                <select aria-label={`${t.name}: a felesleg`} value={t.overflow ?? ''} onChange={(e) => patch({ overflow: e.target.value || undefined })}>
                  <option value="">elvész</option>
                  {d.tracks
                    .filter((x) => x.id !== t.id)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        átmegy ide: {x.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </fieldset>
        );
      })}
      <button
        type="button"
        disabled={d.tracks.length >= 8}
        onClick={() =>
          ops.add({ id: systemId('Új sáv', systemIds(d)), name: 'Új sáv', short: 'Új', color: COLORS[d.tracks.length % COLORS.length], max: '10' })
        }
      >
        + Sáv
      </button>
    </Part>
  );
}

function ListsPage({ m, setDef }: PageProps) {
  const d = m.system;
  const ops = listOps(d.lists, (lists) => setDef({ lists }));
  /** The columns changed: the rows a new sheet starts with get the new ones and lose the old ones. */
  const setColumns = (i: number, columns: SystemColumn[]) => {
    const next: SystemList = { ...d.lists[i], columns };
    ops.patch(i, { columns, start: cleanItems(next, next.start) });
  };
  return (
    <Part
      title="Felszerelés"
      about="Listák a lapon, például a fegyverek. Az oszlopaik számát a képletek is látják: mindig azt, amelyik a lény kezében van. A kocka-oszlop adja a sebzés kockáját."
    >
      {d.lists.map((l, i) => {
        const cols = listOps(l.columns, (c) => setColumns(i, c));
        return (
          <fieldset key={l.id} className="sys-group sysed-card">
            <legend>{l.name || '…'}</legend>
            <div className="sysed-row">
              <Text label="A lista neve" value={l.name} onChange={(name) => ops.patch(i, { name })} />
              <RowTools
                name={l.name}
                up={i > 0 ? () => ops.swap(i, i - 1) : undefined}
                down={i < d.lists.length - 1 ? () => ops.swap(i, i + 1) : undefined}
                remove={() => ops.remove(i)}
              />
            </div>
            <h4>Oszlopok</h4>
            {!!l.columns.length && (
              <table className="sysed-table">
                <thead>
                  <tr>
                    <th>Név</th>
                    <th>Fajta</th>
                    <th>Új soron</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {l.columns.map((c, k) => (
                    <tr key={c.id}>
                      <td>
                        <Text hidden label={`${l.name}, ${c.name}: név`} value={c.name} onChange={(name) => cols.patch(k, { name })} />
                      </td>
                      <td>
                        <select
                          aria-label={`${l.name}, ${c.name}: fajta`}
                          value={c.type}
                          onChange={(e) => cols.patch(k, e.target.value === 'dice' ? { type: 'dice', default: '1d6' } : { type: 'number', default: 0 })}
                        >
                          <option value="number">szám</option>
                          <option value="dice">kocka</option>
                        </select>
                      </td>
                      <td>
                        {c.type === 'dice' ? (
                          <Dice hidden label={`${l.name}, ${c.name}: új soron`} value={String(c.default)} onChange={(v) => cols.patch(k, { default: v })} />
                        ) : (
                          <input
                            type="number"
                            className="num"
                            style={{ width: 76 }}
                            aria-label={`${l.name}, ${c.name}: új soron`}
                            value={Number(c.default)}
                            onChange={(e) => cols.patch(k, { default: Number(e.target.value) || 0 })}
                          />
                        )}
                      </td>
                      <td>
                        <RowTools
                          name={`${l.name}, ${c.name}`}
                          up={k > 0 ? () => cols.swap(k, k - 1) : undefined}
                          down={k < l.columns.length - 1 ? () => cols.swap(k, k + 1) : undefined}
                          remove={() => cols.remove(k)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <button
              type="button"
              disabled={l.columns.length >= 12}
              onClick={() =>
                cols.add({
                  id: columnId(
                    'Új oszlop',
                    l.columns.map((c) => c.id),
                  ),
                  name: 'Új oszlop',
                  type: 'number',
                  default: 0,
                })
              }
            >
              + Oszlop
            </button>
            <h4>Amivel egy új karakter indul</h4>
            <ItemRows list={l} items={l.start} max={10} onChange={(start) => ops.patch(i, { start })} />
          </fieldset>
        );
      })}
      <button
        type="button"
        disabled={d.lists.length >= 6}
        onClick={() => ops.add({ id: systemId('Új lista', systemIds(d)), name: 'Új lista', columns: [], start: [] })}
      >
        + Lista
      </button>
    </Part>
  );
}

function ActionsPage({ m, setDef }: PageProps) {
  const d = m.system;
  const ops = listOps(d.actions, (actions) => setDef({ actions }));
  const add = () =>
    ops.add({
      id: systemId('Új akció', systemIds(d)),
      name: 'Új akció',
      label: 'bónusz',
      dice: d.actions[0]?.dice ?? '1d20',
      bonus: '0',
      against: '10',
      range: '5',
      perTurn: '1',
      values: [],
      outcomes: [
        { name: 'siker', when: 'margin >= 0', hit: true, effects: [{ track: mainTrack(d)?.id ?? d.tracks[0]?.id ?? '', amount: '1' }] },
        { name: 'kudarc', hit: false, effects: [] },
      ],
    });
  return (
    <>
      <p className="muted small">
        Amit egy lény egy másik ellen tehet. Dob, hozzáad valamit, és az eredményt a célpont egyik értékével veti össze. A kettő különbsége dönti el, mi
        történik.
      </p>
      {d.actions.map((a, i) => (
        <ActionCard
          key={a.id}
          d={d}
          a={a}
          index={i}
          patch={(p) => ops.patch(i, p)}
          tools={
            <RowTools
              name={a.name}
              up={i > 0 ? () => ops.swap(i, i - 1) : undefined}
              down={i < d.actions.length - 1 ? () => ops.swap(i, i + 1) : undefined}
              remove={() => ops.remove(i)}
            />
          }
        />
      ))}
      <button type="button" disabled={d.actions.length >= 20} onClick={add}>
        + Akció
      </button>
    </>
  );
}

function ActionCard({
  d,
  a,
  index,
  patch,
  tools,
}: {
  d: SystemDef;
  a: SystemAction;
  index: number;
  patch: (p: Partial<SystemAction>) => void;
  tools: React.ReactNode;
}) {
  const list = d.lists.find((l) => l.id === a.list);
  const diceColumns = list?.columns.filter((c) => c.type === 'dice') ?? [];
  const damageKind = a.damage === undefined ? '' : a.damage.startsWith('item.') ? a.damage : 'own';
  const values = listOps(a.values, (v) => patch({ values: v }));
  const outcomes = listOps(a.outcomes, (o) => patch({ outcomes: o }));
  /** What it is done with changed: a damage taken from the old list goes. */
  const setList = (id: string) => {
    const next = d.lists.find((l) => l.id === id);
    const fromItem = a.damage?.startsWith('item.');
    const column = next?.columns.find((c) => c.type === 'dice');
    patch({ list: next?.id, ...(fromItem ? { damage: column ? `item.${column.id}` : undefined } : {}) });
  };
  return (
    <Part title={a.name || '…'}>
      <div className="sysed-row">
        <Text label="Az akció neve" value={a.name} onChange={(name) => patch({ name })} />
        <label>
          Mivel csinálja?
          <select value={a.list ?? ''} onChange={(e) => setList(e.target.value)}>
            <option value="">eszköz nélkül</option>
            {d.lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        {tools}
      </div>

      <h4>1. A dobás</h4>
      <div className="sysed-line">
        <Dice label="Kocka" value={a.dice} onChange={(dice) => patch({ dice })} />
        <span className="sysed-plus">+</span>
        <FormulaField label="Amit hozzáad" value={a.bonus} place={{ at: 'mine' }} onChange={(bonus) => patch({ bonus })} />
        <span className="sysed-plus">ez ellen:</span>
        <FormulaField label="A célpont értéke" value={a.against} place={{ at: 'theirs' }} onChange={(against) => patch({ against })} />
      </div>
      <p className="muted small">A helyzeti módosítót (hátulról, félhomályban …) a játékos a dobásnál írja be, és magától hozzáadódik.</p>
      <div className="sysed-line">
        <Text label="A hozzáadott érték neve a naplóban" value={a.label} max={20} width={150} onChange={(label) => patch({ label })} />
        <FormulaField label="Hatótáv (láb)" value={a.range} place={{ at: 'mine' }} onChange={(range) => patch({ range })} />
        <FormulaField label="Hányszor egy körben" value={a.perTurn} place={{ at: 'mine' }} onChange={(perTurn) => patch({ perTurn })} />
      </div>

      <h4>2. A sebzés kockája</h4>
      <div className="sysed-line">
        <label>
          Honnan jön?
          <select value={damageKind} onChange={(e) => patch({ damage: e.target.value === '' ? undefined : e.target.value === 'own' ? '1d6' : e.target.value })}>
            <option value="">nincs sebzésdobás</option>
            <option value="own">mindig ugyanaz a kocka</option>
            {diceColumns.map((c) => (
              <option key={c.id} value={`item.${c.id}`}>
                {list!.name}: {c.name}
              </option>
            ))}
            {damageKind.startsWith('item.') && !diceColumns.some((c) => `item.${c.id}` === damageKind) && <option value={damageKind}>(törölt oszlop)</option>}
          </select>
        </label>
        {damageKind === 'own' && <Dice label="Kocka" value={a.damage!} onChange={(damage) => patch({ damage })} />}
      </div>

      <h4>3. Részeredmények</h4>
      <p className="muted small">Ha egy számot több helyen is használnál (például a páncél utáni sebet), itt adj neki nevet.</p>
      {a.values.map((v, k) => (
        <div key={v.id} className="sysed-row">
          <Text label="Név" value={v.name} width={170} onChange={(name) => values.patch(k, { name })} />
          <FormulaField
            label={`Képlet: ${v.name}`}
            value={v.formula}
            place={{ at: 'value', action: index, index: k }}
            onChange={(formula) => values.patch(k, { formula })}
          />
          <RowTools
            name={v.name}
            up={k > 0 ? () => values.swap(k, k - 1) : undefined}
            down={k < a.values.length - 1 ? () => values.swap(k, k + 1) : undefined}
            remove={() => values.remove(k)}
          />
        </div>
      ))}
      <button
        type="button"
        disabled={a.values.length >= 20}
        onClick={() => values.add({ id: systemId('Részeredmény', systemIds(d)), name: 'Részeredmény', formula: '0' })}
      >
        + Részeredmény
      </button>

      <h4>4. Mi történik?</h4>
      <p className="muted small">
        Fentről lefelé az első történik meg, amelyiknek a feltétele igaz. A legritkábbat (például a kritikus találatot) tedd felülre.
      </p>
      {a.outcomes.map((o, k) => (
        <OutcomeCard
          key={k}
          d={d}
          o={o}
          index={index}
          first={k === 0}
          patch={(p) => outcomes.patch(k, p)}
          tools={
            <RowTools
              name={o.name}
              up={k > 0 ? () => outcomes.swap(k, k - 1) : undefined}
              down={k < a.outcomes.length - 1 ? () => outcomes.swap(k, k + 1) : undefined}
              remove={() => outcomes.remove(k)}
            />
          }
        />
      ))}
      <button
        type="button"
        disabled={a.outcomes.length >= 10}
        onClick={() => patch({ outcomes: [{ name: 'kritikus', when: 'margin >= 10', hit: true, effects: [] }, ...a.outcomes] })}
      >
        + Kimenetel (felülre)
      </button>
    </Part>
  );
}

function OutcomeCard({
  d,
  o,
  index,
  first,
  patch,
  tools,
}: {
  d: SystemDef;
  o: SystemOutcome;
  index: number;
  first: boolean;
  patch: (p: Partial<SystemOutcome>) => void;
  tools: React.ReactNode;
}) {
  const place = { at: 'outcome', action: index } as const;
  const effects = listOps(o.effects, (e) => patch({ effects: e }));
  return (
    <fieldset className={`sys-group sysed-card outcome ${o.hit ? 'hit' : ''}`}>
      <legend>{o.name || '…'}</legend>
      <div className="sysed-row">
        <Text label="Neve a naplóban" value={o.name} width={150} onChange={(name) => patch({ name })} />
        <label>
          Mikor?
          <select value={o.when === undefined ? '' : 'when'} onChange={(e) => patch({ when: e.target.value ? 'margin >= 0' : undefined })}>
            <option value="when">ha ez igaz</option>
            <option value="">{first ? 'mindig' : 'minden más esetben'}</option>
          </select>
        </label>
        {o.when !== undefined && <FormulaField condition label={`Feltétel: ${o.name}`} value={o.when} place={place} onChange={(when) => patch({ when })} />}
        <label className="inline">
          <input type="checkbox" checked={o.hit} onChange={(e) => patch({ hit: e.target.checked })} /> Eltalálta
        </label>
        {tools}
      </div>
      {o.effects.map((e, k) => {
        const track = d.tracks.find((t) => t.id === e.track);
        const over = d.tracks.find((t) => t.id === track?.overflow);
        return (
          <div key={k} className="sysed-row effect">
            <FormulaField label="A célpont ennyit veszít" value={e.amount} place={place} onChange={(amount) => effects.patch(k, { amount })} />
            <label>
              ebből a sávból
              <select value={track ? e.track : ''} onChange={(ev) => effects.patch(k, { track: ev.target.value })}>
                {!track && <option value="">– válassz –</option>}
                {d.tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {over && (
              <label className="inline">
                <input type="checkbox" checked={e.spill !== false} onChange={(ev) => effects.patch(k, { spill: ev.target.checked ? undefined : false })} /> a
                felesleg továbbmegy ide: {over.name}
              </label>
            )}
            <button type="button" className="btn-mini danger" aria-label={`${o.name}: ${k + 1}. veszteség törlése`} onClick={() => effects.remove(k)}>
              ✕
            </button>
          </div>
        );
      })}
      <button
        type="button"
        disabled={o.effects.length >= 6 || !d.tracks.length}
        onClick={() =>
          effects.add({ track: mainTrack(d)?.id ?? d.tracks[0].id, amount: damageDice(d.actions[index]) || d.actions[index].damage ? 'damage' : '1' })
        }
      >
        + Veszteség
      </button>
    </fieldset>
  );
}

const STATE_ICONS = ['⬇️', '💫', '🩸', '🔥', '❄️', '☠️', '😱', '🕸️', '👁️', '🛡️', '💤', '⚡'];

function StatesPage({ m, setModule }: PageProps) {
  const states = listOps(m.conditions, (conditions) => setModule({ conditions }));
  const glossary = m.glossary ?? [];
  const words = listOps(glossary, (g) => setModule({ glossary: g }));
  return (
    <>
      <Part title="Állapotok" about="Amit a DM egy tokenre tehet. Jelzés a térképen; a dobásokat nem változtatja meg magától.">
        {m.conditions.map((c, i) => (
          <div key={c.id} className="sysed-row">
            <Text label="Név" value={c.name} width={170} onChange={(name) => states.patch(i, { name })} />
            <Text label="Röviden" value={c.short} max={4} width={70} onChange={(short) => states.patch(i, { short })} />
            <label>
              Jel
              <select value={c.icon} onChange={(e) => states.patch(i, { icon: e.target.value })}>
                {[...new Set([c.icon, ...STATE_ICONS])].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label className="grow">
              Mit jelent? (elhagyható)
              <input value={c.text ?? ''} maxLength={1000} onChange={(e) => states.patch(i, { text: e.target.value })} />
            </label>
            <RowTools
              name={c.name}
              up={i > 0 ? () => states.swap(i, i - 1) : undefined}
              down={i < m.conditions.length - 1 ? () => states.swap(i, i + 1) : undefined}
              remove={() => states.remove(i)}
            />
          </div>
        ))}
        <button
          type="button"
          disabled={m.conditions.length >= 40}
          onClick={() =>
            states.add({
              id: systemId(
                'Új állapot',
                m.conditions.map((c) => c.id),
                ITEM_RESERVED,
              ),
              name: 'Új állapot',
              short: 'Új',
              icon: STATE_ICONS[m.conditions.length % STATE_ICONS.length],
            })
          }
        >
          + Állapot
        </button>
      </Part>
      <Part title="Szabálymagyarázatok" about="Az asztalnál a szabálykereső ezeket is megtalálja.">
        {glossary.map((g, i) => (
          <div key={i} className="sysed-row">
            <Text label="Név" value={g.name} width={170} onChange={(name) => words.patch(i, { name })} />
            <label className="grow">
              Szöveg
              <textarea rows={2} maxLength={1000} value={g.text} onChange={(e) => words.patch(i, { text: e.target.value })} />
            </label>
            <RowTools
              name={g.name}
              up={i > 0 ? () => words.swap(i, i - 1) : undefined}
              down={i < glossary.length - 1 ? () => words.swap(i, i + 1) : undefined}
              remove={() => words.remove(i)}
            />
          </div>
        ))}
        <button type="button" disabled={glossary.length >= 100} onClick={() => words.add({ name: 'Új szabály', text: '' })}>
          + Magyarázat
        </button>
      </Part>
    </>
  );
}

export const PAGES: { id: SystemPage; name: string; Page: (p: PageProps) => React.ReactNode }[] = [
  { id: 'basics', name: 'Alapok', Page: BasicsPage },
  { id: 'sheet', name: 'Karakterlap', Page: SheetPage },
  { id: 'derived', name: 'Számolt értékek', Page: DerivedPage },
  { id: 'tracks', name: 'Sávok', Page: TracksPage },
  { id: 'lists', name: 'Felszerelés', Page: ListsPage },
  { id: 'actions', name: 'Akciók', Page: ActionsPage },
  { id: 'states', name: 'Állapotok', Page: StatesPage },
];
