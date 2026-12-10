import { useState } from 'react';
import type { Me } from '@contracts';
import { useAppNav } from '../../shared/nav';
import { ErrorState, LoadingState, Modal } from '../../shared/ui';
import { Calendar } from './Calendar';
import { MessageList } from './Messages';
import { CampaignTemplates } from './CampaignTemplates';
import { CampaignForm, DeleteCampaign } from './CampaignForm';
import { LegacyCampaign } from './LegacyCampaign';
import { useEventsQuery } from './queries';
import { moscowDate, type CampaignSummary, type CampaignBreakdown } from '../../../../../src/home-groups/events/contracts';
import styles from './Events.module.css';
export { monthDays, useEventsQuery } from './queries';

type Rights = NonNullable<Me['events']>;
const sections = [['calendar', 'Календарь'], ['campaign', 'Кампании'], ['marathon', 'Марафоны'], ['steps', 'Шаги']] as const;
const dates = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeZone: 'UTC' });
export const dateLabel = (date: string) => dates.format(new Date(date));
function ArchiveIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M4 8h16v12H4zM3 4h18v4H3zM9 12h6" /></svg>; }

export function EventsScreen({ rights }: { rights: Rights }) {
  const { params, update } = useAppNav();
  const raw = params.get('eventSection') ?? 'calendar';
  // Старые закладки сохраняют назначение, но не старую плоскую навигацию.
  const section = raw === 'messages' ? 'campaign' : /^step[1-4]$/.test(raw) ? 'steps' : raw;
  const step = params.get('step') ?? (/^step[1-4]$/.test(raw) ? raw.slice(-1) : '1');
  const visible = sections.filter(([key]) => key !== 'campaign' || rights.campaign);
  const navigate = (key: string) => update({ eventSection: key === 'calendar' ? null : key,
    eventId: null, campaignId: null, campaignView: null, archive: null, archiveOffset: null, month: null, day: null, filterCampaign: null });
  return <section className={styles.page}>
    <nav className={styles.nav} aria-label="Мероприятия">{visible.map(([key, title]) =>
      <button key={key} type="button" aria-current={section === key ? 'page' : undefined} onClick={() => navigate(key)}>{title}</button>)}</nav>
    {!visible.some(([key]) => key === section) ? <div className={styles.empty}><h2>Раздел недоступен</h2><button onClick={() => navigate('calendar')}>Открыть календарь</button></div>
      : section === 'calendar' ? <Calendar rights={rights} />
      : section === 'campaign' ? <Campaigns rights={rights} />
      : section === 'steps' ? <><nav className={styles.stepNav} aria-label="Шаги">{['1', '2', '3', '4'].map((n) =>
        <button key={n} aria-current={step === n ? 'page' : undefined} onClick={() => update({ eventSection: 'steps', step: n })}>Шаг {n}</button>)}</nav>
        <div className={styles.empty}><h2>Шаг {step}</h2><p>Здесь появятся события и материалы этого шага.</p></div></>
      : <div className={styles.empty}><h2>Марафоны</h2><p>Здесь появятся марафоны чтения Библии и размышления над ней.</p></div>}
  </section>;
}

