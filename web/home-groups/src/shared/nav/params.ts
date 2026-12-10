import type { Role } from '@contracts';
import { isBucketFilter, type BucketFilter } from '../../entities/buckets';

/**
 * Состояние экрана живёт в адресе (`?tab=requests&bucket=ready&req=12`), а не в памяти:
 * так оно переживает перезагрузку и кнопку «назад», а на запись можно дать ссылку.
 *
 *   tab     today (по умолчанию) | requests | groups | team | reference | settings (только полный вход)
 *   q       поиск по заявкам (общий для шапки)
 *   bucket  all (по умолчанию) | open (без утверждённых) | queue (к обзвону: ready + callback) | strange | ready | callback | human | done
 *   view    вид обращения или open-others — все открытые обращения; без параметра — «Хотят в группу»
 *   ostate  чип списка обращений: done | cancelled | all; без параметра — открытые
 *   orec    отбор открытых обращений по разбору: ready | choose | missing | rest; без параметра — все открытые
 *   resp    «В работе у»: имя ответственного, RESP_NOBODY («-») — заявки, которые никто не взял, RESP_MINE («~») — свои
 *           и ничьи, RESP_ALL («*») — все явно; без параметра — при личном входе свои и ничьи, при общем — все
 *   req     открытая заявка
 *   ent     groups (по умолчанию) | people | coordinators
 *   rec     открытая запись справочника или вкладки «Группы»
 *   f, rq, col, sort, gb — таблица справочника и вкладки «Группы», см. shared/filters/serialize.ts
 *   sec     раздел «Настроек»; значения и значение по умолчанию знает сам раздел (features/settings)
 */
export type TabId = 'today' | 'requests' | 'groups' | 'team' | 'reference' | 'events' | 'settings';
/**
 * «Заявки» — рабочее место распределителей, «Группы» — координаторов: та же таблица групп, что в «Справочнике», но под рукой.
 * Выдача наборов вкладки не имеет: отмечают на «Стойке регистрации» (`/registration`) и в боте, а список выданных открывается
 * плиткой «Наборов выдано» в «Команде → Кампания». Старая ссылка `?tab=kits` ведёт на «Сегодня» (см. `parseTab`).
 */
export const TAB_IDS: readonly TabId[] = ['today', 'requests', 'groups', 'team', 'reference', 'events', 'settings'];

/** Вкладки, которые видит только полный вход. */
const SUPER_ONLY_TABS: readonly TabId[] = ['settings'];
/** Вкладки, закрытые входу «Только чтение»: «Настройки» и сводка «Команды». */
const READONLY_HIDDEN_TABS: readonly TabId[] = ['settings', 'team'];

/**
 * Вкладки, видимые при роли. Пока роль неизвестна (ответ `/me` ещё не пришёл), прячем и
 * закрытые вкладки: лучше показать её чуть позже, чем показать обычному входу и убрать.
 * Это только удобство: настоящая защита — 403 от сервера на всех адресах `settings/…`.
 */
export function visibleTabs(role: Role | undefined, calendar = false): readonly TabId[] {
  return TAB_IDS.filter((tab) => (tab !== 'events' || calendar) && (tab !== 'team' || !calendar)
    && (role === 'super' || !SUPER_ONLY_TABS.includes(tab))
    && (role !== 'readonly' || !READONLY_HIDDEN_TABS.includes(tab)));
}

/** Значение `resp` для заявок без ответственного: имя координатора так не называется. */
export const RESP_NOBODY = '-';
/** «Мои и без ответственного»: при личном входе это отбор по умолчанию (см. `useResponsible`). */
export const RESP_MINE = '~';
/** «Все» выбраны явно: при личном входе иначе снова встали бы «мои». */
export const RESP_ALL = '*';

export type EntityId = 'groups' | 'people' | 'coordinators';
export const ENTITY_IDS: readonly EntityId[] = ['groups', 'people', 'coordinators'];

export function parseTab(v: string | null): TabId {
  return (TAB_IDS as readonly string[]).includes(v ?? '') ? (v as TabId) : 'today';
}
export function parseEntity(v: string | null): EntityId {
  return (ENTITY_IDS as readonly string[]).includes(v ?? '') ? (v as EntityId) : 'groups';
}
export function parseBucket(v: string | null): BucketFilter {
  return isBucketFilter(v) ? v : 'all';
}
/** Разбор режима списка и чипа обращений живёт рядом с их типами. */
export { parseOtherFilter, parseReconcileFilter, parseView } from '../../entities/others';
export function parseId(v: string | null): number | null {
  if (!v || !/^\d+$/.test(v)) return null;
  return Number(v);
}

export type ParamPatch = Record<string, string | readonly string[] | null | undefined>;

/**
 * Накладывает изменения на текущие параметры: null/undefined/'' убирают параметр, массив
 * записывает повторяющимся параметром. Пустой поиск и значения по умолчанию в адрес не пишем,
 * чтобы он оставался короткой чистой ссылкой.
 */
export function patchParams(current: URLSearchParams, patch: ParamPatch): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const [key, value] of Object.entries(patch)) {
    next.delete(key);
    if (value === null || value === undefined) continue;
    if (typeof value === 'string') {
      if (value !== '') next.set(key, value);
    } else {
      value.forEach((v) => next.append(key, v));
    }
  }
  return next;
}

/**
 * Переход на другую вкладку. Поиск по заявкам общий для шапки и сохраняется; всё остальное
 * (корзина, открытая карточка, отборы справочника) принадлежит вкладке и сбрасывается:
 * иначе отбор из справочника «прилипал» бы к заявкам.
 */
export function tabParams(current: URLSearchParams, tab: TabId): URLSearchParams {
  const next = new URLSearchParams();
  const q = current.get('q');
  if (tab !== 'today') next.set('tab', tab);
  if (q) next.set('q', q);
  return next;
}
