import { useState } from 'react';
import styles from './AgeRangeField.module.css';

/** Границы возраста включительны; старые несмежные списки не объединяем молча. */
export function ageBounds(raw: string): [number, number] | null {
  const parts = raw.split(',').map((v) => v.trim()).filter(Boolean);
  if (!parts.length) return null;
  const ranges: [number, number][] = [];
  for (const part of parts) {
    if (part.toLowerCase().includes('подрост')) { ranges.push([12, 17]); continue; }
    const m = /^(\d{1,3})(?:\s*[-–—]\s*(\d{1,3})|(\+))?$/.exec(part);
    if (!m) return null;
    const from = Number(m[1]);
    const to = m[3] ? 120 : Number(m[2] ?? m[1]);
    if (from > to || to > 120) return null;
    ranges.push([from, to]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let [from, to] = ranges[0]!;
  for (const [lo, hi] of ranges.slice(1)) {
    if (lo > to + 1) return null;
    to = Math.max(to, hi);
  }
  return [from, to];
}

export function displayAge(raw: string | null | undefined): string {
  if (!raw) return '';
  const bounds = ageBounds(raw);
  if (!bounds) return raw;
  const [from, to] = bounds;
  return to === 120 ? `${from}+` : `${from}–${to}`;
}

export function AgeRangeField({ value, onChange, disabled = false }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const initial = ageBounds(value);
  const [from, setFrom] = useState(initial?.[0] ?? 18);
  const [to, setTo] = useState(initial?.[1] ?? 120);
  const [active, setActive] = useState(initial !== null);
  const update = (low: number, high: number) => {
    setFrom(low); setTo(high); setActive(true);
    onChange(high === 120 ? `${low}+` : `${low}-${high}`);
  };
  return <fieldset className={styles.range}>
    <legend>Возраст группы</legend>
    {value && !active && <p>Сохранённый возраст: {value}. Выберите единый диапазон, чтобы изменить его.</p>}
    <div className={styles.controls}><label>От <select aria-label="Возраст от" disabled={disabled} value={active ? from : ''} onChange={(e) => { const low = Number(e.target.value); update(low, Math.max(low, to)); }}>
      {!active && <option value="">Не указан</option>}
      {Array.from({length: 121}, (_, n) => <option key={n} value={n}>{n}</option>)}
    </select></label>{' '}
    <label>До <select aria-label="Возраст до" disabled={disabled} value={active ? to : ''} onChange={(e) => { const high = Number(e.target.value); update(Math.min(from, high), high); }}>
      {!active && <option value="">Не указан</option>}
      {Array.from({length: 120}, (_, n) => <option key={n} value={n}>{n}</option>)}
      <option value={120}>Без ограничения</option>
    </select></label>{' '}
    <button type="button" disabled={disabled} onClick={() => { setActive(false); onChange(''); }}>Не указан</button></div>
    <p className={styles.hint}>Границы включаются в диапазон. Выберите «Без ограничения» для возраста от указанного значения и старше.</p>
  </fieldset>;
}
