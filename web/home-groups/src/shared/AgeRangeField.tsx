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

const AGE_STOPS = [18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 120] as const;

export function AgeRangeField({ value, onChange, disabled = false }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const initial = ageBounds(value);
  // Сохранённая граница между отметками остаётся точной, пока пользователь сам не изменит диапазон.
  const [stops] = useState(() => [...new Set([...AGE_STOPS, ...((initial ?? []).filter((n) => n >= 18 && n <= 65))])].sort((a, b) => a - b));
  const [from, setFrom] = useState(initial && initial[0] >= 18 && initial[0] <= 65 ? initial[0] : 18);
  const [to, setTo] = useState(initial && (initial[1] === 120 || (initial[1] >= 18 && initial[1] <= 65)) ? initial[1] : 120);
  const [active, setActive] = useState(initial !== null && initial[0] >= 18 && initial[0] <= 65 && (initial[1] === 120 || (initial[1] >= 18 && initial[1] <= 65)));
  const startIndex = stops.indexOf(from);
  const endIndex = stops.indexOf(to);
  const percent = (index: number) => `${index / (stops.length - 1) * 100}%`;
  const update = (low: number, high: number) => {
    setFrom(low); setTo(high); setActive(true);
    onChange(high === 120 ? `${low}+` : `${low}-${high}`);
  };
  return <fieldset className={styles.range}>
    <legend>Возраст группы</legend>
    {value && !active && <p className={styles.hint}>Сохранённый возраст: {value}. Он не изменится, пока вы не выберете новые границы.</p>}
    <div className={styles.values}>
      <span>От: <b>{active ? from : 'не указан'}</b></span>
      <span>До: <b>{active ? (to === 120 ? '∞' : to) : 'не указан'}</b></span>
      <button type="button" disabled={disabled} onClick={() => { setActive(false); onChange(''); }}>Не указан</button>
    </div>
    <div className={`${styles.slider} ${startIndex === endIndex ? styles.overlap : ''}`}>
      <div className={styles.track} />
      <div className={styles.selected} style={{ left: percent(startIndex), right: `${100 - endIndex / (stops.length - 1) * 100}%` }} />
      <input type="range" min={0} max={stops.length - 1} step={1} value={startIndex} disabled={disabled} aria-label="Возраст от" aria-valuetext={String(from)} onChange={(e) => { const low = stops[Number(e.target.value)]!; update(Math.min(low, 65), Math.max(Math.min(low, 65), to)); }} />
      <input type="range" min={0} max={stops.length - 1} step={1} value={endIndex} disabled={disabled} aria-label="Возраст до" aria-valuetext={to === 120 ? 'без верхней границы' : String(to)} onChange={(e) => { const high = stops[Number(e.target.value)]!; update(Math.min(from, high), high); }} />
    </div>
    <div className={styles.ticks} aria-hidden="true">{AGE_STOPS.map((n) => <span key={n} style={{ left: percent(stops.indexOf(n)) }}>{n === 120 ? '∞' : n}</span>)}</div>
    <p className={styles.hint}>Передвиньте бегунки: указанные границы входят в диапазон, «∞» означает без верхней границы.</p>
  </fieldset>;
}
