import type { CampaignView, Me } from '@contracts';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { App } from '../../app/App';
import { buildGroups, buildPeople } from '../../fixtures/build';
import { buildCampaign } from '../../fixtures/campaign';
import { currentSearch, makeClient, renderAt, stubFetchWithFixtures } from '../../test/render';
import { getsOf, json, posts } from '../../test/calls';
import { CAMPAIGN_KEY } from './useCampaign';

afterEach(() => vi.unstubAllGlobals());

/** Статистика, где каждое число своё: перепутанное поле или разрез не пройдёт незамеченным. */
const view = (patch: Partial<CampaignView> = {}): CampaignView => ({
  participants: { registered: 87, complete: 61, incomplete: 26, kitsIssued: 43, blocked: 5, unfinished: 17 },
  mdg: { open: 9, home: 6, join: 31, member: 22, leader: 11 },
  byPlatform: [
    { platform: 'telegram', registered: 58, complete: 42, incomplete: 16, kitsIssued: 30, blocked: 3, unfinished: 12 },
    { platform: 'max', registered: 29, complete: 19, incomplete: 10, kitsIssued: 13, blocked: 2, unfinished: 5 },
  ],
  newRequests: 14,
  days: {
    loaded: 3,
    total: 40,
    ranges: '1-2, 7',
    list: Array.from({ length: 40 }, (_, i) => {
      const day = i + 1;
      const loaded = day === 1 || day === 2 || day === 7;
      return { day, loaded, length: loaded ? day * 100 + 5 : 0 };
    }),
  },
  day: { state: 'идёт', number: 13, total: 40, startDate: '2026-09-28' },
  broadcasts: [
    { key: 'day:12', createdAt: '2026-10-10', finished: true, sent: 71, pending: 0, failed: 2, blocked: 3 },
    { key: 'day:11', createdAt: '2026-10-09', finished: false, sent: 40, pending: 28, failed: 1, blocked: 4 },
  ],
  ...patch,
});

function openCampaign(data: CampaignView | (() => Response) = view(), role: Me['role'] = 'super', url = '/?tab=team&sec=campaign') {
  const client = makeClient();
  const fetchMock = stubFetchWithFixtures({
    campaign: typeof data === 'function' ? data : () => json(data),
    me: () => json({ role }),
  });
  renderAt(<App />, url, client);
  return { fetchMock, client };
}

const region = (name: string) => screen.findByRole('region', { name });
const valueOf = (scope: HTMLElement, label: string) => within(scope).getByText(label).parentElement!;

