import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Me } from '@contracts';
import { apiGet } from '../../shared/api/client';
import { useAppNav } from '../../shared/nav';
import { ErrorState, LoadingState } from '../../shared/ui';
import { Calendar } from './Calendar';
import { CampaignScreen } from '../campaign/CampaignScreen';
import { MessageList } from './Messages';
import { CampaignTemplates } from './CampaignTemplates';
import { CampaignForm, DeleteCampaign } from './CampaignForm';
import { addEventDays, moscowDate, type CampaignSummary, type CampaignBreakdown } from '../../../../../src/home-groups/events/contracts';
import styles from './Events.module.css';

type Rights = NonNullable<Me['events']>;
const options = [
  ['calendar', 'Календарь'], ['campaign', 'Кампании'], ['messages', 'Рассылки'], ['marathon', 'Марафоны'],
  ['step1', 'Шаг 1'], ['step2', 'Шаг 2'], ['step3', 'Шаг 3'], ['step4', 'Шаг 4'],
] as const;

export function useEventsQuery<T>(path: string, enabled = true) {
  return useQuery({ queryKey: ['events', path], queryFn: ({ signal }) => apiGet<T>('events/' + path, signal), enabled });
}

export function EventsScreen({ rights }: { rights: Rights }) {
  const { params, update } = useAppNav();
  const section = params.get('eventSection') ?? 'calendar';
  const visible = options.filter(([key]) => (key !== 'campaign' && key !== 'messages') || rights.campaign);
  if (!visible.some(([key]) => key === section)) return <p role="alert">Раздел недоступен. <button onClick={() => update({ eventSection: null })}>В календарь</button></p>;
  return <section className={styles.page}>
    <nav className={styles.nav} aria-label="Мероприятия">
      {visible.map(([key, title]) => <button key={key} type="button" aria-current={section === key ? 'page' : undefined}
        onClick={() => update({ eventSection: key === 'calendar' ? null : key, eventId: null })}>{title}</button>)}
    </nav>
    {section === 'calendar' ? <Calendar rights={rights} /> : section === 'campaign'
      ? <Campaigns rights={rights} /> : section === 'messages' ? <MessageList write={rights.write} /> : <p>Мероприятий пока нет.</p>}
  </section>;
}

