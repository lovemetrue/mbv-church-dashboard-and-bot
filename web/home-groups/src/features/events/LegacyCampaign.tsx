import { requestId } from '../../shared/uuid';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Me } from '@contracts';
import { ErrorState, LoadingState, Modal } from '../../shared/ui';
import { apiPost } from '../../shared/api/client';
import { useCampaign } from '../campaign/useCampaign';
import { useEventsQuery, monthDays } from './queries';
import { addEventDays, moscowDate, type CampaignFields, type CampaignSummary } from '../../../../../src/home-groups/events/contracts';
import styles from './Events.module.css';
interface Preview { fields: CampaignFields; fingerprint: string; registered: number; kitsIssued: number; requests: number; materials: number; sent: number; pending: number }
/** Переход проверяется человеком: старые регистрации не приписываются новой кампании по дате. */
export function LegacyCampaign({ rights, complete }: { rights: NonNullable<Me['events']>; complete: (row: CampaignSummary) => void }) {
  const query = useCampaign();
  const [connecting, setConnecting] = useState(false);
  const preview = useEventsQuery<Preview>('campaigns/legacy/preview', connecting && rights.write);
  const [key] = useState(() => requestId());
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(moscowDate());
  const [month, setMonth] = useState(moscowDate().slice(0, 7));
  const cache = useQueryClient();
  const connect = async () => {
    if (!preview.data || !confirmed) return;
    setBusy(true); setError('');
    try {
      const row = await apiPost<CampaignSummary>('events/campaigns/legacy/connect', { key, confirm: true, fingerprint: preview.data.fingerprint, fields: preview.data.fields });
      await cache.invalidateQueries({ queryKey: ['events'] });
      complete(row);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setConfirmed(false); void preview.refetch(); }
    finally { setBusy(false); }
  };
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return null;
  const data = query.data;
  const start = data.day.startDate;
  const total = data.days.total;
  const end = addEventDays(start, total - 1);
  const dayNo = Math.floor((Date.parse(selected) - Date.parse(start)) / 86400000) + 1;
  const format = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const changeMonth = (n: number) => { const d = new Date(month + '-01'); d.setUTCMonth(d.getUTCMonth() + n); setMonth(d.toISOString().slice(0, 7)); setSelected(d.toISOString().slice(0, 10)); };
  return <>
    <header className={styles.campaignHead}><div><span className={styles.eyebrow}>Действующая кампания</span><h1>Кампания «40 дней»</h1><p className={styles.muted}>{format.format(new Date(start))} — {format.format(new Date(end))}</p></div>
      <dl className={styles.stats}><div><dt>Зарегистрировано</dt><dd>{data.participants.registered}</dd></div><div><dt>Наборов выдано</dt><dd>{data.participants.kitsIssued}</dd></div></dl></header>
    <div className={styles.notice}><strong>Календарь действующей кампании</strong><p>Дни показаны по её расписанию. Чтобы редактировать события и готовить сообщения, подключите существующую кампанию к новому календарю. Регистрации, наборы и история сохранятся.</p>
      {rights.write ? <button className={styles.primary} onClick={() => { setConnecting(true); setConfirmed(false); }}>Проверить и подключить кампанию</button> : <p>Подключить кампанию может администратор.</p>}</div>
    <section className={styles.panel} aria-label="Календарь действующей кампании"><div className={styles.calendarToolbar}><div className={styles.toolbar}><button onClick={() => { setMonth(moscowDate().slice(0, 7)); setSelected(moscowDate()); }}>Сегодня</button><button aria-label="Предыдущий месяц" onClick={() => changeMonth(-1)}>‹</button><button aria-label="Следующий месяц" onClick={() => changeMonth(1)}>›</button></div><h2 className={styles.month}>{new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-01'))}</h2></div>
      <div className={styles.monthGrid}>{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((d) => <span className={styles.weekday} key={d}>{d}</span>)}
        {monthDays(month).map((date) => <button key={date} className={styles.dayCell} aria-pressed={date === selected} aria-label={format.format(new Date(date))} onClick={() => { setSelected(date); setMonth(date.slice(0, 7)); }}><span>{Number(date.slice(8))}</span>{date >= start && date <= end && <small>1</small>}</button>)}</div>
      <h3>{format.format(new Date(selected))}</h3>{dayNo > 0 && dayNo <= total ? <p>Весь день · День {dayNo}{data.days.list.find((d) => d.day === dayNo)?.loaded ? ' · Материал подготовлен в прежнем боте' : ' · Материалы готовятся'}</p> : <p className={styles.muted}>На этот день событий кампании нет.</p>}
    </section>
    {connecting && <Modal title="Подключение действующей кампании" onClose={() => { if (!busy) setConnecting(false); }}><div className={styles.page}>
      {preview.isPending && <LoadingState />}{preview.isError && <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />}
      {preview.data && <><h3>{preview.data.fields.title}</h3><p>{format.format(new Date(preview.data.fields.startDate))} · {preview.data.fields.durationDays} дней</p>
        <dl className={styles.metricRows}>{[['Регистраций', preview.data.registered], ['Выданных наборов', preview.data.kitsIssued], ['Заявок', preview.data.requests], ['Материалов по дням', preview.data.materials], ['Успешных доставок материалов', preview.data.sent]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p>Проверьте, что эти записи относятся к действующей кампании. Она останется текущей. Старые номера регистрации и выдачи сохранятся. Материалы для рассылки не станут внутренним описанием события.</p>
        <p>Прежняя ежедневная рассылка будет остановлена. Уже отправленное повторно не отправится; новая очередь не включается этим действием. Запись далее действует по датам: {preview.data.fields.registrationOpen} — {preview.data.fields.registrationClose}.</p>
        {preview.data.pending > 0 && <p role="alert">Есть незавершённые отправки ({preview.data.pending}). Дождитесь их завершения.</p>}
        <label className={styles.checkbox}><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Данные сверены, подключить текущую кампанию</label>
        <button className={styles.primary} disabled={!confirmed || busy || preview.data.pending > 0} onClick={() => void connect()}>Подключить кампанию</button></>}
      {error && <p role="alert">{error}</p>}
    </div></Modal>}
  </>;
}
