import { Chip } from '../../shared/ui';
import { ru } from '../../shared/i18n/ru';
import type { OtherItem, RequestItem } from '@contracts';
import { OTHER_VIEWS, viewOf, type OtherView, type RequestsView } from '../../entities/others';
import { useAppNav } from '../../shared/nav';
import { searchRequests } from './model';
import { matchesOtherSearch } from './others/model';
import styles from './Requests.module.css';
import { VIEW_ICONS } from './ViewIcons';

const LABEL: Record<OtherView, (n: number) => string> = {
  leads: ru.requests.view.leads,
  homes: ru.requests.view.homes,
  questions: ru.requests.view.questions,
  members: ru.requests.view.members,
  leaders: ru.requests.view.leaders,
  cancelled: ru.requests.view.cancelled,
};

/** Виды обращений показывают значки и счётчики; поиск отдельно показывает найденное.
 * У аннулированных число всех заявок, вкладка скрыта, пока таких нет.
 */
export function ViewSwitch({
  view,
  others,
  items,
  onChange,
}: {
  view: RequestsView;
  /** Заявки «Хотят в группу» — для числа найденного при поиске. */
  items: readonly RequestItem[];
  /** Все обращения из ответа сервера: числа считаются здесь, по вкладкам. */
  others: readonly OtherItem[];
  onChange: (v: RequestsView) => void;
}) {
  const search = useAppNav().search;
  const count = (v: OtherView, list: readonly OtherItem[]) => list.filter((o) => viewOf(o) === v).length;
  const open = others.filter((o) => o.state === 'open');
  const hit = search.trim() ? others.filter((o) => matchesOtherSearch(o, search)) : null;
  const shown = OTHER_VIEWS.filter((v) => v !== 'cancelled' || view === 'cancelled' || count(v, others) > 0);
  // Полное название остаётся именем кнопки и подсказкой; на кнопке видны значок и счётчик.
  const tabs: { v: RequestsView; label: string; n: number | null; found: number | null }[] = [
    { v: 'wait', label: ru.requests.view.wait, n: null, found: hit ? searchRequests(items, search).length : null },
    ...(view === 'open-others' ? [{
      v: view, label: ru.team.tileOtherOpen, n: open.length, found: hit?.filter((o) => o.state === 'open').length ?? null,
    }] : []),
    ...shown.map((v) => {
      const n = count(v, v === 'cancelled' ? others : open);
      return { v, label: LABEL[v](n), n, found: hit ? count(v, hit) : null };
    }),
  ];
  return (
    <>
      <div className={styles.views} role="group" aria-label={ru.requests.view.label}>
        {tabs.map(({ v, label, n, found }) => {
          const Icon = VIEW_ICONS[v];
          const name = found === null ? label : `${label} · ${ru.requests.view.found(found)}`;
          return (
            <Chip key={v} shape="block" pressed={view === v} onClick={() => onChange(v)} aria-label={name} title={name}>
              <span className={styles.viewTab}>
                <Icon />
                {v === 'open-others' && <span>{label}</span>}
                <span className={styles.viewCount}>{n ?? items.filter((item) => item.bucket !== 'cancelled').length}</span>
                {found !== null && <span className={styles.viewFound}>{ru.requests.view.foundShort(found)}</span>}
              </span>
            </Chip>
          );
        })}
      </div>
    </>
  );
}