function Campaigns({ rights }: { rights: Rights }) {
  const { params, update } = useAppNav();
  const selected = params.get('campaignId');
  const archive = params.get('archive') === '1';
  const offset = Number(params.get('archiveOffset') ?? 0);
  const list = useEventsQuery<CampaignSummary[]>(archive ? `campaigns?archive=1&offset=${offset}` : 'campaigns');
  const detail = useEventsQuery<CampaignSummary>('campaigns/' + selected, selected !== null);
  const [creating, setCreating] = useState(false);
  const emptyCurrent = !archive && !selected && list.data?.length === 0;
  const legacy = useEventsQuery<{ current: boolean }>('campaigns/legacy', emptyCurrent);
  const active = selected ? detail.data : archive ? undefined : list.data?.[0];
  const switchArchive = () => update({ archive: archive ? null : '1', archiveOffset: null, campaignId: null, eventId: null });
  const choose = (row: CampaignSummary) => update({ campaignId: row.id, month: row.startDate.slice(0, 7), day: row.startDate, eventId: null });
  return <>
    <div className={styles.toolbar}>
      <button type="button" onClick={switchArchive}>{archive ? 'Текущая кампания' : 'Архив'}</button>
      {rights.write && <button type="button" onClick={() => setCreating(true)}>Новая кампания</button>}
    </div>
    {creating && <CampaignForm close={() => setCreating(false)} complete={(row) => {
      setCreating(false);
      update({ archive: null, archiveOffset: null, campaignId: row.id, month: row.startDate.slice(0, 7), day: row.startDate, eventId: null });
    }} />}
    {list.isPending && <LoadingState />}
    {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
    {archive && <div className={styles.panel}>
      <h2>Архив кампаний</h2>
      {list.data?.length === 0 && <p>На этой странице нет кампаний.</p>}
      <ul className={styles.list}>{list.data?.map((row) => <li key={row.id}>
        <button type="button" onClick={() => choose(row)}>{row.title} · {row.startDate.slice(0, 4)}</button>
      </li>)}</ul>
      {offset > 0 && <button onClick={() => update({ archiveOffset: String(offset - 24), campaignId: null })}>Предыдущая страница</button>}
      {list.data?.length === 24 && <button onClick={() => update({ archiveOffset: String(offset + 24), campaignId: null })}>Следующая страница</button>}
    </div>}
    {emptyCurrent && legacy.isPending && <LoadingState />}
    {emptyCurrent && legacy.isError && <ErrorState error={legacy.error} onRetry={() => void legacy.refetch()} />}
    {emptyCurrent && legacy.data?.current && <CampaignScreen />}
    {emptyCurrent && legacy.data?.current === false && <p>Текущей кампании нет.</p>}
    {selected && detail.isError && <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
    {active && <Campaign key={active.id} rights={rights} row={active} onDelete={() => update({ campaignId: null, eventId: null })} />}
  </>;
}

function Campaign({ row, rights, onDelete }: { row: CampaignSummary; rights: Rights; onDelete: () => void }) {
  const [settings, setSettings] = useState(false);
  const [details, setDetails] = useState(false);
  const breakdown = useEventsQuery<CampaignBreakdown>('campaigns/' + row.id + '/breakdown', details);
  const today = moscowDate();
  const phase = row.archived ? 'Архив' : today < row.startDate ? 'Предстоит' : today > row.endDate ? 'Завершена' : 'Идёт';
  const dates = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeZone: 'UTC' });
  return <>
    <header className={styles.panel}>
      <h2>{row.title}</h2>
      <p>{phase} · {dates.formatRange(new Date(row.startDate), new Date(row.endDate))}</p>
      {row.description && <p>{row.description}</p>}
      <p>Запись с {dates.format(new Date(row.registrationOpen))} до {dates.format(new Date(row.registrationClose))} включительно.</p>
      <dl className={styles.stats}>
        <div><dt>Зарегистрировано</dt><dd>{row.registered}</dd></div>
        <div><dt>Наборов выдано</dt><dd>{row.kitsIssued}</dd></div>
        <div><dt>Распределено по заявкам</dt><dd>{row.placed}</dd></div>
        <div><dt>Новые группы</dt><dd>{row.newGroups}</dd></div>
      </dl>
      <details onToggle={(e) => setDetails(e.currentTarget.open)}>
        <summary>Ответы и каналы регистрации</summary>
        {breakdown.isError && <p role="alert">Не удалось загрузить показатели.</p>}
        {breakdown.data && <div className={styles.fields}>
          <div><h3>Как зарегистрировались</h3><BreakdownRows items={breakdown.data.channels} /></div>
          <div><h3>Ответ про домашнюю группу</h3><BreakdownRows items={breakdown.data.answers} /></div>
        </div>}
      </details>
    </header>
    <Calendar rights={{ ...rights, write: rights.write && !row.archived }} program={row} />
    <MessageList program={row.id} write={rights.write && !row.archived} />
    {rights.write && <section className={styles.panel}>
      {!row.archived && <button aria-expanded={settings} onClick={() => setSettings(!settings)}>Настройки кампании</button>}
      {settings && <><CampaignForm campaign={row} close={() => setSettings(false)} complete={() => setSettings(false)} />
        <CampaignTemplates row={row} /></>}
      <DeleteCampaign row={row} onDelete={onDelete} />
    </section>}
  </>;
}

const breakdownLabels: Record<string, string> = {
  max: 'MAX', telegram: 'Telegram', manual: 'На стойке', legacy: 'Перенесено из старой кампании',
  join: 'Ищет группу', open: 'Готов открыть', home: 'Готов дать дом', member: 'Участник', leader: 'Ведущий', none: 'Нет ответа',
};

function BreakdownRows({ items }: { items: { label: string; count: number }[] }) {
  return items.length ? <ul>{items.map((item) => <li key={item.label}>{breakdownLabels[item.label] ?? item.label} · {item.count}</li>)}</ul> : <p>Пока нет регистраций.</p>;
}

export function monthDays(month: string) {
  const first = month + '-01';
  const leading = (new Date(first).getUTCDay() + 6) % 7;
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return Array.from({ length: Math.ceil((leading + last) / 7) * 7 }, (_, index) => addEventDays(first, index - leading));
}
