import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE } from '../../shared/api/base';
import { LoadingState } from '../../shared/ui';
import { apiPost } from '../../shared/api/client';
import type { CalendarEvent } from '../../../../../src/home-groups/events/contracts';
import type { EventAudience, EventChannel, EventMessage, EventRecipient, MessageContent } from '../../../../../src/home-groups/events/message-contracts';
import type { EventTemplate } from '../../../../../src/home-groups/events/message-contracts';
import type { EventFile } from '../../../../../src/home-groups/events/contracts';
import { useEventsQuery } from './queries';
import styles from './Events.module.css';

const names: Record<string, string> = {
  draft: 'Черновик', scheduled: 'Запланировано', sending: 'Отправляется', accepted: 'Принято провайдером',
  partial: 'Принято частично', failed: 'Ошибка', unknown: 'Результат неизвестен', excluded: 'Получатели недоступны',
  no_recipients: 'Нет получателей', cancelled: 'Отменено', pending: 'Ожидает отправки',
};
const roles = { participants: 'Участники', leaders: 'Ведущие', coordinators: 'Координаторы', distributors: 'Распределители' } as const;

interface Preview { message: EventMessage; eligible: number; total: number; recipients: EventRecipient[]; error: string | null }
interface JournalRow {
  personRef: string;
  address: string | null;
  reason: string | null;
  parts: { position: number; state: string; error: string | null; attempts: number; acceptedAt: string | null }[];
}
interface Person { ref: string; name: string; hasMax: boolean; hasEmail: boolean }
const time = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short' });
function local(at: string | null) { return at ? time.format(new Date(at)).replace(' ', 'T') : ''; }

export function EventMessagesPanel({ event, write, files }: { event: CalendarEvent; write: boolean; files: EventFile[] }) {
  const panel = useEventsQuery<EventMessage[]>('messages?event=' + event.id);
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState<'leaders' | 'participants' | 'manual'>();
  const message = panel.data?.find((row) => row.id === selected);
  const empty = (scope: 'leaders' | 'participants') =>
    !panel.data?.some((row) => row.audience.scope === 'campaign' && row.audience.roles.length === 1 && row.audience.roles.includes(scope));
  return <section className={styles.event}>
    <h4>Сообщения</h4>
    {panel.isError && <p role="alert">Не удалось загрузить сообщения. <button onClick={() => void panel.refetch()}>Повторить</button></p>}
    <ul className={styles.list}>{panel.data?.map((row) => <li key={row.id}>
      <button onClick={() => { setSelected(row.id); setCreating(undefined); }}>
        {row.title} · {row.channel === 'max' ? 'MAX' : 'Электронная почта'} · {names[row.status] ?? row.status}
      </button>
    </li>)}</ul>
    {write && <div className={styles.toolbar}>
      {event.programId && empty('leaders') && <button onClick={() => { setSelected(undefined); setCreating('leaders'); }}>Ведущим</button>}
      {event.programId && empty('participants') && <button onClick={() => { setSelected(undefined); setCreating('participants'); }}>Участникам</button>}
      <button onClick={() => { setSelected(undefined); setCreating('manual'); }}>Добавить сообщение</button>
    </div>}
    {(message || creating) && <MessageDetail key={message?.id ?? creating} write={write} message={message} event={event}
      files={files} preset={creating} saved={(row) => { setCreating(undefined); setSelected(row.id); }} />}
  </section>;
}

