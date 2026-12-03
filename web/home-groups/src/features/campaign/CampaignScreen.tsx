import { useState } from 'react';
import type { CampaignView } from '@contracts';
import { ru } from '../../shared/i18n/ru';
import { useGroups, usePeople } from '../../shared/api/queries';
import type { Filter } from '../../shared/filters';
import { useAppNav } from '../../shared/nav';
import { EmptyState, ErrorState, LoadingState } from '../../shared/ui';
import { KitsIssuedModal } from '../kits/KitsIssuedModal';
import { BroadcastsSection, DaysSection, MdgSection, PlatformsSection, Tiles } from './CampaignSections';
import styles from './Campaign.module.css';
import { isNotConfigured, useCampaign } from './useCampaign';

const t = ru.campaign;

// Дата публичного открытия регистрации на кампанию «40 дней молитвы».
const REGISTRATION_START = '2026-10-06';
const campaignPeopleFilters = [
  { field: '№', op: 'filled', value: '' },
  { field: 'Дата', op: 'ge', value: REGISTRATION_START },
] satisfies Filter[];

/**
 * Раздел «Кампания «40 дней»» в «Команде»: только чтение. Если фоновое обновление не удалось, а прежние
 * данные есть, они остаются на экране с короткой пометкой.
 */
export function CampaignScreen() {
  const query = useCampaign();
  if (query.data === undefined) {
    if (query.isError) {
      // Расписание не задано — не сбой: повторять нечего, пока его не зададут в боте.
      if (isNotConfigured(query.error)) return <EmptyState hint={t.notConfiguredHint}>{t.notConfigured}</EmptyState>;
      return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    }
    return <LoadingState lines={6} />;
  }
  return (
    <>
      {query.isError && (
        <p className={styles.stale} role="alert">
          {t.staleError}
        </p>
      )}
      <CampaignContent data={query.data} />
    </>
  );
}

export function CampaignContent({ data }: { data: CampaignView }) {
  // Список выданных открывается плиткой и грузится, только пока окно на экране.
  const [kitsOpen, setKitsOpen] = useState(false);
  const nav = useAppNav();
  const people = usePeople();
  const groups = useGroups();
  const newRegistrations = people.data?.items.filter(
    (person) => person.registrationNo !== null && person.date !== null && person.date >= REGISTRATION_START,
  ).length;
  const activeGroupCodes = new Set(groups.data?.items
    .filter((group) => group.status === 'Функционирует')
    .map((group) => group.code));
  const totalInGroups = groups.data && people.data?.items.filter(
    (person) => person.groups.some((code) => activeGroupCodes.has(code))
      || person.leads.some(({ code }) => activeGroupCodes.has(code)),
  ).length;
  return (
    <div className={styles.page}>
      <Tiles
        data={data}
        newRegistrations={newRegistrations}
        totalInGroups={totalInGroups}
        groupsUnavailable={totalInGroups === undefined && (people.isError || groups.isError)}
        peopleUnavailable={people.isError && !people.data}
        onOpenKits={() => setKitsOpen(true)}
        onOpenRegistrations={() => nav.goPeople(campaignPeopleFilters)}
      />
      {kitsOpen && <KitsIssuedModal onClose={() => setKitsOpen(false)} />}
      <div className={styles.grid}>
        <MdgSection mdg={data.mdg} />
        <PlatformsSection platforms={data.byPlatform} />
      </div>
      <DaysSection days={data.days} />
      <BroadcastsSection broadcasts={data.broadcasts} />
      <p className={styles.note}>{t.botNote}</p>
    </div>
  );
}
