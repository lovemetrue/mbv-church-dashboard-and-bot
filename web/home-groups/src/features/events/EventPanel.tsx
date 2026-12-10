import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '@contracts';
import { Drawer } from '../../shared/ui';
import { API_BASE } from '../../shared/api/base';
import { apiPost } from '../../shared/api/client';
import type { CalendarEvent } from '../../../../../src/home-groups/events/contracts';
import type { EventFile } from '../../../../../src/home-groups/events/contracts';
import { EventMessagesPanel } from './Messages';
import { useEventsQuery } from './queries';
import styles from './Events.module.css';

type Rights = NonNullable<Me['events']>;
export function EventPanel({ event, date, programId, rights, close, saved }: {
  event?: CalendarEvent; date: string; programId?: string; rights: Rights;
  close: () => void; saved: (event: CalendarEvent) => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState(!event);
  const [draft, setDraft] = useState(() => ({
    title: event?.title ?? '', description: event?.description ?? '', location: event?.location ?? '',
    linkUrl: event?.linkUrl ?? '', linkLabel: event?.linkLabel ?? '', date: event?.date ?? date,
    startsAt: event?.startsAt ?? '', endsAt: event?.endsAt ?? '',
  }));
  const [timed, setTimed] = useState(Boolean(event?.startsAt));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [preview, setPreview] = useState<EventFile>();
  const cache = useQueryClient();
  const path = `calendar/${event?.id ?? ''}`;
  const files = useEventsQuery<EventFile[]>(path + '/files', Boolean(event));
  const write = rights.write && !event?.archived;
  const refresh = () => cache.invalidateQueries({ queryKey: ['events'] });
  const title = event?.title || (event?.day ? `День ${event.day} · Материалы готовятся` : 'Новое событие');
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (change: BeforeUnloadEvent) => { change.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const complete = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const row = await apiPost<CalendarEvent>('events/' + (event ? path + '/save' : 'calendar/create'), {
        ...draft, startsAt: timed ? draft.startsAt : null, endsAt: timed ? draft.endsAt : null,
        version: event?.version, programId,
      });
      setEditing(false);
      setDirty(false);
      await refresh();
      saved(row);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const upload = async (file: File) => {
    if (!event || !write) return;
    setError(undefined);
    setBusy(true);
    try {
      const request = await fetch(API_BASE + 'events/' + path + '/files?' + new URLSearchParams({ name: file.name }), {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, credentials: 'same-origin',
      });
      if (!request.ok) {
        const problem = await request.json().catch(() => null) as { message?: string } | null;
        throw new Error(problem?.message ?? 'Не удалось загрузить файл.');
      }
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const remove = async (file?: EventFile) => {
    if (!event || !write || !window.confirm(file ? 'Убрать файл из материалов события?' : 'Удалить событие и отменить его запланированные сообщения?')) return;
    try {
      await apiPost('events/' + path + (file ? '/files/' + file.id + '/detach' : '/delete'), { version: event.version });
      setPreview(undefined);
      if (!file) close();
      await refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  function field(key: keyof typeof draft, value: string) {
    setDraft({ ...draft, [key]: value });
    setDirty(true);
  }
  const fileUrl = (file: EventFile) => API_BASE + 'events/' + path + '/files/' + file.id;
  const requestClose = () => { if (!dirty || window.confirm('Закрыть форму с несохранёнными изменениями?')) close(); };
  return <Drawer label="Событие календаря" title={title} subtitle={event?.archived ? 'Архив · только просмотр' : 'Материалы для служителей'} onClose={requestClose}><section className={styles.eventEditor} aria-labelledby="event-title" onPaste={(e) => {
    if (!write || !event || busy) return;
    const file = [...e.clipboardData.files].find((item) => item.type.startsWith('image/'));
    if (file) { e.preventDefault(); void upload(file); }
  }}>
    <h3 ref={titleRef} id="event-title" tabIndex={-1} className="visually-hidden">{title}</h3>
    {editing ? <form className={styles.form} onSubmit={(e) => void complete(e)}>
      <label>Тема<input required={!event?.day} value={draft.title} maxLength={160} onChange={(e) => field('title', e.target.value)} /></label>
      <label>Описание<textarea value={draft.description} maxLength={12000} onChange={(e) => field('description', e.target.value)} /></label>
      <div className={styles.fields}>
        <label>Дата<input required type="date" value={draft.date} onChange={(e) => field('date', e.target.value)} /></label>
        <label>Место<input value={draft.location} maxLength={300} onChange={(e) => field('location', e.target.value)} /></label>
        <label>Ссылка<input type="url" value={draft.linkUrl} onChange={(e) => field('linkUrl', e.target.value)} /></label>
        <label>Подпись ссылки<input value={draft.linkLabel} maxLength={160} onChange={(e) => field('linkLabel', e.target.value)} /></label>
      </div>
      <label className={styles.checkbox}><input type="checkbox" checked={!timed} onChange={(e) => { setTimed(!e.target.checked); setDirty(true); }} /> Весь день</label>
      {timed && <div className={styles.fields}>
        <label>Начало<input required type="time" value={draft.startsAt} onChange={(e) => field('startsAt', e.target.value)} /></label>
        <label>Окончание<input type="time" value={draft.endsAt} onChange={(e) => field('endsAt', e.target.value)} /></label>
      </div>}
      <div className={styles.toolbar}><button type="submit" disabled={busy}>Сохранить</button>{event && <button type="button" onClick={() => { if (!dirty || window.confirm('Отменить изменения?')) { setEditing(false); setDirty(false); } }}>Отмена</button>}</div>
    </form> : event && <>
      <p>{event.date} · {event.startsAt ? event.startsAt + (event.endsAt ? '–' + event.endsAt : '') : 'Весь день'}{event.location ? ' · ' + event.location : ''}</p>
      {event.description && <p className={styles.text}>{event.description}</p>}
      {event.linkUrl && <a href={event.linkUrl} target="_blank" rel="noreferrer">{event.linkLabel || event.linkUrl}</a>}
      {write && <div className={styles.toolbar}>
        <button type="button" onClick={() => { setDraft({ title: event.title, description: event.description, location: event.location, linkUrl: event.linkUrl, linkLabel: event.linkLabel, date: event.date, startsAt: event.startsAt ?? '', endsAt: event.endsAt ?? '' }); setTimed(Boolean(event.startsAt)); setEditing(true); }}>Редактировать</button>
        <button type="button" onClick={() => void remove()}>Удалить событие</button>
      </div>}
    </>}
    {event && <section>
      <h4>Внутренние материалы</h4>
      {files.isError && <p role="alert">Не удалось загрузить материалы. <button onClick={() => void files.refetch()}>Повторить</button></p>}
      <ul className={styles.list}>{files.data?.map((file) => <li key={file.id}>
        <button type="button" onClick={() => setPreview(file)}>{file.filename}</button>
        {write && <button type="button" onClick={() => void remove(file)} aria-label={'Убрать ' + file.filename}>Убрать</button>}
      </li>)}</ul>
      {write && <label>Добавить файл или вставить изображение через Ctrl+V
        <input type="file" accept="image/png,image/jpeg,application/pdf" disabled={busy}
          onChange={(e) => { const selected = e.target.files?.[0]; if (selected) void upload(selected); e.target.value = ''; }} />
      </label>}
      {preview && <div className={styles.preview}>
        <div className={styles.toolbar}>
          <a href={fileUrl(preview) + '?download=1'}>Скачать {preview.filename}</a>
          <button type="button" onClick={() => setPreview(undefined)}>Закрыть просмотр</button>
        </div>
        {preview.mime === 'application/pdf'
          ? <><iframe src={fileUrl(preview)} sandbox="" title={preview.filename} /><p>Если PDF не открылся, скачайте файл по ссылке выше.</p></>
          : <img src={fileUrl(preview)} alt={preview.filename} onError={() => setError('Не удалось показать файл. Попробуйте скачать оригинал.')} />}
      </div>}
    </section>}
    {event && rights.campaign && <EventMessagesPanel event={event} write={write} files={files.data ?? []} />}
    {error && <p role="alert">{error}</p>}
  </section></Drawer>;
}
