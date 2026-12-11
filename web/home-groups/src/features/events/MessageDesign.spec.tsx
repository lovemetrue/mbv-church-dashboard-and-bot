import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { renderAt, stubFetchWithFixtures } from '../../test/render';
import { EventMessagesPanel, MessageList } from './Messages';
import { EventPanel } from './EventPanel';
import { DEMO_EVENTS } from '../../fixtures/events';
import type { EventMessage } from '../../../../../src/home-groups/events/message-contracts';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const event = DEMO_EVENTS[38]!;
const base: EventMessage = { id: 'design', eventId: event.id, programId: event.programId, eventDate: event.date,
  title: 'Проверка', channel: 'max', state: 'scheduled', status: 'scheduled', version: 3,
  audience: { scope: 'manual', roles: [], groups: [], include: ['u1'], exclude: ['u2'] },
  content: { text: 'Текст для бота', files: [], subject: '' }, scheduledAt: '2027-03-01T06:00:00Z', accepted: 0, pending: 0, failed: 0, unknown: 0 };
const file = { id: 'f1', filename: 'План.png', mime: 'image/png', bytes: 20 };
function setup(message = base, extra: Record<string, () => Response> = {}) {
  return stubFetchWithFixtures({
    ['events/messages?event=' + event.id]: () => Response.json([message]),
    ['events/messages?campaign=' + event.programId + '&offset=0']: () => Response.json([message]),
    'events/messages/design': () => Response.json(message),
    'events/messages/design/files': () => Response.json([file]),
    'events/messages/design/preview': () => Response.json({ message, total: 1, eligible: 1, error: null, recipients: [{ personRef: 'u1', name: 'Тестовый получатель', reason: null, manuallyAdded: true }] }),
    'events/messages/design/save': () => Response.json(message),
    'events/messages/design/schedule': () => Response.json(message),
    'events/messages/design/send': () => Response.json(message),
    ...extra,
  });
}
async function open() { const user = userEvent.setup(); await user.click(await screen.findByRole('button', { name: /Проверка.*MAX/ })); return user; }
function posts(fetch: ReturnType<typeof setup>) { return (fetch.mock.calls as unknown as [string, RequestInit][]).filter(([, init]) => init?.method === 'POST'); }

