import { useRef, useState } from 'react';
import type { Me } from '@contracts';
import { useAppNav } from '../../shared/nav';
import { ErrorState, LoadingState } from '../../shared/ui';
import { isEventDate, moscowDate, type CalendarEvent, type CampaignSummary } from '../../../../../src/home-groups/events/contracts';
import { EventPanel } from './EventPanel';
import { monthDays, useEventsQuery } from './queries';
import styles from './Events.module.css';

type Rights = NonNullable<Me['events']>;
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const header = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const label = new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export function Calendar({ rights, program }: { rights: Rights; program?: CampaignSummary }) {
  const { params, update } = useAppNav();
  const monthParam = params.get('month');
  const today = moscowDate();
  const defaultDate = program ? today < program.startDate || program.archived ? program.startDate : today > program.endDate ? program.endDate : today : today;
  const campaigns = useEventsQuery<CampaignSummary[]>('campaigns', !program && rights.campaign);
  const legacy = useEventsQuery<{ current: boolean }>('campaigns/legacy', !program && rights.campaign && campaigns.data?.length === 0);
  const filter = program?.id ?? (rights.campaign ? params.get('filterCampaign') : null);
  const month = monthParam && isEventDate(monthParam + '-01') ? monthParam : defaultDate.slice(0, 7);
  const dayParam = params.get('day');
  const day = isEventDate(dayParam) && dayParam.startsWith(month) ? dayParam : defaultDate.startsWith(month) ? defaultDate : month + '-01';
  const id = params.get('eventId');
  const events = useEventsQuery<CalendarEvent[]>(`calendar?month=${month}${filter ? '&campaign=' + filter : ''}`);
  const detail = useEventsQuery<CalendarEvent>('calendar/' + id, Boolean(id));
  const [adding, setAdding] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const dateChange = (step: number) => {
    const next = new Date(month + '-01');
    next.setUTCMonth(next.getUTCMonth() + step);
    update({ month: next.toISOString().slice(0, 7), day: null, eventId: null });
  };
  const close = () => {
    setAdding(false);
    update({ eventId: null }, { replace: true });
    trigger.current?.focus();
  };
  const selectedEvents = events.data?.filter((event) => event.date === day) ?? [];
  const all = events.data ?? [];
  return <section className={styles.panel} aria-label="Календарь">
    {!program && legacy.data?.current && <p className={styles.notice}>Действующая кампания пока хранится в прежнем формате. <button type="button" onClick={() => update({ eventSection: 'campaign', month: null, day: null, eventId: null })}>Открыть её календарь</button></p>}
    <div className={styles.calendarToolbar}>
      <div className={styles.toolbar}><button type="button" onClick={() => update({ month: today.slice(0, 7), day: today, eventId: null })}>Сегодня</button>
      <button type="button" aria-label="Предыдущий месяц" onClick={() => dateChange(-1)}>‹</button>
      <button type="button" aria-label="Следующий месяц" onClick={() => dateChange(1)}>›</button></div>
      <h2 className={styles.month}>{header.format(new Date(month + '-01'))}</h2>
      {!program && rights.campaign && <label className={styles.calendarFilter}>Мероприятие<select aria-label="Отбор мероприятий" value={filter ?? ''} onChange={(e) => update({ filterCampaign: e.target.value || null, eventId: null })}><option value="">Все мероприятия</option>{campaigns.data?.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>}
    </div>
    <div className={styles.monthGrid}>
      {weekdays.map((name) => <span className={styles.weekday} key={name}>{name}</span>)}
      {monthDays(month).map((date) => {
        const count = all.filter((event) => event.date === date).length;
        return <button type="button" key={date} aria-pressed={date === day} aria-current={date === today ? 'date' : undefined} className={[styles.dayCell, date.startsWith(month) ? '' : styles.outside, date === today ? styles.today : ''].join(' ')}
          aria-label={label.format(new Date(date)) + (count ? `, событий: ${count}` : '')}
          onClick={() => update({ month: date.slice(0, 7), day: date, eventId: null })}>
          <span>{Number(date.slice(8))}</span>{count > 0 && <small aria-label={`Событий: ${count}`}>{count}</small>}
        </button>;
      })}
    </div>
    {events.isPending && <LoadingState />}
    {events.isError && <ErrorState error={events.error} onRetry={() => void events.refetch()} />}
    <div className={styles.toolbar}>
      <h3>{label.format(new Date(day))}</h3>
      {rights.write && <button type="button" onClick={(event) => {
        trigger.current = event.currentTarget;
        update({ eventId: null });
        setAdding(true);
      }}>Добавить событие</button>}
    </div>
    {!events.isPending && !events.isError && selectedEvents.length === 0 && <p>На этот день событий нет.</p>}
    <ul className={styles.agenda}>
      {selectedEvents.map((event) => <li key={event.id}>
        <button type="button" onClick={(click) => {
          trigger.current = click.currentTarget;
          setAdding(false);
          update({ eventId: event.id });
        }}>
          <span className={styles.eventTime}>{event.startsAt ? event.startsAt + (event.endsAt ? '–' + event.endsAt : '') : 'Весь день'}</span>
          <span className={styles.eventText}><strong>{event.title || (event.day ? `День ${event.day}` : 'Событие')}</strong><small>{!event.title ? 'Материалы готовятся' : event.location || (event.programId ? 'Кампания' : 'Общее событие')}{event.archived ? ' · Архив' : ''}</small></span><span aria-hidden="true">→</span>
        </button>
      </li>)}
    </ul>
    {id && detail.isError && <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
    {(adding || (id && detail.data)) && <EventPanel key={adding ? 'new' : detail.data?.id} event={adding ? undefined : detail.data}
      rights={rights} date={day} programId={program?.id ?? filter ?? undefined} close={close} saved={(event) => {
        setAdding(false);
        update({ day: event.date, month: event.date.slice(0, 7), eventId: event.id });
      }} />}
  </section>;
}
