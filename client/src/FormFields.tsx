import { useEffect, useState } from 'react';
import type { Trait } from '@rpg/shared';

/** A comma separated list in one text box (committed when it loses focus). */
export function ListField({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => setText(value.join(', ')), [value]);
  return (
    <label>
      {label}
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() =>
          onChange(
            text
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          )
        }
      />
    </label>
  );
}

export function NumField({
  label,
  value,
  onChange,
  min,
  max,
  width = 90,
}: {
  label: string;
  value: number | undefined;
  onChange: (n: number | undefined) => void;
  min?: number;
  max?: number;
  width?: number;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        style={{ width }}
        value={value ?? ''}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
      />
    </label>
  );
}

/** A list of named texts (the traits of a monster or a race). */
export function TraitEditor({ label, value, onChange }: { label: string; value: Trait[]; onChange: (t: Trait[]) => void }) {
  return (
    <div className="trait-editor">
      <div className="btn-row">
        <b>{label}</b>
        <button onClick={() => onChange([...value, { name: '', text: '' }])}>+ hozzáadás</button>
      </div>
      {value.map((t, i) => (
        <div key={i} className="panel trait-row">
          <div className="row">
            <input
              className="grow"
              value={t.name}
              placeholder="Neve"
              onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <button className="danger" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              ✕
            </button>
          </div>
          <textarea
            rows={2}
            value={t.text ?? ''}
            placeholder="Leírás"
            onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
          />
        </div>
      ))}
    </div>
  );
}
