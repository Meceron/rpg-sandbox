import { useEffect, useState } from 'react';

/** A number field that takes over what was typed when it is left (or on Enter). */
export function Num({
  value,
  onChange,
  min,
  max,
  width = 56,
  disabled,
  label,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  width?: number;
  disabled?: boolean;
  label?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText(String(value));
  }, [value]);
  const commit = () => {
    const n = Number(text);
    if (text.trim() !== '' && Number.isFinite(n)) onChange(Math.round(n));
    else setText(String(value));
  };
  return (
    <input
      className="num"
      style={{ width }}
      type="number"
      disabled={disabled}
      aria-label={label}
      value={text}
      min={min}
      max={max}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
