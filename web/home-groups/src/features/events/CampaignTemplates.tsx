import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiPost } from '../../shared/api/client';
import type { CampaignSummary } from '../../../../../src/home-groups/events/contracts';
import type { EventTemplate } from '../../../../../src/home-groups/events/message-contracts';
import { useEventsQuery } from './EventsScreen';
import styles from './Events.module.css';

export function CampaignTemplates({ row }: { row: CampaignSummary }) {
  const list = useEventsQuery<EventTemplate[]>('templates?campaign=' + row.id);
  const defaults = useEventsQuery<Record<string, { templateId: string; offset: number; time: string }>>('campaigns/' + row.id + '/template-defaults');
  const [id, setId] = useState('');
  const [first, setFirst] = useState(1);
  const [last, setLast] = useState(row.durationDays);
  const [slot, setSlot] = useState('participants');
  const [offset, setOffset] = useState(0);
  const [time, setTime] = useState('07:00');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const selected = list.data?.find((template) => template.id === id);
  const [edit, setEdit] = useState<EventTemplate>();
  const apply = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const outcome = await apiPost<{ filled: number; skipped: number; missing: number }>('events/campaigns/' + row.id + '/apply-templates',
        { templateId: id, first, last, slot, offset, time });
      setResult(`Заполнено: ${outcome.filled}. Пропущено: ${outcome.skipped}. Дней не найдено: ${outcome.missing}.`);
      await cache.invalidateQueries({ queryKey: ['events'] });
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const duplicate = async (source: EventTemplate, programId: string | null) => {
    try {
      const copy = await apiPost<EventTemplate>('events/templates/create', { sourceId: source.id, title: source.title, programId });
      await list.refetch();
      setId(copy.id);
      setResult('Копия сохранена.');
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    try {
      await apiPost('events/templates/' + edit.id + '/save', { ...edit, ...edit.content });
      setEdit(undefined);
      await list.refetch();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  return <section className={styles.notice}>
    <h3>Шаблоны кампании</h3>
    <form className={styles.form} onSubmit={(e) => void apply(e)}>
      <label>Шаблон<select required value={id} onChange={(e) => { setId(e.target.value); setEdit(undefined); }}>
        <option value="">Выберите шаблон</option>{list.data?.map((t) => <option value={t.id} key={t.id}>{t.title} · {t.programId ? 'кампания' : 'общая библиотека'}</option>)}
      </select></label>
      <div className={styles.fields}>
        <label>С дня<input required type="number" min={1} max={row.durationDays} value={first} onChange={(e) => setFirst(Number(e.target.value))} /></label>
        <label>По день<input required type="number" min={first} max={row.durationDays} value={last} onChange={(e) => setLast(Number(e.target.value))} /></label>
        <label>Сообщения<select value={slot} onChange={(e) => {
          const next = e.target.value;
          setSlot(next);
          const saved = defaults.data?.[next];
          if (saved) { setId(saved.templateId); setOffset(saved.offset); setTime(saved.time); }
        }}><option value="participants">Участникам</option><option value="leaders">Ведущим</option></select></label>
        <label>Смещение от дня события<input required type="number" min={-30} max={30} value={offset} onChange={(e) => setOffset(Number(e.target.value))} /></label>
        <label>Время (Москва)<input required type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      </div>
      <div className={styles.toolbar}>
        {defaults.data?.[slot] && <button type="button" onClick={() => {
          const saved = defaults.data?.[slot];
          if (saved) { setId(saved.templateId); setOffset(saved.offset); setTime(saved.time); }
        }}>Взять время и шаблон из настроек</button>}
        <button type="submit" disabled={!selected || busy}>Применить к дням</button>
        {selected && <button type="button" onClick={() => setEdit(selected)}>Править шаблон</button>}
        {selected && <button type="button" onClick={() => void duplicate(selected, selected.programId ? null : row.id)}>
          {selected.programId ? 'Сохранить в общую библиотеку' : 'Копировать в кампанию'}
        </button>}
      </div>
    </form>
    {edit && <form className={styles.form} onSubmit={(e) => void save(e)}>
      <label>Название шаблона<input value={edit.title} required onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
      <label>Текст шаблона<textarea value={edit.content.content.text} onChange={(e) =>
        setEdit({ ...edit, content: { ...edit.content, content: { ...edit.content.content, text: e.target.value } } })} /></label>
      <button type="submit">Сохранить шаблон</button>
    </form>}
    {result && <p role="status">{result}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