function Campaigns({ rights }: { rights: Rights }) {
  const { params, update } = useAppNav();
  const selected = params.get('campaignId');
  const archive = params.get('archive') === '1';
  const offset = Math.max(0, Number(params.get('archiveOffset') ?? 0) || 0);
  const list = useEventsQuery<CampaignSummary[]>(archive ? `campaigns?archive=1&offset=${offset}` : 'campaigns');
  const detail = useEventsQuery<CampaignSummary>('campaigns/' + selected, selected !== null);
  const [creating, setCreating] = useState(false);
  const emptyCurrent = !archive && !selected && list.data?.length === 0;
  const legacy = useEventsQuery<{ current: boolean }>('campaigns/legacy', emptyCurrent);
  const active = selected ? detail.data : archive ? undefined : list.data?.[0];
  const choose = (row: CampaignSummary) => update({ campaignId: row.id, campaignView: null, month: row.startDate.slice(0, 7), day: row.startDate, eventId: null });
  return <>
    <div className={styles.toolbar}>
      <button className={styles.quietButton} title={archive ? 'К текущей кампании' : 'Прошлые кампании'} onClick={() => update({ archive: archive ? null : '1', archiveOffset: null, campaignId: null, campaignView: null, month: null, day: null, eventId: null })}>
        <ArchiveIcon />{archive ? 'К текущей кампании' : 'Архив'}</button>
      {rights.write && <button className={styles.primary} disabled={emptyCurrent && legacy.data?.current} title={emptyCurrent && legacy.data?.current ? 'Сначала подключите действующую кампанию' : undefined} onClick={() => setCreating(true)}>＋ Новая кампания</button>}
    </div>
    {creating && <Modal title="Новая кампания" onClose={() => setCreating(false)}><div className={styles.page}>
      <CampaignForm close={() => setCreating(false)} complete={(row) => { setCreating(false); update({ archive: null, archiveOffset: null, campaignId: row.id, campaignView: null, month: row.startDate.slice(0, 7), day: row.startDate, eventId: null }); }} />
    </div></Modal>}
    {list.isPending && <LoadingState />}
    {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
    {archive && !selected && <section className={styles.panel}><h2>Архив кампаний</h2>
      {list.data?.length === 0 && <p className={styles.muted}>Завершённых кампаний пока нет.</p>}
      {[...new Set(list.data?.map((row) => row.startDate.slice(0, 4)))].map((year) => <section key={year}><h3>{year}</h3><ul className={styles.archiveList}>
        {list.data?.filter((row) => row.startDate.startsWith(year)).map((row) => <li key={row.id}><button onClick={() => choose(row)}>
          <strong>{row.title}</strong><span>{dateLabel(row.startDate)} — {dateLabel(row.endDate)}</span>
          <small>{row.registered} зарегистрировано · {row.kitsIssued} наборов выдано</small></button></li>)}</ul></section>)}
      <div className={styles.toolbar}>{offset > 0 && <button onClick={() => update({ archiveOffset: String(offset - 24) })}>Предыдущая страница</button>}
      {list.data?.length === 24 && <button onClick={() => update({ archiveOffset: String(offset + 24) })}>Следующая страница</button>}</div>
    </section>}
    {emptyCurrent && legacy.isPending && <LoadingState />}
    {emptyCurrent && legacy.isError && <ErrorState error={legacy.error} onRetry={() => void legacy.refetch()} />}
    {emptyCurrent && legacy.data?.current && <LegacyCampaign rights={rights} complete={(row) => choose(row)} />}
    {emptyCurrent && legacy.data?.current === false && <div className={styles.empty}><h2>Кампании пока нет</h2><p>{rights.write ? 'Создайте кампанию — календарь её дней появится автоматически.' : 'Здесь появится следующая кампания.'}</p></div>}
    {selected && detail.isPending && <LoadingState />}
    {selected && detail.isError && <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />}
    {active && <Campaign key={active.id} rights={rights} row={active} onDelete={() => update({ campaignId: null, eventId: null, campaignView: null })} />}
  </>;
}

function Campaign({ row, rights, onDelete }: { row: CampaignSummary; rights: Rights; onDelete: () => void }) {
  const { params, update } = useAppNav();
  const [details, setDetails] = useState(false);
  const breakdown = useEventsQuery<CampaignBreakdown>('campaigns/' + row.id + '/breakdown', details);
  const today = moscowDate();
  const phase = row.archived ? 'Архив' : today < row.startDate ? 'Предстоит' : today > row.endDate ? 'Завершена' : 'Идёт';
  const requested = params.get('campaignView') ?? (params.get('eventSection') === 'messages' ? 'messages' : 'calendar');
  const view = requested === 'settings' && !rights.write ? 'calendar' : requested;
  const select = (key: string) => update({ campaignView: key === 'calendar' ? null : key, eventId: null });
  const menus = [['calendar', 'Календарь'], ['messages', 'Рассылки'], ...(rights.write ? [['settings', 'Настройки']] : [])];
  return <>
    <header className={styles.campaignHead}>
      <div><span className={styles.eyebrow}>Кампания · {phase}</span><h1>{row.title}</h1>
        <p className={styles.muted}>{dateLabel(row.startDate)} — {dateLabel(row.endDate)} · {row.durationDays} дней</p>
        {row.description && <p>{row.description}</p>}
        <p className={styles.registration}>Запись: {dateLabel(row.registrationOpen)} — {dateLabel(row.registrationClose)}{row.archived || today > row.registrationClose ? ' · закрыта' : today >= row.registrationOpen ? ' · открыта' : ' · ещё не открыта'}</p>
      </div>
      <dl className={styles.stats}><div><dt>Зарегистрировано</dt><dd>{row.registered}</dd></div><div><dt>Наборов выдано</dt><dd>{row.kitsIssued}</dd></div></dl>
      <details className={styles.breakdown} onToggle={(e) => setDetails(e.currentTarget.open)}><summary>Подробнее о результатах</summary>
        <p>Распределено по заявкам: {row.placed} · Новых групп: {row.newGroups}</p>
        {breakdown.isPending && details && <LoadingState />}
        {breakdown.isError && <ErrorState error={breakdown.error} onRetry={() => void breakdown.refetch()} />}
        {breakdown.data && <div className={styles.fields}><div><h3>Регистрация</h3><BreakdownRows items={breakdown.data.channels} /></div><div><h3>Ответы про группу</h3><BreakdownRows items={breakdown.data.answers} /></div></div>}
      </details>
    </header>
    <div className={styles.workspace}>
      <nav className={styles.sideNav} aria-label="Разделы кампании">{menus.map(([key, name]) => <button key={key} aria-current={view === key ? 'page' : undefined} onClick={() => select(key!)}>{name}</button>)}</nav>
      <div className={styles.workspaceBody}>
        {view === 'messages' ? <MessageList program={row.id} write={rights.write && !row.archived} />
        : view === 'settings' && rights.write ? <section className={styles.panel}><h2>Настройки кампании</h2>
          {row.archived ? <p>Материалы и настройки архивной кампании доступны только для просмотра.</p> : <>
            <CampaignForm campaign={row} close={() => select('calendar')} complete={() => select('calendar')} /><CampaignTemplates row={row} /></>}
          <details className={styles.dangerZone}><summary>Удаление кампании</summary><DeleteCampaign row={row} onDelete={onDelete} /></details></section>
        : <Calendar rights={{ ...rights, write: rights.write && !row.archived }} program={row} />}
      </div>
    </div>
  </>;
}
const breakdownLabels: Record<string, string> = { max: 'MAX', telegram: 'Telegram', manual: 'На стойке', legacy: 'Прежняя регистрация', join: 'Ищут группу', open: 'Готовы открыть группу', home: 'Готовы предоставить дом', member: 'Уже состоят в группе', leader: 'Ведут группу', none: 'Нет ответа' };
function BreakdownRows({ items }: { items: { label: string; count: number }[] }) {
  return items.length ? <dl className={styles.metricRows}>{items.map((item) => <div key={item.label}><dt>{breakdownLabels[item.label] ?? item.label}</dt><dd>{item.count}</dd></div>)}</dl> : <p>Пока нет регистраций.</p>;
}
