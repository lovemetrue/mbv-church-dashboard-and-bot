import { useRef, useState } from 'react';
import type { Me } from '@contracts';
import { useAppNav } from '../../shared/nav';
import { ErrorState, LoadingState } from '../../shared/ui';
import { isEventDate, moscowDate, type CalendarEvent, type CampaignSummary } from '../../../../../src/home-groups/events/contracts';
import { EventPanel } from './EventPanel';
import { monthDays, useEventsQuery } from './EventsScreen';
import styles from './Events.module.css';

type Rights = NonNullable<Me['events']>;
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const header = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const label = new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export function Calendar({ rights, program }: { rights: Rights; program?: CampaignSummary }) {
  const { params, update } = useAppNav();
  const monthParam = params.get('month');
  const defaultDate = program?.startDate ?? moscowDate();
  const month = monthParam && isEventDate(monthParam + '-01') ? monthParam : defaultDate.slice(0, 7);
  const dayParam = params.get('day');
  const day = isEventDate(dayParam) && dayParam.startsWith(month) ? dayParam : defaultDate.startsWith(month) ? defaultDate : month + '-01';
  const id = params.get('eventId');
  const events = useEventsQuery<CalendarEvent[]>(`calendar?month=${month}${program ? '&campaign=' + program.id : ''}`);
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
    <div className={styles.toolbar}>
      <button type="button" aria-label="Предыдущий месяц" onClick={() => dateChange(-1)}>‹</button>
      <h2 className={styles.month}>{header.format(new Date(month + '-01'))}</h2>
      <button type="button" aria-label="Следующий месяц" onClick={() => dateChange(1)}>›</button>
    </div>
    <div className={styles.monthGrid}>
      {weekdays.map((name) => <span className={styles.weekday} key={name}>{name}</span>)}
      {monthDays(month).map((date) => {
        const count = all.filter((event) => event.date === date).length;
        return <button type="button" key={date} aria-pressed={date === day} className={date.startsWith(month) ? undefined : styles.outside}
          aria-label={label.format(new Date(date)) + (count ? `, событий: ${count}` : '')}
          onClick={() => update({ month: date.slice(0, 7), day: date, eventId: null })}>
          <span>{Number(date.slice(8))}</span>{count > 0 && <small>{count}</small>}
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
    {!events.isPending && selectedEvents.length === 0 && <p>На этот день событий нет.</p>}
    <ul className={styles.list}>
      {selectedEvents.map((event) => <li key={event.id}>
        <button type="button" onClick={(click) => {
          trigger.current = click.currentTarget;
          setAdding(false);
          update({ eventId: event.id });
        }}>
          {event.startsAt ? event.startsAt + ' · ' : ''}{event.title || (event.day ? `День ${event.day} · Материалы готовятся` : 'Событие')}
        </button>
      </li>)}
    </ul>
    {id && detail.isError && <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
    {(adding || detail.data) && <EventPanel key={adding ? 'new' : detail.data?.id} event={adding ? undefined : detail.data}
      rights={rights} date={day} programId={program?.id} close={close} saved={(event) => {
        setAdding(false);
        update({ day: event.date, month: event.date.slice(0, 7), eventId: event.id });
      }} />}
  </section>;
}