export function MessageList({ program, write }: { program?: string; write: boolean }) {
  const [filter, setFilter] = useState('');
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [batch, setBatch] = useState<Record<string, string>>({});
  const [result, setResult] = useState('');
  const cache = useQueryClient();
  const query = useEventsQuery<EventMessage[]>('messages?' + new URLSearchParams({
    ...(program ? { campaign: program } : {}), ...(filter ? { status: filter } : {}), offset: String(offset),
  }));
  const detail = useEventsQuery<EventMessage>('messages/' + selected, selected !== undefined);
  const submit = async () => {
    if (!window.confirm('Запланировать выбранные сообщения по указанному московскому времени?')) return;
    try {
      const results = await apiPost<{ id: string; ok: boolean; message?: string }[]>('events/messages/batch', {
        items: Object.entries(batch).map(([id, at]) => ({ id, at, confirm: true, version: query.data?.find((row) => row.id === id)?.version })),
      });
      setResult(`Запланировано: ${results.filter((row) => row.ok).length}. ` + results.filter((row) => !row.ok)
        .map((row) => (query.data?.find((item) => item.id === row.id)?.title ?? 'Сообщение') + ' — ' + row.message).join(' '));
      setBatch({});
      await cache.invalidateQueries({ queryKey: ['events'] });
    } catch (reason) { setResult(reason instanceof Error ? reason.message : String(reason)); }
  };
  return <section className={styles.panel}>
    <h2>Рассылки</h2><p className={styles.muted}>Сообщения выбранной кампании. Время отправки — московское.</p>
    <label className={styles.statusFilter}>Статус<select value={filter} onChange={(e) => { setFilter(e.target.value); setOffset(0); setBatch({}); }}>
      <option value="">Все</option><option value="draft">Черновики</option><option value="scheduled">Запланировано</option><option value="errors">Ошибки</option>
    </select></label>
    {query.isError && <p role="alert">Не удалось загрузить рассылки. <button onClick={() => void query.refetch()}>Повторить</button></p>}
    {query.isPending && <LoadingState />}
    {!query.isPending && !query.isError && query.data?.length === 0 && <div className={styles.empty}><h3>{filter ? 'Нет сообщений с таким статусом' : 'Рассылок пока нет'}</h3><p>{filter ? 'Выберите другой статус или покажите все сообщения.' : 'Откройте событие в календаре, чтобы подготовить сообщение ведущим, участникам или другим получателям.'}</p></div>}
    <ul className={styles.list}>{query.data?.map((row) => <li key={row.id}>
      {write && row.state === 'draft' && <input aria-label={'Выбрать ' + row.title} type="checkbox" checked={row.id in batch}
        onChange={(e) => { const next = { ...batch }; if (e.target.checked) next[row.id] = local(row.scheduledAt); else delete next[row.id]; setBatch(next); }} />}
      <button onClick={() => setSelected(row.id)}>{row.eventDate} · {row.title} · {row.channel.toUpperCase()} · {names[row.status] ?? row.status}</button>
      {row.id in batch && <input aria-label={'Время для ' + row.title} type="datetime-local" value={batch[row.id]}
        onChange={(e) => setBatch({ ...batch, [row.id]: e.target.value })} />}
    </li>)}</ul>
    <div className={styles.toolbar}>
      {offset > 0 && <button onClick={() => { setOffset(offset - 50); setBatch({}); }}>Назад</button>}
      {query.data?.length === 50 && <button onClick={() => { setOffset(offset + 50); setBatch({}); }}>Далее</button>}
      {Object.keys(batch).length > 0 && <button onClick={() => void submit()}>Запланировать выбранные</button>}
    </div>
    {result && <p role="status">{result}</p>}
    {detail.data && <MessageDetail key={detail.data.id} message={detail.data} write={write} files={[]} saved={() => undefined} />}
  </section>;
}