test('правка запланированного текста сохраняет точечную аудиторию и не запускает отправку', async () => {
  const fetch = setup(); renderAt(<EventMessagesPanel event={event} write files={[]} />); const user = await open();
  expect(await screen.findByText('Тестовый получатель')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Изменить сообщение' }));
  expect(screen.getByText(/\+ Тестовый получатель/)).toBeVisible();
  await user.clear(screen.getByLabelText('Текст')); await user.type(screen.getByLabelText('Текст'), 'Исправленный текст');
  await user.click(screen.getByRole('button', { name: 'Сохранить сообщение' }));
  await waitFor(() => expect(posts(fetch)).toHaveLength(1));
  const [url, init] = posts(fetch)[0]!;
  expect(url).toMatch(/design\/save$/);
  expect(JSON.parse(init.body as string)).toMatchObject({ audience: base.audience, version: 3, content: { text: 'Исправленный текст' } });
  expect(JSON.parse(init.body as string)).not.toHaveProperty('scheduledAt');
  expect(await screen.findByLabelText('Дата и время (Москва)')).toHaveValue('2027-03-01T09:00');
});

test('относительное время и немедленная отправка — отдельные подтверждённые действия', async () => {
  const fetch = setup(); vi.spyOn(window, 'confirm').mockReturnValue(true);
  renderAt(<EventMessagesPanel event={event} write files={[]} />); const user = await open();
  await screen.findByText('Тестовый получатель');
  await user.click(screen.getByText('Относительно дня события'));
  await user.click(screen.getByLabelText('Относительно даты события'));
  await user.clear(screen.getByLabelText('Смещение, дней')); await user.type(screen.getByLabelText('Смещение, дней'), '-1');
  await user.click(screen.getByRole('button', { name: 'Изменить время' }));
  await waitFor(() => expect(posts(fetch)).toHaveLength(1));
  expect(JSON.parse(posts(fetch)[0]![1].body as string)).toMatchObject({ confirm: true, version: 3, offset: -1, time: '07:00' });
  await user.click(screen.getByText('Другие действия'));
  await user.click(screen.getByRole('button', { name: 'Отправить сейчас' }));
  await waitFor(() => expect(posts(fetch)).toHaveLength(2));
  expect(posts(fetch)[1]![0]).toMatch(/design\/send$/);
  expect(window.confirm).toHaveBeenCalledTimes(2);
});

test('предпросмотр картинки не отправляет её; возвращение из сообщения сохраняет контекст', async () => {
  const fetch = setup(); renderAt(<MessageList program={event.programId!} write />); const user = await open();
  await user.click(await screen.findByRole('button', { name: /План.png/ }));
  expect(screen.getByRole('img', { name: 'План.png' })).toHaveAttribute('src', expect.stringContaining('messages/design/files/f1'));
  await user.click(screen.getByRole('button', { name: 'Закрыть просмотр' }));
  await user.click(screen.getByRole('button', { name: /Все рассылки/ }));
  expect(await screen.findByLabelText('Статус')).toHaveValue('');
  expect(posts(fetch)).toHaveLength(0);
});

test('закрытие панели и возврат из изменённого сообщения не теряют ввод без согласия', async () => {
  setup(); const close = vi.fn(); vi.spyOn(window, 'confirm').mockReturnValue(false);
  renderAt(<EventPanel event={event} date={event.date} rights={{ calendar: true, campaign: true, write: true }} close={close} saved={vi.fn()} />);
  const user = await open(); await user.click(screen.getByRole('button', { name: 'Изменить сообщение' }));
  await user.type(screen.getByLabelText('Текст'), ' ещё');
  await user.click(screen.getByRole('button', { name: /К событию/ }));
  expect(screen.getByLabelText('Текст')).toHaveValue('Текст для бота ещё');
  await user.keyboard('{Escape}'); expect(close).not.toHaveBeenCalled();
  expect(window.confirm).toHaveBeenCalledTimes(2);
});

test('архивная карточка разрешает чтение файлов и сообщений, но не редактирование и отправку', async () => {
  setup(); renderAt(<EventPanel event={{ ...event, archived: true }} date={event.date} rights={{ calendar: true, campaign: true, write: true }} close={vi.fn()} saved={vi.fn()} />);
  const user = await open();
  expect(await screen.findByText('Тестовый получатель')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Изменить сообщение' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Дата и время (Москва)')).not.toBeInTheDocument();
  expect(screen.queryByText('Другие действия')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /К событию/ }));
  expect(screen.queryByRole('button', { name: 'Редактировать' })).not.toBeInTheDocument();
});

test('событие сохраняет внутренние поля и время отдельно от сообщения', async () => {
  const fetch = setup(base, { ['events/calendar/' + event.id + '/save']: () => Response.json(event) });
  renderAt(<EventPanel event={event} date={event.date} rights={{ calendar: true, campaign: true, write: true }} close={vi.fn()} saved={vi.fn()} />);
  const user = userEvent.setup(); await user.click(screen.getByRole('button', { name: 'Редактировать' }));
  await user.click(screen.getByLabelText('Весь день'));
  await user.type(screen.getByLabelText('Начало'), '19:00'); await user.type(screen.getByLabelText('Место'), 'Зал');
  await user.clear(screen.getByLabelText('Описание')); await user.type(screen.getByLabelText('Описание'), 'Внутреннее описание');
  await user.type(screen.getByLabelText('Ссылка'), 'https://example.com/internal');
  await user.click(screen.getByText('Название ссылки')); await user.type(screen.getByLabelText('Подпись ссылки'), 'План');
  await user.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(posts(fetch)).toHaveLength(1));
  expect(posts(fetch)[0]![0]).toContain('/calendar/');
  expect(JSON.parse(posts(fetch)[0]![1].body as string)).toMatchObject({ description: 'Внутреннее описание', location: 'Зал', startsAt: '19:00', linkLabel: 'План', version: event.version });
});

