import type { TeamView } from '@contracts';
import { useMe, useTeam } from '../../shared/api/queries';
import { ru } from '../../shared/i18n/ru';
import { useAppNav } from '../../shared/nav';
import { ErrorState, LoadingState } from '../../shared/ui';
import { CampaignScreen } from '../campaign/CampaignScreen';
import { ActivitySection, AgingSection, DetailTotals, StuckSection, Tiles, WorkloadSection } from './TeamSections';
import { ExportSection } from './ExportSection';
import { parseTeamSection, TeamSwitch } from './TeamSwitch';
import styles from './Team.module.css';

/**
 * «Команда»: сегмент разделов («Заявки» по умолчанию, «Кампания «40 дней»») и выбранный раздел.
 * Запрос раздела, который не открыт, не уходит: кампанию читают только те, кто её открыл.
 */
export function TeamScreen() {
  const nav = useAppNav();
  const section = parseTeamSection(nav.section);
  const events = useMe().data?.events;
  if (events) return <>
    <button type="button" onClick={() => nav.goTab('today')}>Сводка работы по заявкам</button>
    <ExportSection />
  </>;
  return (
    <>
      <TeamSwitch current={section} />
      {section === 'campaign' ? <CampaignScreen /> : <TeamRequests />}
    </>
  );
}

/**
 * Раздел «Заявки»: сводка для руководителя координаторов. Данные одним запросом `GET /team`, опрос раз в минуту.
 * Если фоновое обновление не удалось, а прежние данные есть, они остаются на экране с короткой пометкой:
 * пропадать из-за сбоя сети сводке незачем.
 */
export function TeamRequests({ moved = false }: { moved?: boolean }) {
  const query = useTeam();
  if (query.data === undefined) {
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    return <LoadingState lines={6} />;
  }
  return (
    <>
      {query.isError && (
        <p className={styles.stale} role="alert">
          {ru.team.staleError}
        </p>
      )}
      <TeamContent data={query.data} moved={moved} />
    </>
  );
}

export function TeamContent({ data, moved = false }: { data: TeamView; moved?: boolean }) {
  return (
    <div className={styles.page}>
      <Tiles totals={data.totals} omitCallback={moved} />
      <div className={styles.grid}>
        <StuckSection stuck={data.stuck} />
        <WorkloadSection workload={data.workload} />
      </div>
      <details className={styles.details}>
        <summary>{ru.team.details}</summary>
        <div className={styles.detailContent}>
          <DetailTotals totals={data.totals} />
          <div className={styles.grid}>
            <AgingSection aging={data.aging} />
            <ActivitySection activity={data.activity} />
          </div>
        </div>
      </details>
      {!moved && <ExportSection />}
    </div>
  );
}
