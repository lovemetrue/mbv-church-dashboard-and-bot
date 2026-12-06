import { useEffect, useMemo } from 'react';
import type { RequestsView as RequestsData } from '@contracts';
import { OTHER_FILTERS, RECONCILE_FILTERS, viewOf, type OtherFilter, type OtherView, type ReconcileFilter } from '../../../entities/others';
import { ru } from '../../../shared/i18n/ru';
import { useAppNav } from '../../../shared/nav';
import { Chip, EmptyState } from '../../../shared/ui';
import { ClosedNote } from '../ClosedNote';
import { filterByResponsible } from '../model';
import { useResponsible } from '../useResponsible';
import { ResponsibleSelect } from '../ResponsibleSelect';
import styles from '../Requests.module.css';
import { ViewSwitch } from '../ViewSwitch';
import {
  countOthers,
  countReconcile,
  filterByReconcile,
  filterOthers,
  matchesOtherSearch,
  readyToReconcile,
} from './model';
import { OtherCard } from './OtherCard';
import { OtherList } from './OtherList';
import { ReadyBulk } from './ReadyBulk';
import { useReconcileReady } from './useReconcile';

const t = ru.requests.others;

const FILTER_LABEL: Record<OtherFilter, string> = {
  open: t.filterOpen,
  done: t.filterDone,
  cancelled: t.filterCancelled,
  all: t.filterAll,
};

const RECONCILE_LABEL: Record<ReconcileFilter, string> = {
  all: t.reconcileAll,
  ready: t.reconcileReady,
  choose: t.reconcileChoose,
  missing: t.reconcileMissing,
  rest: t.reconcileRest,
};

/**
 * Вкладка обращений одного вида (`viewOf`): то, что не идёт в подбор группы. Поиск шапки и «В работе у»
 * общие с заявками и сужают список до чипов, как там. Открытая карточка ищется среди всех обращений,
 * а не среди показанных: ссылка на закрытое обращение работает и при чипе «Открытые».
 *
 * Под чипами состояния, пока выбраны «Открытые», стоит вторая строка чипов по разбору (что сервер нашёл в справочниках
 * групп), а над списком — «Разобрать все готовые»: он берёт номера из показанного списка, а не из всех обращений.
 */
export function OthersContent({
  data,
  kind,
  note,
  onClosed,
  onHideNote,
}: {
  data: RequestsData;
  /** Вкладка: leads — «Хотят открыть группу», homes — «Дают дом» (рабочее место координатора), остальные — по виду. */
  kind: OtherView | 'open-others';
  note: string | null;
  onClosed: (text: string) => void;
  onHideNote: () => void;
}) {
  const nav = useAppNav();
  const resp = useResponsible(kind);
  const aggregate = kind === 'open-others';
  // Из сводки открываем все виды сразу, обычные вкладки сохраняют свои списки.
  const all = useMemo(() => data.others.filter((o) => aggregate ? o.state === 'open' : viewOf(o) === kind), [aggregate, data.others, kind]);
  const found = useMemo(
    () => filterByResponsible(all.filter((o) => matchesOtherSearch(o, nav.search)), resp.value, resp.myName),
    [all, nav.search, resp.value, resp.myName],
  );
  const counts = useMemo(() => countOthers(found), [found]);
  const recCounts = useMemo(() => countReconcile(found), [found]);
  // Отбор по разбору есть только у «Открытых»: в адресе он мог остаться от прежней ссылки, а строки чипов при других
  // состояниях нет, и скрытый отбор прятал бы обращения без объяснений.
  // Разбирать по справочникам групп есть что только у «уже состоят» и «уже ведут».
  const reconcilable = kind === 'members' || kind === 'leaders';
  const state = aggregate ? 'open' : nav.otherFilter;
  const recFilter: ReconcileFilter = state === 'open' && reconcilable ? nav.reconcileFilter : 'all';
  const visible = useMemo(() => filterByReconcile(filterOthers(found, state), recFilter), [found, state, recFilter]);
  const ready = useMemo(() => readyToReconcile(visible), [visible]);
  const readyBulk = useReconcileReady();
  // Карточку ищем во всех обращениях: ссылка на «хочу открыть группу», сделанная до выделения подвкладки, открывается.
  const selected = nav.requestId != null ? data.others.find((o) => o.id === nav.requestId) : undefined;
  // Ссылка из карточки человека или из «пары» знает только тип обращения, а не вкладку: дом и «открыть группу» — одна
  // заявка. Открытое обращение другой вкладки переносит туда, чтобы строка была видна в списке рядом с карточкой.
  const selectedView = selected ? viewOf(selected) : null;
  const { update } = nav;
  useEffect(() => {
    if (!aggregate && selectedView && selectedView !== kind) update({ view: selectedView }, { replace: true });
  }, [aggregate, selectedView, kind, update]);

  return (
    <div className={nav.requestId == null ? undefined : styles.work}>
      <div className={styles.main}>
        <ViewSwitch view={kind} others={data.others} items={data.items} onChange={nav.setView} />
        <ClosedNote note={note} onHide={onHideNote} />
        {!aggregate && <div className={styles.bar} role="group" aria-label={t.chipsLabel}>
          {OTHER_FILTERS.map((f) => (
            <Chip key={f} pressed={nav.otherFilter === f} count={counts[f]} onClick={() => nav.setOtherFilter(f)}>
              {FILTER_LABEL[f]}
            </Chip>
          ))}
        </div>}
        {nav.otherFilter === 'open' && reconcilable && (
          <div className={styles.bar} role="group" aria-label={t.reconcileChipsLabel}>
            {RECONCILE_FILTERS.map((f) => (
              <Chip key={f} pressed={recFilter === f} count={recCounts[f]} onClick={() => nav.setReconcileFilter(f)}>
                {RECONCILE_LABEL[f]}
              </Chip>
            ))}
          </div>
        )}
        <div className={styles.tools} role="group" aria-label={ru.requests.toolsLabel}>
          <ResponsibleSelect items={all} value={resp.value} mine={resp.myName !== null} onChange={resp.set} />
        </div>
        <ReadyBulk ready={ready} bulk={readyBulk} onDone={onClosed} />
        {visible.length ? (
          <OtherList items={visible} selectedId={nav.requestId} onSelect={nav.selectRequest} />
        ) : (
          <div className={styles.listbox}>
            <EmptyState>{ru.states.nothingFound}</EmptyState>
          </div>
        )}
        <p className={styles.legendNote}>{t.legend}</p>
      </div>

      {nav.requestId != null ? (
        selected ? (
          <OtherCard
            item={selected}
            onClose={nav.closeRequest}
            onClosed={(text) => {
              onClosed(text);
              nav.closeRequest();
            }}
          />
        ) : (
          <aside className={styles.placeholder} role="status">
            <EmptyState>{t.notFound}</EmptyState>
          </aside>
        )
      ) : null}
    </div>
  );
}
