import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { BucketFilter } from '../../entities/buckets';
import type { OtherFilter, OtherView, ReconcileFilter, RequestsView } from '../../entities/others';
import { serializeFilter, type Filter } from '../filters';
import {
  parseBucket,
  parseEntity,
  parseId,
  parseOtherFilter,
  parseReconcileFilter,
  parseTab,
  parseView,
  patchParams,
  RESP_ALL,
  RESP_NOBODY,
  tabParams,
  type EntityId,
  type ParamPatch,
  type TabId,
} from './params';

/**
 * Единственная точка чтения и записи состояния экрана в адресе. Фичи ходят друг к другу только
 * через неё (например, «Уточнить» на «Сегодня» открывает заявку), а не импортируют друг друга.
 */
export function useAppNav() {
  const [params, setParams] = useSearchParams();

  /** replace — для правок, которые не должны засорять историю «назад» (ввод в поиск, отборы). */
  const update = useCallback(
    (patch: ParamPatch, opts?: { replace?: boolean }) => {
      setParams((prev) => patchParams(prev, patch), { replace: opts?.replace ?? false });
    },
    [setParams],
  );

  const goTab = useCallback(
    // replace — когда вкладку выбрали не руками, а оболочка (уход с закрытой вкладки): запись
    // с запретным адресом в истории вернула бы человека обратно на неё по кнопке «назад».
    (tab: TabId, opts?: { replace?: boolean }) =>
      setParams((prev) => tabParams(prev, tab), { replace: opts?.replace ?? false }),
    [setParams],
  );

  const api = useMemo(
    () => ({
      params,
      tab: parseTab(params.get('tab')),
      search: params.get('q') ?? '',
      bucket: parseBucket(params.get('bucket')),
      /** Режим списка «Заявок»: 'wait' — хотят в группу, остальные — вкладки обращений по виду (`OTHER_VIEWS`). */
      view: parseView(params.get('view')),
      /** Чип списка обращений; 'open' по умолчанию. */
      otherFilter: parseOtherFilter(params.get('ostate')),
      /** Отбор открытых обращений по разбору; 'all' по умолчанию. Действует только при чипе «Открытые». */
      reconcileFilter: parseReconcileFilter(params.get('orec')),
      /** «В работе у»: '' — все, RESP_NOBODY — никто не взял, иначе имя. */
      responsible: params.get('resp') ?? '',
      requestId: parseId(params.get('req')),
      entity: parseEntity(params.get('ent')),
      recordKey: params.get('rec'),
      /** Человек, открытый рядом с карточкой группы (клик по ФИО в составе): ключ «Людей» или null. */
      peekKey: params.get('pp'),
      /** Раздел «Настроек» как в адресе; разбирает его сам раздел. */
      section: params.get('sec'),
    }),
    [params],
  );

  return {
    ...api,
    update,
    goTab,
    setSearch: (q: string) => {
      // Ввод в поиск с другой вкладки переносит на «Заявки»: шапочный поиск ищет именно заявки.
      if (q && api.tab !== 'requests') {
        setParams(
          (prev) => {
            const next = tabParams(prev, 'requests');
            next.set('q', q);
            return next;
          },
          { replace: true },
        );
      } else {
        update({ q: q || null }, { replace: true });
      }
    },
    selectRequest: (id: number) => update({ req: String(id) }),
    // Сменился список — открытая заявка могла из него выпасть, поэтому req сбрасываем, как у чипов.
    setResponsible: (who: string) => update({ resp: who || null, req: null }),
    setBucket: (b: BucketFilter) => update({ bucket: b === 'all' ? null : b, req: null }),
    // Режим списка: открытая карточка и отборы чипов принадлежат прежнему списку и сбрасываются.
    // Поиск и «В работе у» общие для обоих режимов и сохраняются.
    setView: (v: RequestsView) => update({ view: v === 'wait' ? null : v, req: null, bucket: null, ostate: null, orec: null }),
    // Отбор по разбору существует только у «Открытых»: ушли с них — он сбрасывается, иначе скрытый отбор прятал бы строки.
    setOtherFilter: (f: OtherFilter) => update({ ostate: f === 'open' ? null : f, orec: null, req: null }),
    setReconcileFilter: (f: ReconcileFilter) => update({ orec: f === 'all' ? null : f, req: null }),
    openRequest: (id: number) => setParams((prev) => {
      const next = tabParams(prev, 'requests');
      next.set('req', String(id));
      return next;
    }),
    /**
     * Карточка обращения из любого места (карточка человека). Вкладку вызывающий угадывает по типу, а точную (дом или
     * открыть группу) выставит сам список по `viewOf`. Отбор «Все»: обращение может быть и закрытым, а под чипом «Открытые» его бы не было.
     */
    openOther: (id: number, view: OtherView) =>
      setParams(() => new URLSearchParams({ tab: 'requests', view, ostate: 'all', req: String(id) })),
    closeRequest: () => update({ req: null }),
    /** Из сводки «Команды» — список без поиска и ролевого отбора по умолчанию. */
    goTeamRequests: ({ bucket = 'open', who = RESP_ALL, filters = [] }: {
      bucket?: 'open' | 'callback'; who?: string | null; filters?: readonly Filter[];
    } = {}) => setParams(() => {
      const next = new URLSearchParams({ tab: 'requests', bucket, resp: who ?? RESP_NOBODY });
      for (const filter of filters) next.append('f', serializeFilter(filter));
      return next;
    }),
    goOpenOthers: () => setParams(() => new URLSearchParams({ tab: 'requests', view: 'open-others', resp: RESP_ALL })),
    /** «Справочник → Люди» с готовыми отборами и без поиска с предыдущего экрана. */
    goPeople: (filters: readonly Filter[]) =>
      setParams(() => {
        const next = new URLSearchParams({ tab: 'reference', ent: 'people' });
        for (const filter of filters) next.append('f', serializeFilter(filter));
        return next;
      }),
    goBucket: (b: BucketFilter) => setParams((prev) => {
      const next = tabParams(prev, 'requests');
      if (b !== 'all') next.set('bucket', b);
      return next;
    }),
    /**
     * «Начать обзвон»: вкладка «Заявки» с отбором «К обзвону». firstId — первая заявка очереди,
     * если вызывающий её знает: она сразу открывается в боковой панели.
     */
    goQueue: (firstId?: number) => setParams((prev) => {
      const next = tabParams(prev, 'requests');
      next.set('bucket', 'queue');
      if (firstId !== undefined) next.set('req', String(firstId));
      return next;
    }),
    /** «Настройки» сразу на нужном разделе (из подсказки «Включить: Настройки → Помощник»). */
    goSettingsSection: (sec: string) => setParams(() => new URLSearchParams({ tab: 'settings', sec })),
    setEntity: (e: EntityId) =>
      setParams((prev) => {
        const next = tabParams(prev, 'reference');
        if (e !== 'groups') next.set('ent', e);
        return next;
      }),
    // Карточка человека рядом с группой принадлежит прежней группе: сменилась или закрылась группа — закрывается и она.
    openRecord: (key: string) => update({ rec: key, pp: null }),
    /**
     * Карточка человека в «Справочнике → Люди» из любого места (состав группы). Адрес собираем одним
     * вызовом: два подряд («сущность», потом «запись») в react-router 6 затёрли бы друг друга.
     */
    openPerson: (key: string) =>
      setParams((prev) => {
        const next = tabParams(prev, 'reference');
        next.set('ent', 'people');
        next.set('rec', key);
        return next;
      }),
    /** Строка участника команды в «Справочнике → Координаторы» (из карточки человека). */
    openCoordinator: (id: number) =>
      setParams((prev) => {
        const next = tabParams(prev, 'reference');
        next.set('ent', 'coordinators');
        next.set('rec', String(id));
        return next;
      }),
    /** Карточка группы в «Справочнике → Группы» (из карточки человека). */
    openGroup: (id: number) =>
      setParams((prev) => {
        const next = tabParams(prev, 'reference');
        next.set('rec', String(id));
        return next;
      }),
    closeRecord: () => update({ rec: null, pp: null }),
    /**
     * Карточка человека рядом с карточкой группы, не уходя из неё (клик по ФИО в составе): так человека удобно сверять
     * с группой. Справочник «Люди» при этом не открывается.
     */
    peekPerson: (key: string) => update({ pp: key }),
    closePeek: () => update({ pp: null }),
  };
}

export type AppNav = ReturnType<typeof useAppNav>;