test('журнал unknown и повтор ошибок остаются доступны после начала отправки', async () => {
  const message: EventMessage = { ...base, state: 'started', status: 'partial' };
  const fetch = setup(message, { 'events/messages/design/journal?offset=0': () => Response.json([{ personRef: 'u1', reason: null, parts: [{ position: 1, state: 'unknown', attempts: 1 }] }]), 'events/messages/design/resolve': () => Response.json({}), 'events/messages/design/retry': () => Response.json({}) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  renderAt(<EventMessagesPanel event={event} write files={[]} />); const user = await open();
  await user.click(screen.getByRole('button', { name: 'Журнал отправки' }));
  await user.click(await screen.findByRole('button', { name: 'Провайдер отклонил' }));
  await user.click(screen.getByText('Другие действия')); await user.click(screen.getByRole('button', { name: 'Повторить ошибки' }));
  await waitFor(() => expect(posts(fetch)).toHaveLength(2));
  expect(JSON.parse(posts(fetch)[0]![1].body as string)).toMatchObject({ person: 'u1', position: 1, verdict: 'failed' });
  expect(screen.queryByRole('button', { name: 'Изменить сообщение' })).not.toBeInTheDocument();
});

test('шаблоны обоих уровней и email сохраняют явную аудиторию и выбранные вложения', async () => {
  const template = { id: 'template', title: 'Письмо ведущему', channel: 'email', content: { content: { text: 'Из шаблона', subject: 'Материалы', files: ['f1'] }, audience: base.audience } };
  const fetch = setup(base, { ['events/templates?campaign=' + event.programId]: () => Response.json([template]), 'events/templates/create': () => Response.json(template) });
  renderAt(<MessageList program={event.programId!} write />); const user = await open();
  await user.click(screen.getByRole('button', { name: 'Изменить сообщение' }));
  await user.selectOptions(await screen.findByLabelText('Вставить шаблон'), 'template');
  expect(screen.getByLabelText('Тема письма')).toHaveValue('Материалы');
  expect(screen.queryByLabelText('Охват')).not.toBeInTheDocument();
  expect(screen.getByLabelText('План.png')).toBeChecked();
  await user.click(screen.getByText('Сохранить как шаблон'));
  await user.click(screen.getByRole('button', { name: 'В общую библиотеку' }));
  await screen.findByText('Шаблон сохранён в общей библиотеке.');
  await user.click(screen.getByRole('button', { name: 'В шаблоны кампании' }));
  await screen.findByText('Шаблон сохранён в кампании.');
  await user.click(screen.getByRole('button', { name: 'Сохранить сообщение' }));
  await waitFor(() => expect(posts(fetch)).toHaveLength(3));
  expect(JSON.parse(posts(fetch)[0]![1].body as string)).toMatchObject({ programId: null, eventId: event.id });
  expect(JSON.parse(posts(fetch)[1]![1].body as string)).toMatchObject({ programId: event.programId, eventId: event.id });
  expect(JSON.parse(posts(fetch)[2]![1].body as string)).toMatchObject({ channel: 'email', audience: base.audience, content: template.content.content });
});

test('массовое планирование сохраняет версии и времена выбранных сообщений', async () => {
  const message = { ...base, state: 'draft' as const, status: 'draft', scheduledAt: null };
  const fetch = setup(message, { 'events/messages/batch': () => Response.json([{ id: message.id, ok: true }]) });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  renderAt(<MessageList program={event.programId!} write />); const user = userEvent.setup();
  await user.click(await screen.findByLabelText('Выбрать Проверка'));
  fireEvent.change(screen.getByLabelText('Время для Проверка'), { target: { value: '2027-03-01T09:00' } });
  await user.click(screen.getByRole('button', { name: 'Запланировать выбранные' }));
  expect(await screen.findByText('Запланировано: 1.')).toBeVisible();
  expect(JSON.parse(posts(fetch)[0]![1].body as string)).toEqual({ items: [{ id: message.id, at: '2027-03-01T09:00', confirm: true, version: 3 }] });
});

test('Ctrl+V сохраняет картинку во внутренние материалы, а не в сообщение', async () => {
  const image = new File(['image'], 'paste.png', { type: 'image/png' });
  const fetch = setup(base, { ['events/calendar/' + event.id + '/files?name=paste.png']: () => Response.json({}) });
  renderAt(<EventPanel event={event} date={event.date} rights={{ calendar: true, campaign: true, write: true }} close={vi.fn()} saved={vi.fn()} />);
  fireEvent.paste(screen.getByRole('heading', { name: 'Мероприятие' }), { clipboardData: { files: [image] } });
  await waitFor(() => expect(posts(fetch)).toHaveLength(1));
  expect(posts(fetch)[0]![0]).toContain('calendar/' + event.id + '/files');
  expect(posts(fetch)[0]![1].body).toBe(image);
});