describe('«Команда»: переключатель разделов', () => {
  test('по умолчанию открыт сегодняшний экран «Заявки», а кампанию никто не запрашивает', async () => {
    const { fetchMock } = openCampaign(view(), 'super', '/?tab=team');
    expect(await screen.findByRole('region', { name: 'Итоги по заявкам' })).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Разделы «Команды»' });
    expect(within(group).getByRole('button', { name: 'Заявки' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: 'Кампания «40 дней»' })).toHaveAttribute('aria-pressed', 'false');
    expect(getsOf(fetchMock, 'campaign')).toBe(0);
  });

  test('верхних вкладок шесть (с «Группами», без «Наборов»): кампания живёт внутри «Команды»', async () => {
    openCampaign();
    await region('Итоги кампании');
    const tabs = within(screen.getByRole('tablist', { name: 'Разделы' })).getAllByRole('tab');
    // У «Заявок» на вкладке стоит число открытых, его в сравнение не берём.
    expect(tabs.map((t) => (t.textContent ?? '').replace(/\d+$/, ''))).toEqual(['Сегодня', 'Заявки', 'Группы', 'Команда', 'Справочник', 'Настройки']);
    expect(screen.getByRole('tab', { name: 'Команда' })).toHaveAttribute('aria-selected', 'true');
  });

  test('«Кампания» пишет раздел в адрес, «Заявки» возвращает обычный адрес', async () => {
    openCampaign(view(), 'super', '/?tab=team');
    const user = userEvent.setup();
    await screen.findByRole('region', { name: 'Итоги по заявкам' });
    await user.click(screen.getByRole('button', { name: 'Кампания «40 дней»' }));
    await region('Итоги кампании');
    expect(currentSearch().get('sec')).toBe('campaign');
    expect(currentSearch().get('tab')).toBe('team');
    expect(screen.queryByRole('region', { name: 'Итоги по заявкам' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Заявки' }));
    expect(await screen.findByRole('region', { name: 'Итоги по заявкам' })).toBeInTheDocument();
    expect(currentSearch().has('sec')).toBe(false);
  });

  test('блок «Выгрузка» остаётся в разделе «Заявки» и не появляется в кампании', async () => {
    openCampaign(view(), 'super', '/?tab=team');
    expect(await screen.findByRole('region', { name: 'Выгрузка' })).toBeInTheDocument();
    cleanup();
    openCampaign(view(), 'super', '/?tab=team&sec=campaign');
    await region('Итоги кампании');
    await act(async () => {});
    expect(screen.queryByRole('region', { name: 'Выгрузка' })).not.toBeInTheDocument();
  });
});

describe('«Кампания»: плитки', () => {
  test('каждая плитка показывает своё число', async () => {
    openCampaign();
    const tiles = await region('Итоги кампании');
    expect(valueOf(tiles, 'Зарегистрировано')).toHaveTextContent('87');
    expect(valueOf(tiles, 'Зарегистрировано')).toHaveTextContent('с полной анкетой: 61');
    expect(valueOf(tiles, 'Наборов выдано')).toHaveTextContent('43');
    expect(valueOf(tiles, 'Бросили анкету')).toHaveTextContent('17');
    expect(valueOf(tiles, 'День кампании')).toHaveTextContent('13 из 40');
  });

  test('плитка считает регистрации с 6 октября и открывает тот же список без старого поиска', async () => {
    const people = buildPeople();
    const entries = [
      { fio: 'Тест Первый день', registrationNo: 901, date: '2026-10-06' },
      { fio: 'Тест Позже', registrationNo: 902, date: '2026-11-03' },
      { fio: 'Тест До открытия', registrationNo: 903, date: '2026-10-05' },
      { fio: 'Тест Только заявка', registrationNo: null, date: '2026-10-06' },
    ];
    stubFetchWithFixtures({
      campaign: () => json(view()),
      people: () => json({
        ...people,
        items: entries.map((entry, i) => ({ ...people.items[i]!, ...entry })),
      }),
    });
    renderAt(<App />, '/?tab=team&sec=campaign&q=Старый+поиск');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Новых за кампанию: 2. Открыть список' }));
    expect(await screen.findByRole('button', { name: 'Открыть карточку: Тест Первый день' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Открыть карточку: Тест Позже' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Открыть карточку: Тест До открытия' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Открыть карточку: Тест Только заявка' })).not.toBeInTheDocument();
    expect(currentSearch().get('tab')).toBe('reference');
    expect(currentSearch().get('ent')).toBe('people');
    expect(currentSearch().has('q')).toBe(false);
  });

  test('всего в группах считает уникальных людей действующих групп независимо от регистрации', async () => {
    const people = buildPeople();
    const groups = buildGroups();
    const active = { ...groups.items[0]!, status: 'Функционирует' };
    const second = { ...groups.items[1]!, status: 'Функционирует' };
    const paused = { ...groups.items[2]!, status: 'На паузе' };
    stubFetchWithFixtures({
      campaign: () => json(view()),
      groups: () => json({ ...groups, items: [active, second, paused] }),
      people: () => json({
        ...people,
        items: [
          { ...people.items[0]!, groups: [active.code, second.code], leads: [], registrationNo: null },
          { ...people.items[1]!, groups: [], leads: [{ groupId: active.id, code: active.code, role: 'leader' }] },
          { ...people.items[2]!, groups: [paused.code], leads: [] },
          { ...people.items[3]!, groups: [], leads: [] },
        ],
      }),
    });
    renderAt(<App />, '/?tab=team&sec=campaign');
    const tiles = await region('Итоги кампании');
    await waitFor(() => expect(valueOf(tiles, 'Всего в группах')).toHaveTextContent('2'));
  });

  test.each([
    ['идёт', 13, '13 из 40'],
    ['до старта', 0, 'до старта'],
    ['завершена', 41, 'завершена'],
  ] as const)('день кампании в состоянии «%s» подписан словами', async (state, number, text) => {
    openCampaign(view({ day: { state, number, total: 40, startDate: '2026-09-28' } }));
    const tiles = await region('Итоги кампании');
    const cell = valueOf(tiles, 'День кампании');
    expect(cell).toHaveTextContent(text);
    expect(cell).toHaveTextContent('старт: 28.09.2026');
    if (state !== 'идёт') expect(cell).not.toHaveTextContent('из 40');
  });
});

describe('«Кампания»: разрезы', () => {
  test('ответы про Малую группу: у каждой подписи своё число', async () => {
    openCampaign();
    const list = await screen.findByRole('list', { name: 'Ответы про Малую группу' });
    const rows = within(list).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual([
      'Хотят открыть группу9',
      'Готовы дать дом6',
      'Ищут группу31',
      'Уже состоят в группе22',
      'Ведут группу11',
    ]);
  });

  test('по мессенджерам: Telegram и MAX не перепутаны, у каждого свои числа', async () => {
    openCampaign();
    const list = await screen.findByRole('list', { name: 'Участники по мессенджерам' });
    const [tg, max] = within(list).getAllByRole('listitem');
    expect(within(tg!).getByRole('heading', { name: 'Telegram' })).toBeInTheDocument();
    expect(valueOf(tg!, 'Зарегистрировано')).toHaveTextContent('58');
    expect(valueOf(tg!, 'С полной анкетой')).toHaveTextContent('42');
    expect(valueOf(tg!, 'Наборов выдано')).toHaveTextContent('30');
    expect(valueOf(tg!, 'Бросили анкету')).toHaveTextContent('12');
    expect(valueOf(tg!, 'Заблокировали бота')).toHaveTextContent('3');
    expect(within(max!).getByRole('heading', { name: 'MAX' })).toBeInTheDocument();
    expect(valueOf(max!, 'Зарегистрировано')).toHaveTextContent('29');
    expect(valueOf(max!, 'С полной анкетой')).toHaveTextContent('19');
    expect(valueOf(max!, 'Наборов выдано')).toHaveTextContent('13');
    expect(valueOf(max!, 'Бросили анкету')).toHaveTextContent('5');
    expect(valueOf(max!, 'Заблокировали бота')).toHaveTextContent('2');
  });

  test('если никто ещё не зарегистрировался, вместо пустого списка сказано словами', async () => {
    openCampaign(view({ byPlatform: [] }));
    const section = await region('По мессенджерам');
    expect(within(section).getByText('Пока никто не зарегистрировался.')).toBeInTheDocument();
    expect(within(section).queryByRole('list')).not.toBeInTheDocument();
  });
});

describe('«Кампания»: сорок дней и рассылки', () => {
  test('сетка показывает все сорок дней: загружен или нет, плюс диапазоны под ней', async () => {
    openCampaign();
    const grid = await screen.findByRole('list', { name: 'Материалы по дням кампании' });
    const cells = within(grid).getAllByRole('listitem');
    expect(cells).toHaveLength(40);
    expect(cells[0]).toHaveTextContent('День 1: материал загружен, 105 зн.');
    expect(cells[1]).toHaveTextContent('День 2: материал загружен, 205 зн.');
    expect(cells[2]).toHaveTextContent('День 3: материала нет');
    expect(cells[6]).toHaveTextContent('День 7: материал загружен, 705 зн.');
    expect(cells[39]).toHaveTextContent('День 40: материала нет');
    const section = await region('Материалы по дням');
    expect(within(section).getByText('Загружены дни: 1-2, 7')).toBeInTheDocument();
    expect(within(section).getByText('Загружено дней: 3 из 40')).toBeInTheDocument();
  });

  test('если ни один день не загружен, подпись об этом, а не пустые диапазоны', async () => {
    const empty = view();
    openCampaign({
      ...empty,
      days: { ...empty.days, loaded: 0, ranges: '', list: empty.days.list.map((d) => ({ ...d, loaded: false, length: 0 })) },
    });
    const section = await region('Материалы по дням');
    expect(within(section).getByText('Загруженных дней пока нет.')).toBeInTheDocument();
    expect(within(section).queryByText(/Загружены дни/)).not.toBeInTheDocument();
  });

  test('журнал рассылок: отправлено, не дошло, заблокировано и закончена ли', async () => {
    openCampaign();
    const log = await screen.findByRole('list', { name: 'Журнал рассылок' });
    const [done, running] = within(log).getAllByRole('listitem');
    expect(done).toHaveTextContent('День 12');
    expect(done).toHaveTextContent('10.10.2026');
    expect(valueOf(done!, 'Отправлено')).toHaveTextContent('71');
    expect(valueOf(done!, 'Не дошло')).toHaveTextContent('2');
    expect(valueOf(done!, 'Заблокировали')).toHaveTextContent('3');
    expect(done).toHaveTextContent('Закончена');
    expect(done).not.toHaveTextContent('Ждут отправки');
    expect(running).toHaveTextContent('День 11');
    expect(valueOf(running!, 'Отправлено')).toHaveTextContent('40');
    expect(valueOf(running!, 'Не дошло')).toHaveTextContent('1');
    expect(valueOf(running!, 'Заблокировали')).toHaveTextContent('4');
    expect(valueOf(running!, 'Ждут отправки')).toHaveTextContent('28');
    expect(running).toHaveTextContent('Идёт');
    expect(running).not.toHaveTextContent('Закончена');
  });

  test('пояснение, где загружаются материалы и отправляются рассылки', async () => {
    openCampaign();
    await region('Итоги кампании');
    expect(screen.getByText('Материалы загружаются и рассылки отправляются в боте.')).toBeInTheDocument();
  });

  test('демо-данные кампании собираются в тот же вид', () => {
    const c = buildCampaign();
    expect(c.days.list).toHaveLength(c.days.total);
    expect(c.days.list.filter((d) => d.loaded)).toHaveLength(c.days.loaded);
    expect(c.byPlatform.reduce((n, p) => n + p.registered, 0)).toBe(c.participants.registered);
  });
});

describe('«Кампания»: загрузка, сбои и обновление', () => {
  test('404 — расписание не задано: понятное сообщение без кнопки «Повторить»', async () => {
    openCampaign(() => json({ error: 'not_found' }, 404));
    expect(await screen.findByText('Кампания пока не настроена')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Повторить' })).not.toBeInTheDocument();
  });

  test('сбой сервера показывает «Не удалось загрузить» с кнопкой «Повторить»', async () => {
    openCampaign(() => json({}, 500));
    expect(await screen.findByText('Не удалось загрузить.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
  });

  test('опрос раз в минуту: данные кампании обновляются сами', async () => {
    const { client } = openCampaign();
    await region('Итоги кампании');
    const query = client.getQueryCache().find({ queryKey: CAMPAIGN_KEY });
    expect(query).toBeDefined();
    const options = query!.observers[0]!.options;
    expect(options.refetchInterval).toBe(60_000);
    expect(options.refetchIntervalInBackground).toBe(false);
  });

  test('сбой фонового обновления оставляет прежние числа и пишет короткую пометку', async () => {
    let fail = false;
    const { client } = openCampaign(() => (fail ? json({}, 500) : json(view())));
    await region('Итоги кампании');
    fail = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: CAMPAIGN_KEY });
    });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Не удалось обновить данные. Показаны прежние.'));
    expect(valueOf(screen.getByRole('region', { name: 'Итоги кампании' }), 'Наборов выдано')).toHaveTextContent('43');
  });
});

describe('«Наборов выдано»: окно со списком', () => {
  const issuedList = {
    generatedAt: '2026-10-22T09:00:00Z',
    items: [
      { userId: 7, registrationNo: 7, fio: 'Анна Смирнова', phone: '+7 911 000-11-22', issuedAt: '2026-10-22T08:30:00Z', issuedBy: 'p_ivanova' },
      { userId: 12, registrationNo: 1042, fio: 'Иван Королёв', phone: '+7 921 555-44-33', issuedAt: '2026-10-21T10:00:00Z', issuedBy: 'бот' },
    ],
  };

  function openIssued(role: Me['role'] = 'super', undo?: () => Response) {
    const client = makeClient();
    const fetchMock = stubFetchWithFixtures({
      campaign: () => json(view()),
      me: () => json({ role }),
      'kits/issued': () => json(issuedList),
      ...(undo ? { 'kits/undo': undo } : {}),
    });
    renderAt(<App />, '/?tab=team&sec=campaign', client);
    return fetchMock;
  }

  const openDialog = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Наборов выдано: 43. Открыть список' }));
    return screen.findByRole('dialog', { name: 'Выданные наборы' });
  };

  test('плитка — кнопка, доступная с клавиатуры; список грузится только после нажатия', async () => {
    const fetchMock = openIssued();
    const user = userEvent.setup();
    const button = await screen.findByRole('button', { name: 'Наборов выдано: 43. Открыть список' });
    expect(getsOf(fetchMock, 'kits/issued')).toBe(0);
    button.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Выданные наборы' });
    expect(getsOf(fetchMock, 'kits/issued')).toBe(1);
    const rows = within(within(dialog).getByRole('table')).getAllByRole('row');
    expect(rows.map((r) => within(r).queryAllByRole('cell').map((c) => c.textContent).slice(0, 5))).toEqual([
      [],
      ['7', 'Анна Смирнова', '+7 911 000 11 22', expect.stringMatching(/22 октября/), 'p_ivanova'],
      ['1042', 'Иван Королёв', '+7 921 555 44 33', expect.stringMatching(/21 октября/), 'бот'],
    ]);
    expect(within(dialog).getByRole('columnheader', { name: '№ регистрации' })).toBeInTheDocument();
  });

  test('поиск по ФИО («ё» как «е»), номеру и телефону', async () => {
    openIssued();
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    const search = within(dialog).getByRole('searchbox', { name: 'Поиск' });
    const fios = () => within(dialog).queryAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1]!.textContent);
    await user.type(search, 'королев');
    expect(fios()).toEqual(['Иван Королёв']);
    await user.clear(search);
    await user.type(search, '№ 7');
    // Одна цифра — номер регистрации, а не кусок телефона: «7» есть в каждом «+7 …».
    expect(fios()).toEqual(['Анна Смирнова']);
    await user.clear(search);
    await user.type(search, '5544');
    expect(fios()).toEqual(['Иван Королёв']);
    await user.clear(search);
    await user.type(search, 'Зиновьев');
    expect(within(dialog).getByText('Ничего не найдено.')).toBeInTheDocument();
  });

  test('выгрузка в CSV: то, что показано, с шапкой', async () => {
    const saved: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { saved.push(b as Blob); return 'blob:x'; });
    URL.revokeObjectURL = vi.fn();
    openIssued();
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByRole('searchbox', { name: 'Поиск' }), 'смирн');
    await user.click(within(dialog).getByRole('button', { name: 'Выгрузить в CSV' }));
    const text = await saved[0]!.text();
    const lines = text.replace('﻿', '').trim().split('\r\n');
    expect(lines[0]).toBe('№ регистрации;ФИО;Телефон;Выдан;Выдал');
    expect(lines).toHaveLength(2);
    // Телефон с «+» csv метит апострофом, чтобы Excel не принял его за формулу (как и в выгрузке справочника).
    expect(lines[1]).toMatch(/^7;Анна Смирнова;'\+7 911 000 11 22;.*;p_ivanova$/);
  });

  test('«Отменить выдачу» шлёт отмену и обновляет счётчики; новой выдачи в окне нет', async () => {
    const fetchMock = openIssued('super', () => json({ ok: true, person: { ...issuedList.items[0], issuedAt: null, issuedBy: null }, changed: true }));
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    expect(within(dialog).queryByRole('button', { name: /Выдать набор/ })).not.toBeInTheDocument();
    const before = getsOf(fetchMock, 'kits/issued');
    await user.click(within(dialog).getByRole('button', { name: 'Отменить выдачу: Анна Смирнова' }));
    await waitFor(() => expect(posts(fetchMock)).toEqual([{ path: 'kits/undo', body: { userId: 7 } }]));
    await waitFor(() => expect(getsOf(fetchMock, 'kits/issued')).toBeGreaterThan(before));
    await waitFor(() => expect(getsOf(fetchMock, 'campaign')).toBeGreaterThan(1));
  });

  test('отказ сервера при отмене показан текстом', async () => {
    openIssued('super', () => json({ error: 'not_found', message: 'Регистрация не найдена.' }, 404));
    const user = userEvent.setup();
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole('button', { name: 'Отменить выдачу: Анна Смирнова' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Регистрация не найдена.');
  });

  test('Esc закрывает окно', async () => {
    openIssued();
    const user = userEvent.setup();
    await openDialog(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Выданные наборы' })).not.toBeInTheDocument();
  });
});