function MessageDetail({ event, message, write, files, preset, saved }: {
  event?: CalendarEvent; message?: EventMessage; write: boolean; files: EventFile[];
  preset?: 'participants' | 'leaders' | 'manual'; saved: (m: EventMessage) => void;
}) {
  const [editing, setEditing] = useState(!message);
  const [title, setTitle] = useState(message?.title ?? (preset === 'leaders' ? 'Ведущим' : preset === 'participants' ? 'Участникам' : ''));
  const [channel, setChannel] = useState<EventChannel>(message?.channel ?? 'max');
  const [content, setContent] = useState<MessageContent>(message?.content ?? { text: '', subject: '', files: [] });
  const [audience, setAudience] = useState<EventAudience>(message?.audience ?? {
    scope: event?.programId && preset !== 'manual' ? 'campaign' : 'manual',
    roles: preset === 'participants' || preset === 'leaders' ? [preset] : [], groups: [], include: [], exclude: [],
  });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(local(message?.scheduledAt ?? null));
  const [relative, setRelative] = useState(false);
  const [offset, setOffset] = useState(0);
  const [clock, setClock] = useState('07:00');
  const [previewing, setPreviewing] = useState(Boolean(message));
  const [journal, setJournal] = useState<number>();
  const cache = useQueryClient();
  const path = 'messages/' + message?.id;
  const programId = event?.programId ?? message?.programId;
  const attachments = useEventsQuery<EventFile[]>(path + '/files', Boolean(message));
  const preview = useEventsQuery<Preview>(path + '/preview', Boolean(message && previewing));
  const results = useEventsQuery<JournalRow[]>(path + '/journal?offset=' + journal, Boolean(message && journal !== undefined));
  const library = useEventsQuery<EventTemplate[]>('templates' + (programId ? '?campaign=' + programId : ''), write && editing);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const row = await apiPost<EventMessage>('events/' + (message ? path + '/save' : 'messages/create/' + event?.id),
        { title, channel, content, audience, version: message?.version });
      await cache.invalidateQueries({ queryKey: ['events'] });
      setEditing(false);
      saved(row);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const action = async (command: string) => {
    if (!window.confirm(command === 'send' ? 'Поставить это сообщение в очередь на отправку сейчас?' : 'Подтвердить действие с рассылкой?')) return;
    setBusy(true);
    setError(undefined);
    try {
      await apiPost('events/' + path + '/' + command, { version: message?.version, confirm: true, at, ...(command === 'schedule' && relative ? { offset, time: clock } : {}) });
      setPreviewing(false);
      await cache.invalidateQueries({ queryKey: ['events'] });
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const resolve = async (person: string, position: number, verdict: 'accepted' | 'failed') => {
    const prompt = verdict === 'accepted'
      ? 'Подтверждаете, что провайдер принял эту часть?'
      : 'Подтверждаете, что провайдер точно не принял часть? После этого её можно будет отправить повторно.';
    if (!window.confirm(prompt)) return;
    try {
      await apiPost('events/' + path + '/resolve', { person, position, verdict, confirm: true });
      await cache.invalidateQueries({ queryKey: ['events'] });
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const saveTemplate = async (program: string | null) => {
    try {
      await apiPost('events/templates/create', { title, channel, content, audience, programId: program, eventId: event?.id });
      await library.refetch();
      setError(undefined);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const upload = async (file: File) => {
    setBusy(true);
    try {
      const response = await fetch(API_BASE + 'events/' + path + '/files?' + new URLSearchParams({ name: file.name }), {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
      });
      if (!response.ok) {
        const details = await response.json().catch(() => null) as { message?: string } | null;
        throw new Error(details?.message ?? 'Не удалось загрузить файл.');
      }
      await cache.invalidateQueries({ queryKey: ['events'] });
      setError(undefined);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  const choices = [...new Map([...files, ...attachments.data ?? []].map((file) => [file.id, file])).values()];
  const editable = write && (!message || ['draft', 'scheduled'].includes(message.state));
  const visible = preview.data;
  return <div className={styles.notice}>
    {editing && editable ? <form className={styles.form} onSubmit={(e) => void submit(e)}>
      <label>Название<input required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Канал<select value={channel} onChange={(e) => {
        const next = e.target.value as EventChannel;
        setChannel(next);
        if (next === 'email') setAudience({ ...audience, scope: 'manual', roles: [], groups: [] });
      }}><option value="max">MAX</option><option value="email">Электронная почта</option></select></label>
      {channel === 'email' && <label>Тема письма<input maxLength={200} value={content.subject} onChange={(e) => setContent({ ...content, subject: e.target.value })} /></label>}
      <label>Текст<textarea maxLength={20000} value={content.text} onChange={(e) => setContent({ ...content, text: e.target.value })} /></label>
      {channel === 'max' && <label>Охват<select value={audience.scope} onChange={(e) => setAudience({ ...audience, scope: e.target.value as EventAudience['scope'] })}>
        {programId && <option value="campaign">Участники этой кампании</option>}
        <option value="groups">Все функционирующие домашние группы</option><option value="manual">Только выбранные люди</option>
      </select></label>}
      {audience.scope !== 'manual' && <>
        <div className={styles.toolbar}>{Object.entries(roles).map(([key, label]) => {
          const value = key as keyof typeof roles;
          return <label className={styles.checkbox} key={key}><input type="checkbox" checked={audience.roles.includes(value)}
            onChange={(e) => setAudience({ ...audience, roles: e.target.checked ? [...audience.roles, value] : audience.roles.filter((r) => r !== value) })} />{label}</label>;
        })}</div>
        <label>Номера групп через запятую
          <input defaultValue={audience.groups.join(', ')} inputMode="text" onBlur={(e) => {
            const values = e.target.value.split(',').map((x) => x.trim()).filter(Boolean);
            if (values.every((x) => /^\d+$/.test(x) && Number.isSafeInteger(Number(x)) && Number(x) > 0)) setAudience({ ...audience, groups: values.map(Number) });
            else setError('Введите номера групп через запятую.');
          }} />
        </label>
      </>}
      <RecipientPicker audience={audience} onChange={setAudience} email={channel === 'email'} />
      {choices.length > 0 && <fieldset><legend>Вложения сообщения</legend>{choices.map((file) => <label className={styles.checkbox} key={file.id}>
        <input type="checkbox" checked={content.files.includes(file.id)}
          onChange={(e) => setContent({ ...content, files: e.target.checked ? [...content.files, file.id] : content.files.filter((id) => id !== file.id) })} />
        {file.filename}
      </label>)}</fieldset>}
      {library.data && library.data.length > 0 && <label>Вставить шаблон<select value="" onChange={(e) => {
        const template = library.data.find((item) => item.id === e.target.value);
        if (!template || (template.content.audience.scope === 'campaign' && !programId)) return;
        setTitle(template.title); setChannel(template.channel); setContent(template.content.content); setAudience(template.content.audience);
      }}><option value="">Выберите шаблон</option>{library.data.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>}
      {message?.state === 'scheduled' && <p>Изменения применятся к отправке {local(message.scheduledAt).replace('T', ' ')} по Москве.</p>}
      <div className={styles.toolbar}>
        <p className={styles.muted}>Сохраните черновик, чтобы проверить получателей и выбрать время отправки. Сохранение ничего не отправляет.</p>
        <button type="submit" disabled={busy}>Сохранить сообщение</button>
        {message && <button type="button" onClick={() => {
          setTitle(message.title); setChannel(message.channel); setContent(message.content); setAudience(message.audience); setEditing(false);
        }}>Отмена</button>}
        <button type="button" disabled={!title} onClick={() => void saveTemplate(null)}>В общую библиотеку</button>
        {programId && <button type="button" disabled={!title} onClick={() => void saveTemplate(programId)}>В шаблоны кампании</button>}
      </div>
    </form> : message && <>
      <h4>{message.title}</h4>
      <p>{names[message.status] ?? message.status} · {message.channel === 'max' ? 'MAX' : 'Электронная почта'}
        {message.scheduledAt && ' · ' + local(message.scheduledAt).replace('T', ' ') + ' МСК'}</p>
      {message.content.subject && <p>{message.content.subject}</p>}
      <p className={styles.text}>{message.content.text}</p>
      {!!attachments.data?.length && <ul>{attachments.data.map((file) => <li key={file.id}>
        <a href={API_BASE + 'events/' + path + '/files/' + file.id} target="_blank" rel="noreferrer">{file.filename}</a></li>)}</ul>}
      {write && message.state === 'draft' && <label>Загрузить вложение сообщения<input type="file" accept="image/png,image/jpeg,application/pdf" disabled={busy}
        onChange={(e) => { const selected = e.target.files?.[0]; if (selected) void upload(selected); e.target.value = ''; }} /></label>}
      <div className={styles.toolbar}>
        {editable && <button onClick={() => {
          setTitle(message.title); setChannel(message.channel); setContent(message.content); setAudience(message.audience); setEditing(true);
        }}>Править сообщение</button>}
        {message.state !== 'started' && <button onClick={() => setPreviewing(!previewing)}>Предпросмотр получателей</button>}
        {message.state === 'started' && <button onClick={() => setJournal(journal === undefined ? 0 : undefined)}>Журнал отправки</button>}
        {write && message.state !== 'cancelled' && <button disabled={busy} onClick={() => void action('cancel')}>Отменить оставшиеся</button>}
        {write && ['failed', 'partial'].includes(message.status) && <button disabled={busy} onClick={() => void action('retry')}>Повторить ошибки</button>}
      </div>
    </>}
    {previewing && !editing && <div>
      {preview.isError && <p role="alert">Не удалось открыть предпросмотр.</p>}
      {visible && <><p>Доступны {visible.eligible} из {visible.total}. Состав может измениться к отправке.</p>
        <ul>{visible.recipients.map((person) => <li key={person.personRef}>{person.name} · {person.reason ?? 'Доступен'}
          {person.manuallyAdded && ' · добавлен вручную'}</li>)}</ul>
        {visible.error && <p role="status">{visible.error}</p>}
        {editable && <div className={styles.toolbar}>
          <label className={styles.checkbox}><input type="checkbox" checked={relative} onChange={(e) => setRelative(e.target.checked)} /> Относительно даты события</label>
          {relative ? <><label>Смещение, дней<input type="number" min={-30} max={30} value={offset} onChange={(e) => setOffset(Number(e.target.value))} /></label>
            <label>Время (Москва)<input type="time" value={clock} onChange={(e) => setClock(e.target.value)} /></label></>
            : <label>Дата и время (Москва)<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>}
          <button disabled={busy || Boolean(visible.error) || visible.eligible === 0 || (relative ? !clock : !at)} onClick={() => void action('schedule')}>Запланировать</button>
          <button disabled={busy || Boolean(visible.error) || visible.eligible === 0} onClick={() => void action('send')}>Отправить сейчас</button>
        </div>}
      </>}
    </div>}
    {journal !== undefined && <>
      {results.isError && <p role="alert">Не удалось открыть журнал.</p>}
      <ul>{results.data?.map((row) => <li key={row.personRef}>{row.personRef}{row.reason ? ' · ' + row.reason : ''} {row.parts.map((part) =>
        <div key={part.position}>Часть {part.position} · {names[part.state] ?? part.state} · попыток {part.attempts}
          {write && part.state === 'unknown' && <div className={styles.toolbar}>
            <button type="button" onClick={() => void resolve(row.personRef, part.position, 'accepted')}>Провайдер принял</button>
            <button type="button" onClick={() => void resolve(row.personRef, part.position, 'failed')}>Провайдер отклонил</button>
          </div>}
        </div>)}</li>)}</ul>
      {journal > 0 && <button onClick={() => setJournal(journal - 50)}>Назад</button>}
      {results.data?.length === 50 && <button onClick={() => setJournal(journal + 50)}>Далее</button>}
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

function RecipientPicker({ audience, onChange, email }: { audience: EventAudience; onChange: (a: EventAudience) => void; email: boolean }) {
  const [search, setSearch] = useState('');
  const [without, setWithout] = useState(email);
  const [known, setKnown] = useState<Record<string, string>>({});
  const [mailFor, setMailFor] = useState<Person>();
  const [address, setAddress] = useState('');
  const [source, setSource] = useState('');
  const [consent, setConsent] = useState(false);
  const [feedback, setFeedback] = useState<string>();
  const people = useEventsQuery<Person[]>('recipients?search=' + encodeURIComponent(search), search.trim().length >= 3);
  const toggle = (kind: 'include' | 'exclude', person: Person) => {
    setKnown({ ...known, [person.ref]: person.name });
    onChange({ ...audience, [kind]: audience[kind].includes(person.ref) ? audience[kind].filter((r) => r !== person.ref) : [...audience[kind], person.ref] });
  };
  return <details>
    <summary>Уточнить получателей · добавлено {audience.include.length}, исключено {audience.exclude.length}</summary>
    {(['include', 'exclude'] as const).map((kind) => <ul key={kind} className={styles.list}>{audience[kind].map((person) =>
      <li key={person}>{kind === 'include' ? '+' : '−'} {known[person] ?? person}
        <button type="button" onClick={() => onChange({ ...audience, [kind]: audience[kind].filter((item) => item !== person) })}>Убрать</button></li>)}</ul>)}
    <label>Поиск в справочнике<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Не меньше трёх букв" /></label>
    <label className={styles.checkbox}><input type="checkbox" checked={without} onChange={(e) => setWithout(e.target.checked)} /> Без MAX</label>
    <ul className={styles.list}>{people.data?.filter((p) => !without || !p.hasMax).map((person) => <li key={person.ref}>
      {person.name}
      <button type="button" aria-pressed={audience.include.includes(person.ref)} onClick={() => toggle('include', person)}>Добавить</button>
      <button type="button" aria-pressed={audience.exclude.includes(person.ref)} onClick={() => toggle('exclude', person)}>Исключить</button>
      {email && <button type="button" onClick={() => { setMailFor(person); setAddress(''); setSource(''); setConsent(false); }}>Адрес для материалов</button>}
    </li>)}</ul>
    {mailFor && <div className={styles.form}>
      <p>{mailFor.name}</p>
      <label>Email<input type="email" value={address} onChange={(e) => setAddress(e.target.value)} /></label>
      <label>Источник разрешения<input value={source} onChange={(e) => setSource(e.target.value)} /></label>
      <label className={styles.checkbox}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Человек согласился получать материалы</label>
      <div className={styles.toolbar}>
        <button type="button" disabled={!consent || !address || !source} onClick={() => void apiPost(
          'events/recipients/' + mailFor.ref + '/email', { email: address, source, consent },
        ).then(() => { setMailFor(undefined); setFeedback('Адрес сохранён.'); }, (error: Error) => setFeedback(error.message))}>Сохранить контакт</button>
        <button type="button" onClick={() => void apiPost('events/recipients/' + mailFor.ref + '/email', { disabled: true })
          .then(() => { setMailFor(undefined); setFeedback('Письма отключены.'); }, (error: Error) => setFeedback(error.message))}>Отключить письма</button>
      </div>
    </div>}
    {feedback && <p role="status">{feedback}</p>}
  </details>;
}
